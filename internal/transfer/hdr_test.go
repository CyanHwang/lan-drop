package transfer

import (
	"bytes"
	"encoding/binary"
	"encoding/json"
	"image/jpeg"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

func TestDetectHDR(t *testing.T) {
	cases := []struct {
		name      string
		transfer  string
		primaries string
		pixFmt    string
		sideData  []ffprobeSideData
		wantLabel string
		wantDV    int
	}{
		{
			name:      "SDR bt709",
			transfer:  "bt709",
			primaries: "bt709",
			pixFmt:    "yuv420p",
			wantLabel: "",
		},
		{
			name:      "HDR10 PQ",
			transfer:  "smpte2084",
			primaries: "bt2020",
			pixFmt:    "yuv420p10le",
			wantLabel: "HDR10",
		},
		{
			name:      "HLG",
			transfer:  "arib-std-b67",
			primaries: "bt2020",
			pixFmt:    "yuv420p10le",
			wantLabel: "HLG",
		},
		{
			name:      "Dolby Vision Profile 8",
			transfer:  "smpte2084",
			primaries: "bt2020",
			pixFmt:    "yuv420p10le",
			sideData:  []ffprobeSideData{{Type: "DOVI configuration record", DVProfile: 8}},
			wantLabel: "Dolby Vision",
			wantDV:    8,
		},
		{
			name:      "Dolby Vision Profile 5",
			transfer:  "smpte2084",
			primaries: "unknown",
			pixFmt:    "yuv420p10le",
			sideData:  []ffprobeSideData{{Type: "Dolby Vision Metadata", DVProfile: 5}},
			wantLabel: "Dolby Vision",
			wantDV:    5,
		},
		{
			name:      "Generic BT.2020 10-bit",
			transfer:  "unknown",
			primaries: "bt2020",
			pixFmt:    "yuv420p10le",
			wantLabel: "HDR",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			gotLabel, gotDV := detectHDR(tc.transfer, tc.primaries, tc.pixFmt, tc.sideData)
			if gotLabel != tc.wantLabel || gotDV != tc.wantDV {
				t.Fatalf("detectHDR = (%q, %d), want (%q, %d)", gotLabel, gotDV, tc.wantLabel, tc.wantDV)
			}
		})
	}
}

func TestParseFfmpegFilters(t *testing.T) {
	sample := `
Filters:
  TS colorspace        V->V       Convert between colorspaces.
  .. libplacebo        N->V       Apply various GPU filters from libplacebo
  .S tonemap           V->V       Conversion to/from different dynamic ranges.
  .S zscale            V->V       Apply resizing, colorspace and bit depth conversion.
`
	caps := parseFfmpegFilters(sample)
	if !caps.Zscale || !caps.Tonemap || !caps.Colorspace || !caps.Libplacebo {
		t.Fatalf("unexpected caps: %+v", caps)
	}
}

func TestRemuxArgsTagHEVC(t *testing.T) {
	hevc := strings.Join(remuxArgs("/tmp/hdr.mkv", "hevc"), " ")
	for _, want := range []string{"-c:v copy", "-tag:v hvc1", "-c:a aac", "-movflags frag_keyframe+empty_moov+default_base_moof"} {
		if !strings.Contains(hevc, want) {
			t.Fatalf("HEVC remux args missing %q: %s", want, hevc)
		}
	}
	h264 := strings.Join(remuxArgs("/tmp/sdr.mkv", "h264"), " ")
	if strings.Contains(h264, "-tag:v hvc1") {
		t.Fatalf("H.264 remux args should not carry hvc1 tag: %s", h264)
	}
}

