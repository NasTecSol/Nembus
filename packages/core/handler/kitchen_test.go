package handler

import "testing"

func TestValidKitchenTransition(t *testing.T) {
	tests := []struct {
		from, to string
		want     bool
	}{
		{"queued", "preparing", true}, {"queued", "cancelled", true},
		{"preparing", "ready", true}, {"preparing", "cancelled", true},
		{"ready", "served", true}, {"ready", "cancelled", true},
		{"queued", "ready", false}, {"served", "preparing", false}, {"cancelled", "served", false},
	}
	for _, tt := range tests {
		t.Run(tt.from+"_to_"+tt.to, func(t *testing.T) {
			if got := validKitchenTransition(tt.from, tt.to); got != tt.want {
				t.Fatalf("validKitchenTransition(%q,%q)=%v want %v", tt.from, tt.to, got, tt.want)
			}
		})
	}
}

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
