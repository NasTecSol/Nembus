package usecase

import "testing"

func TestValidateChartAccountType(t *testing.T) {
	t.Parallel()
	for _, tt := range []struct {
		in    string
		valid bool
	}{
		{"asset", true},
		{"REVENUE", true},
		{"expense", true},
		{"invalid", false},
		{"", false},
	} {
		err := ValidateChartAccountType(tt.in)
		if tt.valid && err != nil {
			t.Fatalf("%q: expected valid, got %v", tt.in, err)
		}
		if !tt.valid && err == nil {
			t.Fatalf("%q: expected invalid", tt.in)
		}
	}
}