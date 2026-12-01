package transfer

import (
	"encoding/binary"
	"io"
	"os"
	"strings"
)

// HEIF keeps orientation in the container — an `irot` (rotation) and an
// optional `imir` (mirror) property attached to the primary image — and not in
// EXIF. ffmpeg's mov demuxer ignores both, so a portrait photo came out lying
// on its side while every other viewer showed it upright.
//
// The properties are small and near the start of the file, so reading them
// costs one open and a few short reads. Nothing is guessed: a file without the
// properties returns Known=false and is left exactly as it was.
type imageRotation struct {
	// Angle counts 90° steps counter-clockwise, which is the unit HEIF uses.
	Angle int
	// Mirror is -1 when absent, 0 for the vertical axis (left-right flip) and
	// 1 for the horizontal axis (top-bottom flip).
	Mirror int
	Known  bool
}

// filter renders the transform as ffmpeg filters, ending in a comma so it can
// be spliced in front of the scale chain. The empty string means "no change".
func (t imageRotation) filter() string {
	if !t.Known {
		return ""
	}
	var b strings.Builder
	switch t.Mirror {
	case 0:
		b.WriteString("hflip,")
	case 1:
		b.WriteString("vflip,")
	}
	switch t.Angle & 3 {
	case 1:
		b.WriteString("transpose=2,") // 90° counter-clockwise
	case 2:
		// transpose only turns by 90°, so half a turn is two of them.
		b.WriteString("transpose=2,transpose=2,")
	case 3:
		b.WriteString("transpose=1,") // 270° counter-clockwise == 90° clockwise
	}
	return b.String()
}

// swapped reports whether the transform exchanges width and height.
func (t imageRotation) swapped() bool {
	return t.Known && (t.Angle&3 == 1 || t.Angle&3 == 3)
}

// readHeifTransform parses the container. Any failure is "no transform": a
// wrong rotation is worse than the one the browser already had.
func readHeifTransform(path string) imageRotation {
	f, err := os.Open(path)
	if err != nil {
		return imageRotation{Mirror: -1}
	}
	defer f.Close()
	st, err := f.Stat()
	if err != nil {
		return imageRotation{Mirror: -1}
	}
	return parseHeifTransform(f, st.Size())
}

type heifBox struct {
	typ string
	// off is the first byte after the box header; end is one past the payload.
	off int64
	end int64
}

// heifBoxes walks the boxes in [start, end). A truncated or nonsensical size
// ends the walk instead of looping or reading past the end.
func heifBoxes(r io.ReaderAt, start, end int64) []heifBox {
	var out []heifBox
	for off := start; off+8 <= end; {
		var hdr [16]byte
		if _, err := r.ReadAt(hdr[:8], off); err != nil {
			break
		}
		size := int64(binary.BigEndian.Uint32(hdr[:4]))
		typ := string(hdr[4:8])
		payload := off + 8
		if size == 1 {
			if _, err := r.ReadAt(hdr[8:16], off+8); err != nil {
				break
			}
			size = int64(binary.BigEndian.Uint64(hdr[8:16]))
			payload = off + 16
		} else if size == 0 {
			// Extends to the end of the enclosing box.
			size = end - off
		}
		if size < payload-off || off+size > end {
			break
		}
		out = append(out, heifBox{typ: typ, off: payload, end: off + size})
		off += size
	}
	return out
}

func findHeifBox(boxes []heifBox, typ string) (heifBox, bool) {
	for _, b := range boxes {
		if b.typ == typ {
			return b, true
		}
	}
	return heifBox{}, false
}

// readPitm returns the primary item id, the one whose properties describe the
// picture a viewer shows.
func readPitm(r io.ReaderAt, b heifBox) (uint32, bool) {
	if b.end-b.off < 6 {
		return 0, false
	}
	var buf [8]byte
	if _, err := r.ReadAt(buf[:8], b.off); err != nil {
		return 0, false
	}
	if buf[0] == 0 {
		return uint32(binary.BigEndian.Uint16(buf[4:6])), true
	}
	if b.end-b.off < 8 {
		return 0, false
	}
	return binary.BigEndian.Uint32(buf[4:8]), true
}

