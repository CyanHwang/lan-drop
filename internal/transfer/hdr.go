package transfer

import (
	"context"
	"encoding/json"
	"os"
	"os/exec"
	"strconv"
	"strings"
	"sync"
	"time"
)

// videoStreamInfo holds the probed stream properties needed by /api/preview/info,
// /api/media/transcode (remux vs HDR->SDR tone mapping), and video thumbnails.
type videoStreamInfo struct {
	Width          int
	Height         int
	FrameRate      float64
	Duration       float64
	Codec          string
	PixFmt         string
	ColorTransfer  string
	ColorPrimaries string
	ColorSpace     string
	HDR            string // "", "HDR10", "HLG", "Dolby Vision", "HDR"
	DVProfile      int    // Dolby Vision profile (e.g. 5, 7, 8) when present
}

func (v videoStreamInfo) IsHDR() bool {
	return v.HDR != ""
}

// ffmpegCaps caches which color-conversion filters a given ffmpeg binary ships,
// so minimal builds without zscale/tonemap gracefully degrade instead of failing.
type ffmpegCaps struct {
	Zscale     bool
	Tonemap    bool
	Colorspace bool
	Libplacebo bool
}

var (
	ffmpegCapsMu sync.Mutex
	ffmpegCapsDB = map[string]ffmpegCaps{}

	videoInfoMu sync.Mutex
	videoInfoDB = map[string]videoStreamInfo{}
)

const videoInfoCacheCap = 256

func probeFfmpegCaps(bin string) ffmpegCaps {
	if bin == "" {
		return ffmpegCaps{}
	}
	ffmpegCapsMu.Lock()
	if c, ok := ffmpegCapsDB[bin]; ok {
		ffmpegCapsMu.Unlock()
		return c
	}
	ffmpegCapsMu.Unlock()

	var caps ffmpegCaps
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, bin, "-hide_banner", "-filters")
	cmd.SysProcAttr = quietProc()
	if out, err := cmd.Output(); err == nil {
		caps = parseFfmpegFilters(string(out))
	}

	ffmpegCapsMu.Lock()
	ffmpegCapsDB[bin] = caps
	ffmpegCapsMu.Unlock()
	return caps
}

func parseFfmpegFilters(output string) ffmpegCaps {
	var caps ffmpegCaps
	for _, line := range strings.Split(output, "\n") {
		fields := strings.Fields(line)
		if len(fields) < 2 {
			continue
		}
		// Standard `ffmpeg -filters` rows look like: " .S zscale V->V ..."
		switch fields[1] {
		case "zscale":
			caps.Zscale = true
		case "tonemap":
			caps.Tonemap = true
		case "colorspace":
			caps.Colorspace = true
		case "libplacebo":
			caps.Libplacebo = true
		}
	}
	return caps
}

type ffprobeSideData struct {
	Type      string `json:"side_data_type"`
	DVProfile int    `json:"dv_profile"`
}

// detectHDR classifies a video stream's dynamic range from ffprobe fields.
func detectHDR(transfer, primaries, pixFmt string, sideData []ffprobeSideData) (label string, dvProfile int) {
	tr := strings.ToLower(strings.TrimSpace(transfer))
	pr := strings.ToLower(strings.TrimSpace(primaries))
	pf := strings.ToLower(strings.TrimSpace(pixFmt))

	for _, sd := range sideData {
		typ := strings.ToLower(sd.Type)
		if strings.Contains(typ, "dovi") || strings.Contains(typ, "dolby vision") {
			return "Dolby Vision", sd.DVProfile
		}
	}
	switch tr {
	case "smpte2084":
		return "HDR10", 0
	case "arib-std-b67":
		return "HLG", 0
	}
	if pr == "bt2020" && (strings.Contains(pf, "10") || strings.Contains(pf, "12")) {
		return "HDR", 0
	}
	return "", 0
}

func videoInfoCacheKey(abs string, st os.FileInfo) string {
	return abs + "|" + strconv.FormatInt(st.Size(), 10) + "|" + strconv.FormatInt(st.ModTime().UnixNano(), 10)
}

// probeVideoInfo runs ffprobe once per (path, size, mtime) and caches the result
// so /api/preview/info, /api/thumb, and /api/media/transcode share one probe.
func (s *Server) probeVideoInfo(abs string, st os.FileInfo, moving bool) videoStreamInfo {
	var key string
	if moving && st != nil {
		key = videoInfoCacheKey(abs, st)
		videoInfoMu.Lock()
		if cached, ok := videoInfoDB[key]; ok {
			videoInfoMu.Unlock()
			return cached
		}
		videoInfoMu.Unlock()
	}

	info := runFfprobeVideo(abs, moving)

	if key != "" && (info.Width > 0 || info.Codec != "" || info.HDR != "") {
		videoInfoMu.Lock()
		if len(videoInfoDB) >= videoInfoCacheCap {
			videoInfoDB = map[string]videoStreamInfo{}
		}
		videoInfoDB[key] = info
		videoInfoMu.Unlock()
	}
	return info
}

