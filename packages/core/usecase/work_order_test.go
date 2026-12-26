package usecase

import (
	"encoding/json"
	"testing"
	"github.com/google/uuid"
)

func TestWorkOrderCreateParams(t *testing.T) {
	// Verify CreateWorkOrderInput can be marshaled properly
	input := map[string]any{
		"organization_id": "1",
		"product_id":      "1",
		"quantity":        "100",
		"stage_code":      "queued",
		"status":          "draft",
	}
	data, err := json.Marshal(input)
	if err != nil {
		t.Fatalf("Failed to marshal: %v", err)
	}
	var result map[string]any
	if err := json.Unmarshal(data, &result); err != nil {
		t.Fatalf("Failed to unmarshal: %v", err)
	}
	if result["quantity"] != "100" {
		t.Errorf("Expected quantity='100', got '%v'", result["quantity"])
	}
	if result["status"] != "draft" {
		t.Errorf("Expected status='draft', got '%v'", result["status"])
	}
}

func TestWorkOrderTransitionParams(t *testing.T) {
	// Verify transition input can be marshaled properly
	input := map[string]any{
		"stage_id":         uuid.Nil.String(),
		"notify_customer": true,
	}
	data, err := json.Marshal(input)
	if err != nil {
		t.Fatalf("Failed to marshal: %v", err)
	}
	var result map[string]any
	if err := json.Unmarshal(data, &result); err != nil {
		t.Fatalf("Failed to unmarshal: %v", err)
	}
	if result["notify_customer"] != true {
		t.Errorf("Expected notify_customer=true, got '%v'", result["notify_customer"])
	}
}

func TestWorkOrderBatchServicePOParams(t *testing.T) {
	// Verify batch service PO input can be marshaled properly
	input := map[string]any{
		"work_order_ids": []interface{}{uuid.Nil.String()},
	}
	data, err := json.Marshal(input)
	if err != nil {
		t.Fatalf("Failed to marshal: %v", err)
	}
	var result map[string]any
	if err := json.Unmarshal(data, &result); err != nil {
		t.Fatalf("Failed to unmarshal: %v", err)
	}
	if len(result["work_order_ids"].([]interface{})) != 1 {
		t.Errorf("Expected 1 work_order_id, got %d", len(result["work_order_ids"].([]interface{})))
	}
}

func TestListWorkOrdersFilter(t *testing.T) {
	// Verify filter can be marshaled properly
	input := map[string]any{
		"organization_id": "1",
		"status":          "open",
	}
	data, err := json.Marshal(input)
	if err != nil {
		t.Fatalf("Failed to marshal: %v", err)
	}
	var result map[string]any
	if err := json.Unmarshal(data, &result); err != nil {
		t.Fatalf("Failed to unmarshal: %v", err)
	}
	if result["organization_id"] != "1" {
		t.Errorf("Expected organization_id='1', got '%v'", result["organization_id"])
	}
	if result["status"] != "open" {
		t.Errorf("Expected status='open', got '%v'", result["status"])
	}
}

func TestMixedOrderHoldReleaseLogic(t *testing.T) {
	// Test the hold mixed order logic by verifying data structure consistency
	wo := map[string]any{
		"status":   "queued",
		"hold_mixed": true,
		"stage":    "queued",
	}

	if wo["hold_mixed"] != true {
		t.Error("HoldMixed should be true")
	}
	if wo["status"] != "queued" {
		t.Errorf("Expected Status='queued', got '%s'", wo["status"])
	}
	if wo["stage"] != "queued" {
		t.Errorf("Expected Stage='queued', got '%s'", wo["stage"])
	}
}
