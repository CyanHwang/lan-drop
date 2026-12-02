package transfer

import (
	"context"
	"os"
	"os/exec"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"time"
)

// ffmpegHW describes verified hardware acceleration capabilities for one
// ffmpeg binary on the current host. Detected lazily and cached once per path.
type ffmpegHW struct {
	HasHWDecode bool
	H264Encoder string // "", "h264_nvenc", "h264_qsv", "h264_amf", "h264_videotoolbox", "h264_vaapi"
	VAAPIDevice string // populated when H264Encoder == "h264_vaapi"
}

var (
	ffmpegHWMu sync.Mutex
	ffmpegHWDB = map[string]ffmpegHW{}
)

func probeFfmpegHW(bin string) ffmpegHW {
	if bin == "" {
		return ffmpegHW{}
	}
	ffmpegHWMu.Lock()
	if hw, ok := ffmpegHWDB[bin]; ok {
		ffmpegHWMu.Unlock()
		return hw
	}
	ffmpegHWMu.Unlock()

	hw := detectFfmpegHW(bin)

	ffmpegHWMu.Lock()
	ffmpegHWDB[bin] = hw
	ffmpegHWMu.Unlock()
	return hw
}

func detectFfmpegHW(bin string) ffmpegHW {
	var hw ffmpegHW

	// 1. Check whether any platform-appropriate hardware decode API is compiled in.
	ctx1, cancel1 := context.WithTimeout(context.Background(), 4*time.Second)
	cmd1 := exec.CommandContext(ctx1, bin, "-hide_banner", "-hwaccels")
	cmd1.SysProcAttr = quietProc()
	if out, err := cmd1.Output(); err == nil {
		hw.HasHWDecode = hasPlatformHWAccel(string(out), runtime.GOOS)
	}
	cancel1()

	// 2. Check compiled H.264 hardware encoders and smoke-test candidates in
	// priority order. Listing an encoder only proves compile-time support, not
	// that a matching GPU/driver is installed on this host.
	ctx2, cancel2 := context.WithTimeout(context.Background(), 4*time.Second)
	cmd2 := exec.CommandContext(ctx2, bin, "-hide_banner", "-encoders")
	cmd2.SysProcAttr = quietProc()
	encOut, err := cmd2.Output()
	cancel2()
	if err != nil {
		return hw
	}
	avail := parseH264HWEncoders(string(encOut))
	for _, cand := range hwEncoderPriority(runtime.GOOS) {
		if !avail[cand] {
			continue
		}
		vaapiDev := ""
		if cand == "h264_vaapi" {
			vaapiDev = firstVAAPIDevice()
			if vaapiDev == "" {
				continue
			}
		}
		if smokeTestHWEncoder(bin, cand, vaapiDev) {
			hw.H264Encoder = cand
			hw.VAAPIDevice = vaapiDev
			break
		}
	}
	return hw
}

func hasPlatformHWAccel(hwaccelsOutput, goos string) bool {
	set := map[string]bool{}
	for _, line := range strings.Split(hwaccelsOutput, "\n") {
		tok := strings.ToLower(strings.TrimSpace(line))
		if tok != "" && !strings.Contains(tok, " ") {
			set[tok] = true
		}
	}
	switch goos {
	case "windows":
		return set["d3d11va"] || set["d3d12va"] || set["dxva2"] || set["cuda"] || set["qsv"]
	case "darwin":
		return set["videotoolbox"]
	case "linux":
		return set["vaapi"] || set["cuda"] || set["qsv"]
	default:
		return false
	}
}

func parseH264HWEncoders(encodersOutput string) map[string]bool {
	out := map[string]bool{}
	for _, line := range strings.Split(encodersOutput, "\n") {
		fields := strings.Fields(line)
		if len(fields) < 2 {
			continue
		}
		name := fields[1]
		switch name {
		case "h264_nvenc", "h264_qsv", "h264_amf", "h264_videotoolbox", "h264_vaapi":
			out[name] = true
		}
	}
	return out
}

func hwEncoderPriority(goos string) []string {
	switch goos {
	case "windows":
		return []string{"h264_nvenc", "h264_qsv", "h264_amf"}
	case "darwin":
		return []string{"h264_videotoolbox"}
	case "linux":
		return []string{"h264_nvenc", "h264_qsv", "h264_vaapi"}
	default:
		return nil
	}
}

