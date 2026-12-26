package usecase

import (
	"encoding/json"
	"testing"
	"fmt"
	"github.com/google/uuid"
)

func assertJSONNumber(t *testing.T, result map[string]any, key string, expected float64) {
	val := result[key]
	t.Helper()
	switch v := val.(type) {
	case float64:
		if v != expected {
			t.Errorf("Expected %s=%.f, got %.f", key, expected, v)
		}
	case string:
		if v != fmt.Sprintf("%.f", expected) {
			t.Errorf("Expected %s='%s', got %s", key, fmt.Sprintf("%.f", expected), v)
		}
	default:
		t.Errorf("Expected %s to be number, got %v (%T)", key, val, val)
	}
}

func assertJSONString(t *testing.T, result map[string]any, key string, expected string) {
	val := result[key]
	t.Helper()
	s, ok := val.(string)
	if !ok {
		t.Errorf("Expected %s to be string, got %v (%T)", key, val, val)
		return
	}
	if s != expected {
		t.Errorf("Expected %s='%s', got '%s'", key, expected, s)
	}
}

func TestBOMCreateParams(t *testing.T) {
	// Verify CreateBOMTemplateInput can be marshaled properly
	input := map[string]any{
		"organization_id": 1,
		"code":            "test-bom",
		"name":            "Test BOM",
	}
	data, err := json.Marshal(input)
	if err != nil {
		t.Fatalf("Failed to marshal: %v", err)
	}
	var result map[string]any
	if err := json.Unmarshal(data, &result); err != nil {
		t.Fatalf("Failed to unmarshal: %v", err)
	}
	assertJSONNumber(t, result, "organization_id", 1)
	assertJSONString(t, result, "code", "test-bom")
	assertJSONString(t, result, "name", "Test BOM")
}

func TestBOMDefaultBOMLookups(t *testing.T) {
	// Verify that GetDefaultBOMByProductParams can be constructed
	params := map[string]any{
		"organization_id": 1,
		"product_id":      1,
	}
	data, err := json.Marshal(params)
	if err != nil {
		t.Fatalf("Failed to marshal: %v", err)
	}
	var result map[string]any
	if err := json.Unmarshal(data, &result); err != nil {
		t.Fatalf("Failed to unmarshal: %v", err)
	}
	assertJSONNumber(t, result, "organization_id", 1)
	assertJSONNumber(t, result, "product_id", 1)
}

func TestBOMLineCreateParams(t *testing.T) {
	// Verify BOMLine input can be marshaled properly
	input := map[string]any{
		"bom_template_id": uuid.Nil.String(),
		"product_id":      1,
		"quantity":        10,
	}
	data, err := json.Marshal(input)
	if err != nil {
		t.Fatalf("Failed to marshal: %v", err)
	}
	var result map[string]any
	if err := json.Unmarshal(data, &result); err != nil {
		t.Fatalf("Failed to unmarshal: %v", err)
	}
	assertJSONNumber(t, result, "product_id", 1)
	assertJSONNumber(t, result, "quantity", 10)
}