func TestTranscodeArgsForHDRToneMapping(t *testing.T) {
	fullCaps := ffmpegCaps{Zscale: true, Tonemap: true, Colorspace: true}

	// SDR stays on the plain path.
	sdrArgs, tm := transcodeArgsFor("/tmp/sdr.mkv", videoStreamInfo{Codec: "h264"}, fullCaps)
	if tm {
		t.Fatal("SDR clip should not trigger tone mapping")
	}
	if strings.Contains(strings.Join(sdrArgs, " "), "tonemap=") {
		t.Fatal("SDR args unexpectedly contain tonemap")
	}

	// HDR10 uses PQ zscale + Hable tonemap and signals BT.709 output.
	hdr10 := videoStreamInfo{Codec: "hevc", HDR: "HDR10", ColorTransfer: "smpte2084"}
	args, tm := transcodeArgsFor("/tmp/hdr10.mkv", hdr10, fullCaps)
	if !tm {
		t.Fatal("HDR10 clip should trigger tone mapping")
	}
	joined := strings.Join(args, " ")
	for _, want := range []string{
		"scale='min(1280,iw)':-2",
		"zscale=tin=smpte2084:pin=bt2020:min=bt2020nc:t=linear:npl=100",
		"tonemap=tonemap=hable:desat=0",
		"-colorspace bt709",
		"-color_primaries bt709",
		"-color_trc bt709",
	} {
		if !strings.Contains(joined, want) {
			t.Fatalf("HDR10 args missing %q: %s", want, joined)
		}
	}

	// HLG pins arib-std-b67.
	hlg := videoStreamInfo{Codec: "hevc", HDR: "HLG", ColorTransfer: "arib-std-b67"}
	hlgArgs, tm := transcodeArgsFor("/tmp/hlg.mkv", hlg, fullCaps)
	if !tm || !strings.Contains(strings.Join(hlgArgs, " "), "tin=arib-std-b67") {
		t.Fatalf("HLG args missing arib-std-b67: %v", hlgArgs)
	}

	// Minimal ffmpeg build without zscale/tonemap falls back to colorspace.
	minArgs, tm := transcodeArgsFor("/tmp/hdr10.mkv", hdr10, ffmpegCaps{Colorspace: true})
	if !tm || !strings.Contains(strings.Join(minArgs, " "), "colorspace=all=bt709") {
		t.Fatalf("expected colorspace fallback, got: %v", minArgs)
	}
}