func runFfprobeVideo(abs string, moving bool) videoStreamInfo {
	bin := FfprobePath()
	if bin == "" {
		return videoStreamInfo{}
	}
	ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()
	args := []string{
		"-v", "error",
		"-select_streams", "v:0",
		"-show_entries", "stream=width,height,r_frame_rate,avg_frame_rate,codec_name,pix_fmt,color_transfer,color_primaries,color_space:stream_side_data=side_data_type,dv_profile",
		"-show_entries", "format=duration",
		"-of", "json", abs,
	}
	cmd := exec.CommandContext(ctx, bin, args...)
	cmd.SysProcAttr = quietProc()
	out, err := cmd.Output()
	if err != nil {
		return videoStreamInfo{}
	}

	var doc struct {
		Streams []struct {
			Width          int               `json:"width"`
			Height         int               `json:"height"`
			RFrameRate     string            `json:"r_frame_rate"`
			AvgFrameRate   string            `json:"avg_frame_rate"`
			CodecName      string            `json:"codec_name"`
			PixFmt         string            `json:"pix_fmt"`
			ColorTransfer  string            `json:"color_transfer"`
			ColorPrimaries string            `json:"color_primaries"`
			ColorSpace     string            `json:"color_space"`
			SideDataList   []ffprobeSideData `json:"side_data_list"`
		} `json:"streams"`
		Format struct {
			Duration string `json:"duration"`
		} `json:"format"`
	}
	if err := json.Unmarshal(out, &doc); err != nil || len(doc.Streams) == 0 {
		return videoStreamInfo{}
	}
	st := doc.Streams[0]
	hdrLabel, dvProfile := detectHDR(st.ColorTransfer, st.ColorPrimaries, st.PixFmt, st.SideDataList)
	info := videoStreamInfo{
		Width:          st.Width,
		Height:         st.Height,
		Codec:          st.CodecName,
		PixFmt:         st.PixFmt,
		ColorTransfer:  strings.ToLower(strings.TrimSpace(st.ColorTransfer)),
		ColorPrimaries: strings.ToLower(strings.TrimSpace(st.ColorPrimaries)),
		ColorSpace:     strings.ToLower(strings.TrimSpace(st.ColorSpace)),
		HDR:            hdrLabel,
		DVProfile:      dvProfile,
	}
	if !moving {
		return info
	}
	info.FrameRate = parseRate(st.AvgFrameRate)
	if info.FrameRate <= 0 {
		info.FrameRate = parseRate(st.RFrameRate)
	}
	if d, err := strconv.ParseFloat(doc.Format.Duration, 64); err == nil && d > 0 {
		info.Duration = d
	}
	return info
}

// hdrToneMapFilter returns an ffmpeg video filter suffix that maps an HDR
// stream (PQ / HLG / BT.2020) into clean Rec.709 SDR so transcoded playback and
// thumbnails never wash out gray. Returns "" when the input is SDR or the host
// ffmpeg lacks the required filters.
func hdrToneMapFilter(info videoStreamInfo, caps ffmpegCaps) string {
	if !info.IsHDR() {
		return ""
	}
	// Pin explicit input color parameters when known so zscale never rejects a
	// container whose stream omits one of the three tags.
	tin := "smpte2084"
	if info.ColorTransfer == "arib-std-b67" || info.HDR == "HLG" {
		tin = "arib-std-b67"
	}
	if caps.Zscale && caps.Tonemap {
		// Linearize HDR into float RGB -> convert primaries to BT.709 -> Hable
		// filmic tone mapping (preserves highlights without washing shadows) ->
		// encode back to BT.709 limited-range 8-bit yuv420p.
		return "zscale=tin=" + tin + ":pin=bt2020:min=bt2020nc:t=linear:npl=100," +
			"format=gbrpf32le," +
			"zscale=p=bt709," +
			"tonemap=tonemap=hable:desat=0," +
			"zscale=t=bt709:m=bt709:r=tv," +
			"format=yuv420p"
	}
	if caps.Colorspace {
		return "colorspace=all=bt709:iall=bt2020:fast=1,format=yuv420p"
	}
	return ""
}

// remuxableCodec reports whether a video elementary stream can be copied into a
// fragmented MP4 container without re-encoding, preserving original HDR quality.
func remuxableCodec(codec string) bool {
	switch strings.ToLower(strings.TrimSpace(codec)) {
	case "h264", "hevc", "av1", "vp9":
		return true
	}
	return false
}
