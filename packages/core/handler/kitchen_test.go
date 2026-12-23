package handler

import "testing"

func TestValidKitchenOutput(t *testing.T) {
	for _, mode := range []string{"display", "printer", "both"} {
		if !validKitchenOutput(mode) {
			t.Errorf("expected %q to be accepted", mode)
		}
	}
	for _, mode := range []string{"", "none", "screen"} {
		if validKitchenOutput(mode) {
			t.Errorf("expected %q to be rejected", mode)
		}
	}
}