// TestEndToEndHDR10AndHLGWithFfmpeg synthesizes real 10-bit HEVC HDR10 and HLG
// MKV clips with ffmpeg and verifies probing, lossless remux (preserving HDR10),
// HDR->SDR tone-mapped transcoding, and tone-mapped JPEG thumbnail generation.
func TestEndToEndHDR10AndHLGWithFfmpeg(t *testing.T) {
	ffmpegBin := FfmpegPath()
	ffprobeBin := FfprobePath()
	if ffmpegBin == "" || ffprobeBin == "" {
		t.Skip("ffmpeg/ffprobe not installed on host")
	}

	s, base, root, share := newTestServer(t)
	s.SetThumbnails(true)

	makeClip := func(name, trc string) string {
		dst := filepath.Join(root, name)
		cmd := exec.Command(ffmpegBin,
			"-y", "-hide_banner", "-loglevel", "error",
			"-f", "lavfi", "-i", "testsrc2=size=320x180:rate=24:duration=1",
			"-f", "lavfi", "-i", "sine=frequency=440:duration=1",
			"-c:v", "libx265", "-preset", "ultrafast", "-pix_fmt", "yuv420p10le",
			"-color_primaries", "bt2020", "-color_trc", trc, "-colorspace", "bt2020nc",
			"-x265-params", "log-level=error:hdr-opt=1:repeat-headers=1:colorprim=bt2020:transfer="+trc+":colormatrix=bt2020nc",
			"-c:a", "aac", "-b:a", "64k",
			dst,
		)
		if out, err := cmd.CombinedOutput(); err != nil {
			t.Skipf("host ffmpeg cannot synthesize 10-bit libx265 clip (%v): %s", err, string(out))
		}
		return dst
	}

	makeClip("hdr10.mkv", "smpte2084")
	makeClip("hlg.mkv", "arib-std-b67")

	// 1. /api/preview/info detects HDR10 and HLG accurately.
	for name, wantHDR := range map[string]string{"hdr10.mkv": "HDR10", "hlg.mkv": "HLG"} {
		resp := do(t, "GET", base+"/api/preview/info?share="+share+"&path="+name, nil, nil)
		var meta previewMeta
		if err := json.NewDecoder(resp.Body).Decode(&meta); err != nil {
			resp.Body.Close()
			t.Fatalf("%s decode meta: %v", name, err)
		}
		resp.Body.Close()
		if meta.HDR != wantHDR {
			t.Fatalf("%s meta.HDR = %q, want %q (meta=%+v)", name, meta.HDR, wantHDR, meta)
		}
		if meta.Codec != "hevc" {
			t.Fatalf("%s meta.Codec = %q, want hevc", name, meta.Codec)
		}
	}

	// 2. Lossless remux preserves HEVC + HDR10 inside fragmented MP4.
	remuxResp := do(t, "GET", base+"/api/media/transcode?share="+share+"&path=hdr10.mkv&mode=remux", nil, nil)
	remuxBody, _ := io.ReadAll(remuxResp.Body)
	remuxResp.Body.Close()
	if remuxResp.StatusCode != http.StatusOK {
		t.Fatalf("remux status = %d, body = %s", remuxResp.StatusCode, string(remuxBody))
	}
	if got := remuxResp.Header.Get("X-Landrop-Mode"); got != "remux" {
		t.Fatalf("X-Landrop-Mode = %q, want remux", got)
	}
	if got := remuxResp.Header.Get("X-Landrop-HDR"); got != "HDR10" {
		t.Fatalf("X-Landrop-HDR = %q, want HDR10", got)
	}
	remuxFile := filepath.Join(t.TempDir(), "remux.mp4")
	if err := os.WriteFile(remuxFile, remuxBody, 0o644); err != nil {
		t.Fatal(err)
	}
	remuxInfo := runFfprobeVideo(remuxFile, true)
	if remuxInfo.Codec != "hevc" || remuxInfo.HDR != "HDR10" {
		t.Fatalf("remuxed output lost HDR10/HEVC: %+v", remuxInfo)
	}

	// 3. SDR transcode outputs H.264 BT.709 with tone mapping when supported.
	sdrResp := do(t, "GET", base+"/api/media/transcode?share="+share+"&path=hdr10.mkv&mode=sdr", nil, nil)
	sdrBody, _ := io.ReadAll(sdrResp.Body)
	sdrResp.Body.Close()
	if sdrResp.StatusCode != http.StatusOK {
		t.Fatalf("sdr transcode status = %d, body = %s", sdrResp.StatusCode, string(sdrBody))
	}
	caps := probeFfmpegCaps(ffmpegBin)
	wantMode := "sdr"
	if caps.Zscale && caps.Tonemap || caps.Colorspace {
		wantMode = "sdr-tonemap"
	}
	if got := sdrResp.Header.Get("X-Landrop-Mode"); got != wantMode {
		t.Fatalf("X-Landrop-Mode = %q, want %q", got, wantMode)
	}
	sdrFile := filepath.Join(t.TempDir(), "sdr.mp4")
	if err := os.WriteFile(sdrFile, sdrBody, 0o644); err != nil {
		t.Fatal(err)
	}
	sdrInfo := runFfprobeVideo(sdrFile, true)
	if sdrInfo.Codec != "h264" || sdrInfo.HDR != "" {
		t.Fatalf("expected tone-mapped H.264 SDR output, got: %+v", sdrInfo)
	}
	if wantMode == "sdr-tonemap" && sdrInfo.ColorTransfer != "bt709" {
		t.Fatalf("expected bt709 color_transfer after tone-map, got %q", sdrInfo.ColorTransfer)
	}

	// 4. Video thumbnail on HDR10 produces a valid JPEG.
	thumbResp := do(t, "GET", base+"/api/thumb?share="+share+"&path=hdr10.mkv", nil, nil)
	thumbBody, _ := io.ReadAll(thumbResp.Body)
	thumbResp.Body.Close()
	if thumbResp.StatusCode != http.StatusOK {
		t.Fatalf("hdr thumb status = %d", thumbResp.StatusCode)
	}
	if _, err := jpeg.Decode(bytes.NewReader(thumbBody)); err != nil {
		t.Fatalf("hdr thumb is not valid JPEG: %v", err)
	}
	t.Logf("host ffmpeg HW probe: %+v, served SDR encoder: %q", probeFfmpegHW(ffmpegBin), sdrResp.Header.Get("X-Landrop-Encoder"))
}

