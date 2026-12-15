//go:build windows

package printing

import (
	"syscall"
	"unicode"
	"unsafe"
)

const (
	rasterWidthPx    = 576 // 80mm thermal printer at 203 DPI
	rasterWidthBytes = rasterWidthPx / 8
	biRGB            = 0
	dibRGBColors     = 0
	fwNormal         = 400
	fwBold           = 700
	defaultCharset   = 1
	dtLeft           = 0x00000000
	dtCenter         = 0x00000001
	dtRight          = 0x00000002
	dtWordBreak      = 0x00000010
	dtSingleLine     = 0x00000020
	dtCalcRect       = 0x00000400
	dtNoPrefix       = 0x00000800
	dtRtlReading     = 0x00020000
	transparentBk    = 1
)

var (
	gdi32                  = syscall.NewLazyDLL("gdi32.dll")
	user32                 = syscall.NewLazyDLL("user32.dll")
	procCreateCompatibleDC = gdi32.NewProc("CreateCompatibleDC")
	procDeleteDC           = gdi32.NewProc("DeleteDC")
	procSelectObject       = gdi32.NewProc("SelectObject")
	procDeleteObject       = gdi32.NewProc("DeleteObject")
	procCreateDIBSection   = gdi32.NewProc("CreateDIBSection")
	procCreateFontW        = gdi32.NewProc("CreateFontW")
	procSetTextColor       = gdi32.NewProc("SetTextColor")
	procSetBkMode          = gdi32.NewProc("SetBkMode")
	procDrawTextW          = user32.NewProc("DrawTextW")
)

type winRect struct {
	Left, Top, Right, Bottom int32
}

type bitmapInfoHeader struct {
	BiSize          uint32
	BiWidth         int32
	BiHeight        int32
	BiPlanes        uint16
	BiBitCount      uint16
	BiCompression   uint32
	BiSizeImage     uint32
	BiXPelsPerMeter int32
	BiYPelsPerMeter int32
	BiClrUsed       uint32
	BiClrImportant  uint32
}

type bitmapInfo struct {
	Header bitmapInfoHeader
	Colors [1]uint32
}

func hasArabicRunes(s string) bool {
	for _, r := range s {
		if unicode.In(r, unicode.Arabic) {
			return true
		}
	}
	return false
}

func createGdiFont(height int32, bold bool) uintptr {
	weight := int32(fwNormal)
	if bold {
		weight = fwBold
	}
	face, _ := syscall.UTF16PtrFromString("Tahoma")
	hFont, _, _ := procCreateFontW.Call(
		uintptr(height),
		0, 0, 0,
		uintptr(weight),
		0, 0, 0,
		defaultCharset,
		0, 0,
		0, // DEFAULT_QUALITY
		0,
		uintptr(unsafe.Pointer(face)),
	)
	return hFont
}

func withRasterCanvas(heightPx int32, draw func(hdc uintptr)) []byte {
	if heightPx <= 0 {
		return nil
	}
	hdc, _, _ := procCreateCompatibleDC.Call(0)
	if hdc == 0 {
		return nil
	}
	defer procDeleteDC.Call(hdc)

	bmi := bitmapInfo{
		Header: bitmapInfoHeader{
			BiSize:        uint32(unsafe.Sizeof(bitmapInfoHeader{})),
			BiWidth:       rasterWidthPx,
			BiHeight:      -heightPx, // top-down DIB
			BiPlanes:      1,
			BiBitCount:    32,
			BiCompression: biRGB,
		},
	}
	var bitsPtr unsafe.Pointer
	hBmp, _, _ := procCreateDIBSection.Call(
		hdc,
		uintptr(unsafe.Pointer(&bmi)),
		dibRGBColors,
		uintptr(unsafe.Pointer(&bitsPtr)),
		0, 0,
	)
	if hBmp == 0 || bitsPtr == nil {
		return nil
	}
	defer procDeleteObject.Call(hBmp)

	oldBmp, _, _ := procSelectObject.Call(hdc, hBmp)
	defer procSelectObject.Call(hdc, oldBmp)

	// Fill white background (0x00FFFFFF)
	pixelCount := int(rasterWidthPx) * int(heightPx)
	pixels := unsafe.Slice((*uint32)(bitsPtr), pixelCount)
	for i := range pixels {
		pixels[i] = 0x00FFFFFF
	}

	procSetBkMode.Call(hdc, transparentBk)
	procSetTextColor.Call(hdc, 0x00000000)

	draw(hdc)

	// Pack 32-bit pixels into 1-bit MSB-first ESC/POS raster bytes (1 = black dot)
	bitmap := make([]byte, rasterWidthBytes*int(heightPx))
	for y := 0; y < int(heightPx); y++ {
		rowOffset := y * rasterWidthPx
		byteRowOffset := y * rasterWidthBytes
		for x := 0; x < rasterWidthPx; x++ {
			px := pixels[rowOffset+x]
			r := (px >> 16) & 0xFF
			g := (px >> 8) & 0xFF
			b := px & 0xFF
			if (r+g+b)/3 < 160 {
				bitmap[byteRowOffset+(x>>3)] |= 0x80 >> uint(x&7)
			}
		}
	}

	return CmdRasterImage(rasterWidthBytes, int(heightPx), bitmap)
}