func firstVAAPIDevice() string {
	for _, dev := range []string{"/dev/dri/renderD128", "/dev/dri/renderD129"} {
		if _, err := os.Stat(dev); err == nil {
			return dev
		}
	}
	return ""
}

// smokeTestHWEncoder encodes two 256x256 frames to null so an encoder whose
// GPU or driver is absent is eliminated once and never slows down playback.
func smokeTestHWEncoder(bin, enc, vaapiDev string) bool {
	ctx, cancel := context.WithTimeout(context.Background(), 4*time.Second)
	defer cancel()
	args := []string{"-nostdin", "-hide_banner", "-loglevel", "error"}
	if enc == "h264_vaapi" && vaapiDev != "" {
		args = append(args, "-vaapi_device", vaapiDev)
	}
	args = append(args, "-f", "lavfi", "-i", "color=c=black:s=256x256:d=0.08")
	if enc == "h264_vaapi" {
		args = append(args, "-vf", "format=nv12,hwupload")
	} else {
		args = append(args, "-pix_fmt", "yuv420p")
	}
	args = append(args, hwEncoderFlags(enc)...)
	args = append(args, "-f", "null", "-")
	cmd := exec.CommandContext(ctx, bin, args...)
	cmd.SysProcAttr = quietProc()
	return cmd.Run() == nil
}

func hwEncoderFlags(enc string) []string {
	switch enc {
	case "h264_nvenc":
		return []string{"-c:v", "h264_nvenc", "-preset", "p4", "-cq", "23", "-b:v", "0"}
	case "h264_qsv":
		return []string{"-c:v", "h264_qsv", "-preset", "veryfast", "-global_quality", "23"}
	case "h264_amf":
		return []string{"-c:v", "h264_amf", "-quality", "speed", "-rc", "cqp", "-qp_i", "23", "-qp_p", "23"}
	case "h264_videotoolbox":
		return []string{"-c:v", "h264_videotoolbox", "-q:v", "65", "-realtime", "true"}
	case "h264_vaapi":
		return []string{"-c:v", "h264_vaapi", "-qp", "23"}
	default:
		return []string{"-c:v", "libx264", "-preset", "veryfast", "-crf", "23"}
	}
}

// buildTranscodeArgs builds one ffmpeg command line for the requested decoder,
// tone-mapping filter, and H.264 encoder combination.
func buildTranscodeArgs(abs string, info videoStreamInfo, caps ffmpegCaps, hw ffmpegHW, useHWDecode, useHWEncode, allowToneMap bool) (args []string, encoder string, toneMapped bool) {
	enc := "libx264"
	if useHWEncode && hw.H264Encoder != "" {
		enc = hw.H264Encoder
	}

	args = []string{"-nostdin", "-loglevel", "error"}
	if enc == "h264_vaapi" && hw.VAAPIDevice != "" {
		args = append(args, "-vaapi_device", hw.VAAPIDevice)
	}
	if useHWDecode && hw.HasHWDecode {
		args = append(args, "-hwaccel", "auto")
	}

	vf := "scale='min(" + strconv.Itoa(transcodeWidth) + ",iw)':-2"
	if allowToneMap {
		if tm := hdrToneMapFilter(info, caps); tm != "" {
			vf += "," + tm
			toneMapped = true
		}
	}
	if enc == "h264_vaapi" {
		vf += ",format=nv12,hwupload"
	}

	args = append(args,
		"-i", abs,
		"-map", "0:v:0", "-map", "0:a:0?",
	)
	args = append(args, hwEncoderFlags(enc)...)
	args = append(args, "-vf", vf)
	if enc != "h264_vaapi" {
		args = append(args, "-pix_fmt", "yuv420p")
	}
	if toneMapped {
		args = append(args, "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709")
	}
	args = append(args,
		"-c:a", "aac", "-b:a", "128k", "-ac", "2",
		"-movflags", "frag_keyframe+empty_moov+default_base_moof",
		"-f", "mp4", "pipe:1",
	)
	return args, enc, toneMapped
}
