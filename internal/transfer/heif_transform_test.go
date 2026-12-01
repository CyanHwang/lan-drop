package transfer

import (
	"bytes"
	"encoding/binary"
	"testing"
)

// heifBox builds one ISO-BMFF box. Small enough that a hand-made container is
// clearer than a fixture binary in the repository.
func makeHeifBox(typ string, payload []byte) []byte {
	b := make([]byte, 8+len(payload))
	binary.BigEndian.PutUint32(b[:4], uint32(len(b)))
	copy(b[4:8], typ)
	copy(b[8:], payload)
	return b
}

// heifContainer assembles ftyp + meta(pitm, iprp(ipco(...), ipma)).
// props are the property boxes in ipco order; assoc is the property index list
// for item 1.
func heifContainer(props [][]byte, assoc []byte, itemID uint16) []byte {
	var ipco []byte
	for _, p := range props {
		ipco = append(ipco, p...)
	}
	ipma := makeHeifBox("ipma", append([]byte{
		0, 0, 0, 0, // version 0, flags 0 (7-bit property indices)
		0, 0, 0, 1, // one entry
		byte(itemID >> 8), byte(itemID),
		byte(len(assoc)),
	}, assoc...))
	iprp := makeHeifBox("iprp", append(makeHeifBox("ipco", ipco), ipma...))
	pitm := makeHeifBox("pitm", []byte{0, 0, 0, 0, 0, 1})
	meta := makeHeifBox("meta", append([]byte{0, 0, 0, 0}, append(pitm, iprp...)...))
	ftyp := makeHeifBox("ftyp", []byte("heic\x00\x00\x00\x00mif1heic"))
	return append(ftyp, meta...)
}

func TestHeifTransformRotation(t *testing.T) {
	cases := map[byte]string{
		0: "",
		1: "transpose=2,", // 90° counter-clockwise
		2: "transpose=2,transpose=2,",
		3: "transpose=1,", // 270° counter-clockwise == 90° clockwise
	}
	for angle, want := range cases {
		file := heifContainer([][]byte{makeHeifBox("irot", []byte{angle})}, []byte{1}, 1)
		got := parseHeifTransform(bytes.NewReader(file), int64(len(file)))
		if !got.Known || got.Angle != int(angle) {
			t.Fatalf("angle %d parsed as %+v", angle, got)
		}
		if got.filter() != want {
			t.Fatalf("angle %d -> %q, want %q", angle, got.filter(), want)
		}
	}
}

// The mirrored flag is a separate property and can appear without a rotation.
func TestHeifTransformMirror(t *testing.T) {
	file := heifContainer([][]byte{
		makeHeifBox("ispe", []byte{0, 0, 0, 0, 0, 0, 0x0f, 0xc0, 0, 0, 0x0b, 0xd0}),
		makeHeifBox("imir", []byte{0}),
	}, []byte{1, 2}, 1)
	got := parseHeifTransform(bytes.NewReader(file), int64(len(file)))
	if !got.Known || got.Mirror != 0 {
		t.Fatalf("mirror = %+v", got)
	}
	if got.filter() != "hflip," {
		t.Fatalf("filter = %q", got.filter())
	}
}

// Properties are attached per item. Reading a thumbnail's rotation and applying
// it to the main picture would turn a correct photo sideways.
func TestHeifTransformFollowsPrimaryItem(t *testing.T) {
	file := heifContainer([][]byte{makeHeifBox("irot", []byte{3})}, []byte{1}, 2)
	got := parseHeifTransform(bytes.NewReader(file), int64(len(file)))
	if got.Known {
		t.Fatalf("item 2 has no properties, but %+v was applied", got)
	}
	if got.filter() != "" {
		t.Fatalf("filter = %q, want none", got.filter())
	}
}

func TestHeifTransformMissingContainer(t *testing.T) {
	for _, raw := range [][]byte{
		nil,
		[]byte("not a heif file at all"),
		makeHeifBox("ftyp", []byte("heic\x00\x00\x00\x00")),
	} {
		got := parseHeifTransform(bytes.NewReader(raw), int64(len(raw)))
		if got.Known {
			t.Fatalf("%q produced a transform", raw)
		}
	}
}

func TestHeifTransformSwapped(t *testing.T) {
	for angle, want := range map[int]bool{0: false, 1: true, 2: false, 3: true} {
		if got := (imageRotation{Angle: angle, Known: true}).swapped(); got != want {
			t.Fatalf("angle %d swapped = %v, want %v", angle, got, want)
		}
	}
	if (imageRotation{}).swapped() {
		t.Fatal("an unknown transform must not claim to swap the axes")
	}
}
