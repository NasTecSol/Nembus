package usecase

import (
	"testing"

	"github.com/NasTecSol/nembus-sap/mappings"
)

func TestSellingPriceListTypeGuards(t *testing.T) {
	allowed := []string{"retail", "RETAIL", "wholesale", "promotional"}
	for _, v := range allowed {
		if !isSellingPriceListType(v) {
			t.Fatalf("expected %q to be allowed as selling price list type", v)
		}
		if !mappings.IsSellingPriceListType(v) {
			t.Fatalf("expected mappings.IsSellingPriceListType(%q) == true", v)
		}
	}

	blocked := []string{"", "base", "purchase", "BASE", "PURCHASE", "cost", "unknown"}
	for _, v := range blocked {
		if isSellingPriceListType(v) {
			t.Fatalf("expected %q to be blocked from selling price list types", v)
		}
		if mappings.IsSellingPriceListType(v) {
			t.Fatalf("expected mappings.IsSellingPriceListType(%q) == false", v)
		}
	}
}

func TestHasManagerDiscountApproval(t *testing.T) {
	if hasManagerDiscountApproval(nil) {
		t.Fatal("expected nil metadata to not carry manager approval")
	}
	if hasManagerDiscountApproval([]byte(`{}`)) {
		t.Fatal("expected empty metadata to not carry manager approval")
	}
	if hasManagerDiscountApproval([]byte(`{"manager_override_approved":false}`)) {
		t.Fatal("expected false manager_override_approved to be rejected")
	}
	if !hasManagerDiscountApproval([]byte(`{"manager_override_approved":true}`)) {
		t.Fatal("expected manager_override_approved=true to be accepted")
	}
	if !hasManagerDiscountApproval([]byte(`{"manager_approved_by":42}`)) {
		t.Fatal("expected manager_approved_by>0 to be accepted")
	}
}
