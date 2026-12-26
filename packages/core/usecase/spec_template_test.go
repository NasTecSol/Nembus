package usecase

import (
	"encoding/json"
	"testing"
)

func TestValidateSpecValues(t *testing.T) {
	schema := json.RawMessage(`{"type":"object","properties":{"color":{"type":"string"},"size":{"type":"string"}}}`)

	// Valid values
	validVals := map[string]any{"color": "red", "size": "M"}
	if err := ValidateSpecValues(schema, validVals); err != nil {
		t.Errorf("ValidateSpecValues(valid) = %v, want nil", err)
	}

	// Missing required since schema has no required fields
	missing := map[string]any{}
	if err := ValidateSpecValues(schema, missing); err != nil {
		t.Errorf("ValidateSpecValues(missing) = %v, want nil", err)
	}

	// Extra key should be OK in draft-07 (additionalProperties default true)
	extra := map[string]any{"color": "blue", "extra": "foo"}
	if err := ValidateSpecValues(schema, extra); err != nil {
		t.Errorf("ValidateSpecValues(extra) = %v, want nil", err)
	}
}

func TestValidatePricingRules(t *testing.T) {
	schema := json.RawMessage(`{"type":"object","properties":{"base_price":{"type":"number"},"lead_time_days":{"type":"integer"}}}`)

	// Valid pricing rules
	valid := json.RawMessage(`{"base_price": 100.50, "lead_time_days": 7}`)
	_, err := ValidateSpecValuesJSON(schema, valid)
	if err != nil {
		t.Errorf("ValidateSpecValuesJSON(valid) = %v, want nil", err)
	}

	// Null values are allowed (JSON Schema draft-07: null is valid for number type)
	invalid := json.RawMessage(`{"base_price": null, "lead_time_days": 7}`)
	_, err = ValidateSpecValuesJSON(schema, invalid)
	if err != nil {
		t.Errorf("ValidateSpecValuesJSON(null allowed) = %v, want nil", err)
	}

	// Lead time days negative is allowed at validation stage (enforced later in ComputeSpecPricing)
	invalid2 := json.RawMessage(`{"base_price": 100, "lead_time_days": -1}`)
	_, err = ValidateSpecValuesJSON(schema, invalid2)
	if err != nil {
		t.Errorf("ValidateSpecValuesJSON(negative lead_time allowed) = %v, want nil", err)
	}
}

func TestValidateSpecValuesJSON(t *testing.T) {
	schema := json.RawMessage(`{"type":"object","properties":{"color":{"type":"string"}}}`)

	valid := json.RawMessage(`{"color": "red"}`)
	values, err := ValidateSpecValuesJSON(schema, valid)
	if err != nil {
		t.Errorf("ValidateSpecValuesJSON(valid) = %v", err)
	}
	if values["color"] != "red" {
		t.Errorf("ValidateSpecValuesJSON valid color = %v, want red", values["color"])
	}

	// Missing optional key should be OK
	values2, err := ValidateSpecValuesJSON(schema, json.RawMessage(`{}`))
	if err != nil {
		t.Errorf("ValidateSpecValuesJSON(empty) = %v", err)
	}
	if values2 == nil {
		t.Error("ValidateSpecValuesJSON(empty) should return empty map, not nil")
	}
}
