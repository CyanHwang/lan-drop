package transfer

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

// HEIC and AVIF may store a picture as a grid of tiles. ffmpeg exposes every
// tile as its own video stream instead of assembling them, so mapping the first
// stream — correct for a single-stream file — returns the top-left corner of
// the photo, scaled up to fill the icon. That is exactly what the viewer showed
// for a 48-tile iPhone photo: a sharp fragment of a keyboard rather than the
// picture.
//
// ffprobe does describe the grid: the tile list, each tile's offset, and the
// final size. Reassembling is one xstack filter, still inside the same ffmpeg
// run, so the cost stays at one process per preview.
const (
	gridProbeTimeout = 8 * time.Second
	// gridMaxTiles bounds the filter graph. A 12 MP photo uses 48 tiles; a
	// pathological file must not build a thousand-input graph.
	gridMaxTiles = 256
	// gridCacheLimit keeps the probe cache from growing with every file ever
	// listed. The entries are tiny, but "never freed" is still a leak.
	gridCacheLimit = 4096
)

type tileRef struct {
	Stream int
	X      int
	Y      int
}

// tileGrid is the assembly plan for one picture.
type tileGrid struct {
	Tiles []tileRef
	// Width and Height are the visible picture; CodedWidth and CodedHeight are
	// the padded canvas the tiles cover (4096x3072 for a 4032x3024 photo).
	Width       int
	Height      int
	CodedWidth  int
	CodedHeight int
}

// chain builds the filter_complex that assembles the tiles and then applies
// tail, which carries the caller's scale and crop. The result is left in [v].
func (g *tileGrid) chain(tail string) string {
	var inputs, layout strings.Builder
	for i, t := range g.Tiles {
		inputs.WriteString("[0:v:")
		inputs.WriteString(strconv.Itoa(t.Stream))
		inputs.WriteString("]")
		if i > 0 {
			layout.WriteByte('|')
		}
		layout.WriteString(strconv.Itoa(t.X))
		layout.WriteByte('_')
		layout.WriteString(strconv.Itoa(t.Y))
	}
	return fmt.Sprintf("%sxstack=inputs=%d:layout=%s:fill=black,crop=%d:%d%s[v]",
		inputs.String(), len(g.Tiles), layout.String(), g.Width, g.Height, tail)
}

// probeTileGrid asks ffprobe how the picture is split. It returns nil for
// single-tile files, for a missing ffprobe, and for anything it cannot parse —
// in every one of those cases the plain single-stream path still works.
func probeTileGrid(abs string) *tileGrid {
	bin := FfprobePath()
	if bin == "" {
		return nil
	}
	ctx, cancel := context.WithTimeout(context.Background(), gridProbeTimeout)
	defer cancel()
	cmd := exec.CommandContext(ctx, bin,
		"-v", "error", "-show_stream_groups", "-of", "json", abs)
	cmd.SysProcAttr = quietProc()
	out, err := cmd.Output()
	if err != nil {
		return nil
	}
	return parseTileGrid(out)
}

// parseTileGrid reads the one shape of ffprobe's answer that matters. Kept
// separate from the process call so the offsets can be tested without a
// 48-tile photo on disk.
func parseTileGrid(out []byte) *tileGrid {
	var doc struct {
		Groups []struct {
			Type       string `json:"type"`
			Components []struct {
				NbTiles     int `json:"nb_tiles"`
				CodedWidth  int `json:"coded_width"`
				CodedHeight int `json:"coded_height"`
				Width       int `json:"width"`
				Height      int `json:"height"`
				Sub         []struct {
					Stream int `json:"stream_index"`
					X      int `json:"tile_horizontal_offset"`
					Y      int `json:"tile_vertical_offset"`
				} `json:"subcomponents"`
			} `json:"components"`
		} `json:"stream_groups"`
	}
	if err := json.Unmarshal(out, &doc); err != nil {
		return nil
	}

	for _, grp := range doc.Groups {
		if !strings.EqualFold(grp.Type, "Tile Grid") || len(grp.Components) == 0 {
			continue
		}
		c := grp.Components[0]
		if c.NbTiles < 2 || len(c.Sub) < 2 || len(c.Sub) > gridMaxTiles {
			continue
		}
		g := &tileGrid{
			Width:       c.Width,
			Height:      c.Height,
			CodedWidth:  c.CodedWidth,
			CodedHeight: c.CodedHeight,
		}
		// Older ffprobe builds omit the visible size; the coded canvas is then
		// the best available answer and still covers the whole picture.
		if g.Width <= 0 || g.Height <= 0 {
			g.Width, g.Height = c.CodedWidth, c.CodedHeight
		}
		if g.Width <= 0 || g.Height <= 0 {
			continue
		}
		for _, s := range c.Sub {
			if s.Stream < 0 {
				continue
			}
			g.Tiles = append(g.Tiles, tileRef{Stream: s.Stream, X: s.X, Y: s.Y})
		}
		if len(g.Tiles) < 2 {
			continue
		}
		return g
	}
	return nil
}

type gridEntry struct {
	grid *tileGrid
}

var (
	gridCache      sync.Map
	gridCacheCount atomic.Int64
)

// tileGridFor memoises the probe. A folder of photos would otherwise pay one
// ffprobe launch per rendered size, and the answer only changes when the file
// does — which is what the size and mtime in the key are for.
func tileGridFor(abs string, st os.FileInfo) *tileGrid {
	key := abs
	if st != nil {
		key += "|" + strconv.FormatInt(st.Size(), 10) + "|" +
			strconv.FormatInt(st.ModTime().UnixNano(), 10)
	}
	if v, ok := gridCache.Load(key); ok {
		return v.(gridEntry).grid
	}

	g := probeTileGrid(abs)
	if gridCacheCount.Load() >= gridCacheLimit {
		gridCache.Range(func(k, _ any) bool {
			gridCache.Delete(k)
			return true
		})
		gridCacheCount.Store(0)
	}
	gridCache.Store(key, gridEntry{grid: g})
	gridCacheCount.Add(1)
	return g
}
