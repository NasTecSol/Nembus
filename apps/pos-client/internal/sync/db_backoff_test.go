package sync

import (
	"testing"
	"time"
)

func TestLocalDBBackoffDuration(t *testing.T) {
	cases := []struct {
		failures int
		want     time.Duration
	}{
		{1, 15 * time.Second},
		{2, 30 * time.Second},
		{3, 60 * time.Second},
		{4, 120 * time.Second},
		{10, 120 * time.Second},
	}
	for _, tc := range cases {
		got := localDBBackoffDuration(tc.failures)
		if got != tc.want {
			t.Errorf("localDBBackoffDuration(%d) = %v, want %v", tc.failures, got, tc.want)
		}
	}
}