// readIpma maps an item id to the 1-based property indices it associates with.
func readIpma(r io.ReaderAt, b heifBox) map[uint32][]uint16 {
	out := map[uint32][]uint16{}
	if b.end-b.off < 8 {
		return out
	}
	var head [8]byte
	if _, err := r.ReadAt(head[:], b.off); err != nil {
		return out
	}
	version := head[0]
	flags := binary.BigEndian.Uint32(head[:4]) & 0xFFFFFF
	// Bit 0 of the flags selects 15-bit property indices instead of 7-bit.
	wide := flags&1 != 0
	count := binary.BigEndian.Uint32(head[4:8])
	off := b.off + 8

	for i := uint32(0); i < count; i++ {
		var id uint32
		if version < 1 {
			var v [2]byte
			if off+2 > b.end {
				break
			}
			if _, err := r.ReadAt(v[:], off); err != nil {
				break
			}
			id = uint32(binary.BigEndian.Uint16(v[:]))
			off += 2
		} else {
			var v [4]byte
			if off+4 > b.end {
				break
			}
			if _, err := r.ReadAt(v[:], off); err != nil {
				break
			}
			id = binary.BigEndian.Uint32(v[:])
			off += 4
		}
		if off+1 > b.end {
			break
		}
		var n [1]byte
		if _, err := r.ReadAt(n[:], off); err != nil {
			break
		}
		off++
		assoc := int(n[0])
		idx := make([]uint16, 0, assoc)
		for j := 0; j < assoc; j++ {
			if wide {
				if off+2 > b.end {
					break
				}
				var v [2]byte
				if _, err := r.ReadAt(v[:], off); err != nil {
					break
				}
				idx = append(idx, binary.BigEndian.Uint16(v[:])&0x7FFF)
				off += 2
			} else {
				if off+1 > b.end {
					break
				}
				var v [1]byte
				if _, err := r.ReadAt(v[:], off); err != nil {
					break
				}
				idx = append(idx, uint16(v[0]&0x7F))
				off++
			}
		}
		out[id] = idx
	}
	return out
}

// parseHeifTransform is the whole parser: meta → pitm/iprp → ipco + ipma →
// irot/imir of the primary item. Split from the file handling so a hand-built
// container can be tested.
func parseHeifTransform(r io.ReaderAt, size int64) imageRotation {
	none := imageRotation{Mirror: -1}

	meta, ok := findHeifBox(heifBoxes(r, 0, size), "meta")
	if !ok {
		return none
	}
	// meta is a full box: version and flags sit before its children.
	inner := heifBoxes(r, meta.off+4, meta.end)

	pitmBox, ok := findHeifBox(inner, "pitm")
	if !ok {
		return none
	}
	primary, ok := readPitm(r, pitmBox)
	if !ok {
		return none
	}
	iprp, ok := findHeifBox(inner, "iprp")
	if !ok {
		return none
	}
	kids := heifBoxes(r, iprp.off, iprp.end)
	ipco, ok := findHeifBox(kids, "ipco")
	if !ok {
		return none
	}
	ipmaBox, ok := findHeifBox(kids, "ipma")
	if !ok {
		return none
	}

	// Property indices in ipma are 1-based positions inside ipco.
	props := heifBoxes(r, ipco.off, ipco.end)
	assoc := readIpma(r, ipmaBox)[primary]
	if len(assoc) == 0 {
		return none
	}

	res := none
	for _, idx := range assoc {
		if idx == 0 || int(idx) > len(props) {
			continue
		}
		p := props[idx-1]
		switch p.typ {
		case "irot":
			var v [1]byte
			if p.end-p.off >= 1 {
				if _, err := r.ReadAt(v[:], p.off); err == nil {
					res.Angle = int(v[0] & 0x3)
					res.Known = true
				}
			}
		case "imir":
			var v [1]byte
			if p.end-p.off >= 1 {
				if _, err := r.ReadAt(v[:], p.off); err == nil {
					res.Mirror = int(v[0] & 0x1)
					res.Known = true
				}
			}
		}
	}
	return res
}
