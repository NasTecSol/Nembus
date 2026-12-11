//go:build !windows

package printing

func renderTextLineRaster(_ string, _ string, _ bool, _ bool) []byte {
	return nil
}

func renderTwoColRaster(_ string, _ string, _ bool) []byte {
	return nil
}

func renderItemRowRaster(_ string, _ string, _ string, _ string) []byte {
	return nil
}
