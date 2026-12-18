package usecase

import (
	"encoding/json"
	"testing"
)

func TestValidatePolicyValue(t *testing.T) {
	tests := []struct {
		name      string
		valueType string
		raw       string
		wantErr   bool
	}{
		{name: "valid boolean true", valueType: "boolean", raw: `true`},
		{name: "invalid boolean string", valueType: "boolean", raw: `"true"`, wantErr: true},
		{name: "valid number", valueType: "number", raw: `15.5`},
		{name: "invalid number", valueType: "number", raw: `"abc"`, wantErr: true},
		{name: "valid integer", valueType: "integer", raw: `10`},
		{name: "fractional integer rejected", valueType: "integer", raw: `10.5`, wantErr: true},
		{name: "valid string", valueType: "string", raw: `"standard"`},
		{name: "valid array", valueType: "array", raw: `["cash","card"]`},
		{name: "invalid array object", valueType: "array", raw: `{"cash":1}`, wantErr: true},
		{name: "null rejected", valueType: "boolean", raw: `null`, wantErr: true},
		{name: "malformed json rejected", valueType: "string", raw: `{bad`, wantErr: true},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			out, err := ValidatePolicyValue(tt.valueType, json.RawMessage(tt.raw))
			if (err != nil) != tt.wantErr {
				t.Fatalf("ValidatePolicyValue(%q, %s) err = %v, wantErr %v", tt.valueType, tt.raw, err, tt.wantErr)
			}
			if !tt.wantErr && len(out) == 0 {
				t.Fatalf("expected normalized non-empty JSON output")
			}
		})
	}
}