func measureTextHeight(hdc uintptr, text string, widthPx int32, flags uintptr) int32 {
	utf16, err := syscall.UTF16FromString(text)
	if err != nil || len(utf16) <= 1 {
		return 28
	}
	rc := winRect{Left: 0, Top: 0, Right: widthPx, Bottom: 0}
	procDrawTextW.Call(
		hdc,
		uintptr(unsafe.Pointer(&utf16[0])),
		uintptr(len(utf16)-1),
		uintptr(unsafe.Pointer(&rc)),
		flags|dtCalcRect,
	)
	if rc.Bottom <= 0 {
		return 28
	}
	return rc.Bottom
}

func drawTextRect(hdc uintptr, text string, rc winRect, flags uintptr) {
	utf16, err := syscall.UTF16FromString(text)
	if err != nil || len(utf16) <= 1 {
		return
	}
	procDrawTextW.Call(
		hdc,
		uintptr(unsafe.Pointer(&utf16[0])),
		uintptr(len(utf16)-1),
		uintptr(unsafe.Pointer(&rc)),
		flags,
	)
}

func renderTextLineRaster(text string, align string, bold bool, doubleSize bool) []byte {
	if text == "" {
		return nil
	}
	fontSize := int32(-24)
	if doubleSize {
		fontSize = -38
	}
	flags := uintptr(dtWordBreak | dtNoPrefix)
	switch align {
	case "center":
		flags |= dtCenter
	case "right":
		flags |= dtRight
	default:
		if hasArabicRunes(text) {
			flags |= dtRight
		} else {
			flags |= dtLeft
		}
	}
	if hasArabicRunes(text) {
		flags |= dtRtlReading
	}

	var measuredH int32 = 30
	// Measure height first on a 1px dummy DC
	hdc, _, _ := procCreateCompatibleDC.Call(0)
	if hdc != 0 {
		hFont := createGdiFont(fontSize, bold)
		if hFont != 0 {
			oldFont, _, _ := procSelectObject.Call(hdc, hFont)
			measuredH = measureTextHeight(hdc, text, rasterWidthPx-8, flags) + 6
			procSelectObject.Call(hdc, oldFont)
			procDeleteObject.Call(hFont)
		}
		procDeleteDC.Call(hdc)
	}

	return withRasterCanvas(measuredH, func(dc uintptr) {
		hFont := createGdiFont(fontSize, bold)
		if hFont == 0 {
			return
		}
		defer procDeleteObject.Call(hFont)
		oldFont, _, _ := procSelectObject.Call(dc, hFont)
		defer procSelectObject.Call(dc, oldFont)

		drawTextRect(dc, text, winRect{Left: 4, Top: 2, Right: rasterWidthPx - 4, Bottom: measuredH}, flags)
	})
}

func renderTwoColRaster(left string, right string, bold bool) []byte {
	const fontSize = int32(-22)
	const rowH = int32(30)

	return withRasterCanvas(rowH, func(dc uintptr) {
		hFont := createGdiFont(fontSize, bold)
		if hFont == 0 {
			return
		}
		defer procDeleteObject.Call(hFont)
		oldFont, _, _ := procSelectObject.Call(dc, hFont)
		defer procSelectObject.Call(dc, oldFont)

		leftFlags := uintptr(dtLeft | dtSingleLine | dtNoPrefix)
		if hasArabicRunes(left) {
			leftFlags |= dtRtlReading
		}
		rightFlags := uintptr(dtRight | dtSingleLine | dtNoPrefix)
		if hasArabicRunes(right) {
			rightFlags |= dtRtlReading
		}

		drawTextRect(dc, left, winRect{Left: 4, Top: 2, Right: rasterWidthPx - 4, Bottom: rowH}, leftFlags)
		drawTextRect(dc, right, winRect{Left: 4, Top: 2, Right: rasterWidthPx - 4, Bottom: rowH}, rightFlags)
	})
}

func renderItemRowRaster(name string, qty string, price string, total string) []byte {
	const fontSize = int32(-22)
	// Column layout across 576px: Name [4..300], Qty [304..364], Price [368..468], Total [472..572]
	nameFlags := uintptr(dtWordBreak | dtNoPrefix)
	if hasArabicRunes(name) {
		nameFlags |= dtRight | dtRtlReading
	} else {
		nameFlags |= dtLeft
	}

	var measuredH int32 = 30
	hdc, _, _ := procCreateCompatibleDC.Call(0)
	if hdc != 0 {
		hFont := createGdiFont(fontSize, false)
		if hFont != 0 {
			oldFont, _, _ := procSelectObject.Call(hdc, hFont)
			measuredH = measureTextHeight(hdc, name, 296, nameFlags) + 6
			procSelectObject.Call(hdc, oldFont)
			procDeleteObject.Call(hFont)
		}
		procDeleteDC.Call(hdc)
	}

	return withRasterCanvas(measuredH, func(dc uintptr) {
		hFont := createGdiFont(fontSize, false)
		if hFont == 0 {
			return
		}
		defer procDeleteObject.Call(hFont)
		oldFont, _, _ := procSelectObject.Call(dc, hFont)
		defer procSelectObject.Call(dc, oldFont)

		drawTextRect(dc, name, winRect{Left: 4, Top: 2, Right: 300, Bottom: measuredH}, nameFlags)
		drawTextRect(dc, qty, winRect{Left: 304, Top: 2, Right: 364, Bottom: measuredH}, dtRight|dtSingleLine|dtNoPrefix)
		drawTextRect(dc, price, winRect{Left: 368, Top: 2, Right: 468, Bottom: measuredH}, dtRight|dtSingleLine|dtNoPrefix)
		drawTextRect(dc, total, winRect{Left: 472, Top: 2, Right: 572, Bottom: measuredH}, dtRight|dtSingleLine|dtNoPrefix)
	})
}