func TestImageHDRDetection(t *testing.T) {
	// Ultra HDR JPEG XMP header
	uhdr := append([]byte{0xff, 0xd8, 0xff, 0xe1}, []byte(`<x:xmpmeta><rdf:Description hdrgm:Version="1.0"/></x:xmpmeta>`)...)
	if got := jpegHDR(uhdr); got != "Ultra HDR" {
		t.Fatalf("jpegHDR(Ultra HDR) = %q, want Ultra HDR", got)
	}
	apple := append([]byte{0xff, 0xd8, 0xff, 0xe1}, []byte(`<HDRGainMapVersion>131072</HDRGainMapVersion>`)...)
	if got := jpegHDR(apple); got != "HDR" {
		t.Fatalf("jpegHDR(Apple) = %q, want HDR", got)
	}
	if got := jpegHDR(jfif(72, 1)); got != "" {
		t.Fatalf("jpegHDR(SDR) = %q, want empty", got)
	}

	// PNG cICP chunk (PQ=16 -> HDR10, HLG=18 -> HLG, sRGB=13 -> SDR)
	makePNG := func(primaries, transfer byte) []byte {
		b := make([]byte, 8+12+4)
		copy(b, "\x89PNG\r\n\x1a\n")
		binary.BigEndian.PutUint32(b[8:12], 4)
		copy(b[12:16], "cICP")
		b[16], b[17], b[18], b[19] = primaries, transfer, 0, 1
		return b
	}
	if got := pngHDR(makePNG(9, 16)); got != "HDR10" {
		t.Fatalf("pngHDR(PQ) = %q, want HDR10", got)
	}
	if got := pngHDR(makePNG(9, 18)); got != "HLG" {
		t.Fatalf("pngHDR(HLG) = %q, want HLG", got)
	}
	if got := pngHDR(makePNG(1, 13)); got != "" {
		t.Fatalf("pngHDR(sRGB) = %q, want empty", got)
	}
}

func TestHWAccelParsingAndArgs(t *testing.T) {
	if !hasPlatformHWAccel("Hardware acceleration methods:\nd3d11va\ncuda\n", "windows") {
		t.Fatal("expected windows hwaccel")
	}
	if hasPlatformHWAccel("Hardware acceleration methods:\nvideotoolbox\n", "windows") {
		t.Fatal("videotoolbox should not match windows")
	}
	encs := parseH264HWEncoders(" V....D h264_nvenc NVIDIA\n V..... h264_qsv Intel\n V....D h264_amf AMD\n")
	if !encs["h264_nvenc"] || !encs["h264_qsv"] || !encs["h264_amf"] {
		t.Fatalf("unexpected parsed encoders: %+v", encs)
	}

	hdr10 := videoStreamInfo{Codec: "hevc", HDR: "HDR10", ColorTransfer: "smpte2084"}
	caps := ffmpegCaps{Zscale: true, Tonemap: true}
	hw := ffmpegHW{HasHWDecode: true, H264Encoder: "h264_nvenc"}
	args, enc, tm := buildTranscodeArgs("/tmp/hdr.mkv", hdr10, caps, hw, true, true, true)
	joined := strings.Join(args, " ")
	if enc != "h264_nvenc" || !tm {
		t.Fatalf("got enc=%q tm=%v", enc, tm)
	}
	for _, want := range []string{"-hwaccel auto", "-c:v h264_nvenc", "tonemap=tonemap=hable", "-colorspace bt709"} {
		if !strings.Contains(joined, want) {
			t.Fatalf("hw transcode args missing %q: %s", want, joined)
		}
	}

	vaapiHW := ffmpegHW{HasHWDecode: true, H264Encoder: "h264_vaapi", VAAPIDevice: "/dev/dri/renderD128"}
	vArgs, vEnc, _ := buildTranscodeArgs("/tmp/hdr.mkv", hdr10, caps, vaapiHW, true, true, true)
	vJoined := strings.Join(vArgs, " ")
	if vEnc != "h264_vaapi" || !strings.Contains(vJoined, "-vaapi_device /dev/dri/renderD128") || !strings.Contains(vJoined, "format=nv12,hwupload") {
		t.Fatalf("unexpected vaapi args: %s", vJoined)
	}
}
