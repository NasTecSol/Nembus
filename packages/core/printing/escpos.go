// Package printing provides ESC/POS command helpers and printer drivers
// for thermal receipt printers (e.g. P-25, Epson TM series).
//
// Build constraint: printer drivers (USB, Serial) are Windows-only.
// Network printing works on all platforms.
package printing

import (
	"strings"
	"unicode/utf8"
)

// ─── ESC/POS byte constants ───────────────────────────────────────────────────

var (
	ESC = byte(0x1B)
	GS  = byte(0x1D)
	LF  = byte(0x0A)
	CR  = byte(0x0D)
	HT  = byte(0x09)
)

// COLS is the number of printable columns at standard font for 80 mm paper.
const COLS = 48

// ─── Command builders ─────────────────────────────────────────────────────────

// CmdInit resets the printer to default settings.
func CmdInit() []byte { return []byte{ESC, '@'} }

// CmdCut sends a partial paper cut command.
func CmdCut() []byte { return []byte{GS, 'V', 66, 0} }

// CmdFeedLines advances paper by n lines.
func CmdFeedLines(n int) []byte { return []byte{ESC, 'd', byte(n)} }

// CmdAlign sets text alignment: "left", "center", or "right".
func CmdAlign(a string) []byte {
	switch a {
	case "center":
		return []byte{ESC, 'a', 1}
	case "right":
		return []byte{ESC, 'a', 2}
	default:
		return []byte{ESC, 'a', 0}
	}
}

// CmdBold enables or disables bold text.
func CmdBold(on bool) []byte {
	if on {
		return []byte{ESC, 'E', 1}
	}
	return []byte{ESC, 'E', 0}
}

// CmdDoubleHeight enables or disables double-height text.
func CmdDoubleHeight(on bool) []byte {
	if on {
		return []byte{GS, '!', 0x01}
	}
	return []byte{GS, '!', 0x00}
}

// CmdDoubleSize enables or disables double-width + double-height text.
func CmdDoubleSize(on bool) []byte {
	if on {
		return []byte{GS, '!', 0x11}
	}
	return []byte{GS, '!', 0x00}
}

// CmdUnderline enables or disables underline.
func CmdUnderline(on bool) []byte {
	if on {
		return []byte{ESC, '-', 1}
	}
	return []byte{ESC, '-', 0}
}

// CmdBarcodeHeight sets the barcode height in dots.
func CmdBarcodeHeight(h byte) []byte { return []byte{GS, 'h', h} }

// CmdBarcodeWidth sets the barcode module width.
func CmdBarcodeWidth(w byte) []byte { return []byte{GS, 'w', w} }

// CmdBarcodeHRI sets the HRI (human-readable interpretation) position.
// pos 0=none, 1=above, 2=below, 3=both
func CmdBarcodeHRI(pos byte) []byte { return []byte{GS, 'H', pos} }

// CmdBarcode sends a CODE128 barcode (System B, m=73).
func CmdBarcode(data string) []byte {
	b := []byte{GS, 'k', 73, byte(len(data))}
	b = append(b, []byte(data)...)
	return b
}

// CmdBarcode39 sends a CODE39 barcode (System B, m=69).
func CmdBarcode39(data string) []byte {
	b := []byte{GS, 'k', 69, byte(len(data))}
	b = append(b, []byte(data)...)
	return b
}

// CmdQRCode encodes the exact saved ZATCA Base64 text, not decoded TLV bytes.
// ESC/POS QR Model 2, 4-dot modules, error correction M; store and print.
// https://download4.epson.biz/sec_pubs/pos/reference_en/escpos/gs_lparen_lk.html
func CmdQRCode(data string) []byte {
	if data == "" || len(data) > 2000 {
		return nil
	}
	command := []byte{GS, '(', 'k', 4, 0, 49, 65, 50, 0,
		GS, '(', 'k', 3, 0, 49, 67, 4,
		GS, '(', 'k', 3, 0, 49, 69, 49}
	size := len(data) + 3
	command = append(command, GS, '(', 'k', byte(size), byte(size>>8), 49, 80, 48)
	command = append(command, []byte(data)...)
	return append(command, GS, '(', 'k', 3, 0, 49, 81, 48)
}

// ─── Layout helpers ───────────────────────────────────────────────────────────

// Divider returns a full-width dashed separator line.
func Divider() []byte {
	return []byte(strings.Repeat("-", COLS) + "\n")
}

// DividerWidth returns a separator for the selected printer column width.
func DividerWidth(width int) []byte {
	if width <= 0 || width > 96 {
		width = COLS
	}
	return []byte(strings.Repeat("-", width) + "\n")
}

// PadRight pads s with spaces on the right to width w (rune-aware).
func PadRight(s string, w int) string {
	runes := []rune(s)
	if len(runes) >= w {
		return string(runes[:w])
	}
	return s + strings.Repeat(" ", w-len(runes))
}

// PadLeft pads s with spaces on the left to width w (rune-aware).
func PadLeft(s string, w int) string {
	runes := []rune(s)
	if len(runes) >= w {
		return string(runes[:w])
	}
	return strings.Repeat(" ", w-len(runes)) + s
}

// Col2 returns a two-column line: left-aligned + right-aligned within width.
func Col2(left, right string, width int) []byte {
	space := width - utf8.RuneCountInString(left) - utf8.RuneCountInString(right)
	if space < 1 {
		space = 1
	}
	line := left + strings.Repeat(" ", space) + right + "\n"
	return []byte(line)
}

// CmdRasterImage wraps a 1-bit MSB-first monochrome bitmap in ESC/POS GS v 0.
func CmdRasterImage(widthBytes, height int, bitmap []byte) []byte {
	if widthBytes <= 0 || height <= 0 || len(bitmap) == 0 {
		return nil
	}
	header := []byte{
		GS, 'v', '0', 0,
		byte(widthBytes & 0xFF), byte((widthBytes >> 8) & 0xFF),
		byte(height & 0xFF), byte((height >> 8) & 0xFF),
	}
	out := make([]byte, 0, len(header)+len(bitmap))
	out = append(out, header...)
	out = append(out, bitmap...)
	return out
}

func containsNonASCII(s string) bool {
	for _, r := range s {
		if r > 0x7F {
			return true
		}
	}
	return false
}
