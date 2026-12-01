package transfer

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// A tiled HEIC reports every tile as its own stream. Assembling them is the
// difference between the picture and a 512 px fragment of it scaled up to the
// icon, which is what shipped before this existed.
func TestParseTileGrid(t *testing.T) {
	raw := []byte(`{"stream_groups":[{"index":0,"type":"Tile Grid","components":[{
		"nb_tiles":4,"coded_width":1024,"coded_height":1024,
		"width":1000,"height":900,
		"subcomponents":[
			{"stream_index":0,"tile_horizontal_offset":0,"tile_vertical_offset":0},
			{"stream_index":1,"tile_horizontal_offset":512,"tile_vertical_offset":0},
			{"stream_index":2,"tile_horizontal_offset":0,"tile_vertical_offset":512},
			{"stream_index":3,"tile_horizontal_offset":512,"tile_vertical_offset":512}
		]}]}]}`)

	g := parseMediaProbe(raw).Grid
	if g == nil {
		t.Fatal("grid not recognised")
	}
	if g.Width != 1000 || g.Height != 900 {
		t.Fatalf("picture is %dx%d, want 1000x900", g.Width, g.Height)
	}
	if len(g.Tiles) != 4 {
		t.Fatalf("%d tiles, want 4", len(g.Tiles))
	}

	got := g.chain(",scale=128:128:force_original_aspect_ratio=increase,crop=128:128")
	want := "[0:v:0][0:v:1][0:v:2][0:v:3]" +
		"xstack=inputs=4:layout=0_0|512_0|0_512|512_512:fill=black," +
		"crop=1000:900,scale=128:128:force_original_aspect_ratio=increase,crop=128:128[v]"
	if got != want {
		t.Fatalf("filter =\n%s\nwant\n%s", got, want)
	}
}

func TestParseTileGridIgnoresSingleTile(t *testing.T) {
	raw := []byte(`{"stream_groups":[{"type":"Tile Grid","components":[{
		"nb_tiles":1,"coded_width":512,"coded_height":512,"width":512,"height":512,
		"subcomponents":[{"stream_index":0,"tile_horizontal_offset":0,"tile_vertical_offset":0}]}]}]}`)
	if g := parseMediaProbe(raw).Grid; g != nil {
		t.Fatalf("a single-tile file must use the plain path, got %d tiles", len(g.Tiles))
	}
}

func TestParseTileGridFallsBackToCodedSize(t *testing.T) {
	// ffprobe builds that predate the visible size still describe the canvas.
	raw := []byte(`{"stream_groups":[{"type":"Tile Grid","components":[{
		"nb_tiles":2,"coded_width":1024,"coded_height":512,
		"subcomponents":[
			{"stream_index":0,"tile_horizontal_offset":0,"tile_vertical_offset":0},
			{"stream_index":1,"tile_horizontal_offset":512,"tile_vertical_offset":0}
		]}]}]}`)
	g := parseMediaProbe(raw).Grid
	if g == nil || g.Width != 1024 || g.Height != 512 {
		t.Fatalf("grid = %+v, want the coded 1024x512", g)
	}
}

func TestParseTileGridRejectsGarbage(t *testing.T) {
	for _, raw := range []string{"", "not json", `{"stream_groups":[]}`} {
		p := parseMediaProbe([]byte(raw))
		if p == nil {
			// Unparsable output means "no probe"; the caller keeps the plain
			// single-stream path.
			continue
		}
		if p.Grid != nil {
			t.Fatalf("%q produced a grid", raw)
		}
	}
}

// Ordinary files must keep using the single-stream path; the probe is only a
// detour, never a new requirement.
func TestTileGridForPlainFile(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "photo.jpg")
	if err := os.WriteFile(path, []byte("not a real jpeg"), 0o644); err != nil {
		t.Fatal(err)
	}
	st, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	if g := mediaProbeFor(path, st); g != nil && g.Grid != nil {
		t.Fatalf("plain file reported a %d-tile grid", len(g.Grid.Tiles))
	}
	// A second call must come from the cache and still answer the same way.
	if g := mediaProbeFor(path, st); g != nil && g.Grid != nil {
		t.Fatal("cached answer changed")
	}
}

func TestTileGridChainKeepsTail(t *testing.T) {
	g := &tileGrid{
		Tiles: []tileRef{{0, 0, 0}, {1, 512, 0}},
		Width: 1000, Height: 512,
	}
	got := g.chain(",scale=1600:1600:force_original_aspect_ratio=decrease")
	if !strings.HasSuffix(got, ",scale=1600:1600:force_original_aspect_ratio=decrease[v]") {
		t.Fatalf("tail lost: %s", got)
	}
	if !strings.Contains(got, "crop=1000:512") {
		t.Fatalf("visible size not applied: %s", got)
	}
}
