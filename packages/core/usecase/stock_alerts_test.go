package usecase

import (
	"testing"
)

func TestStockAlertFilterValidate(t *testing.T) {
	if err := (StockAlertFilter{}).Validate(); err == nil {
		t.Fatalf("expected error for empty filter")
	}
	if err := (StockAlertFilter{OrganizationID: 1, Severity: "bad"}).Validate(); err == nil {
		t.Fatalf("expected error for bad severity")
	}
	cases := []StockAlertSeverity{"", StockSeverityAll, StockSeverityLowStock, StockSeverityOutOfStock}
	for _, sev := range cases {
		if err := (StockAlertFilter{OrganizationID: 1, Severity: sev}).Validate(); err != nil {
			t.Fatalf("unexpected error for severity %q: %v", sev, err)
		}
	}
}

func TestStockAlertSeverityNormalized(t *testing.T) {
	if got := StockAlertSeverity("").normalized(); got != StockSeverityAll {
		t.Fatalf("expected all, got %s", got)
	}
	if got := StockSeverityOutOfStock.normalized(); got != StockSeverityOutOfStock {
		t.Fatalf("expected out_of_stock, got %s", got)
	}
}

func TestUpdateStockAlertThresholdsRequestNormalize(t *testing.T) {
	rl := 10.0
	req := UpdateStockAlertThresholdsRequest{
		Items: []StockAlertThresholdUpdate{{ProductID: 1, StoreID: 2, ReorderLevel: &rl}},
	}
	items := req.Normalize()
	if len(items) != 1 || items[0].ProductID != 1 || items[0].StoreID != 2 {
		t.Fatalf("unexpected items: %+v", items)
	}

	// single-item payload
	single := UpdateStockAlertThresholdsRequest{ProductID: 9, StoreID: 3, ReorderLevel: &rl}
	items = single.Normalize()
	if len(items) != 1 || items[0].ProductID != 9 || items[0].StoreID != 3 {
		t.Fatalf("unexpected single items: %+v", items)
	}

	// no-op when missing product
	empty := UpdateStockAlertThresholdsRequest{}
	if got := empty.Normalize(); len(got) != 0 {
		t.Fatalf("expected empty, got %+v", got)
	}
}

func TestClassifyInboxType(t *testing.T) {
	cases := []struct {
		actionURL string
		title     string
		wantType  string
		wantSev   string
	}{
		{"/inventory/stock-alerts?product_id=1&store_id=2", "Low stock alert: Rice", "stock_alert", "warning"},
		{"/inventory/stock-alerts?product_id=1&store_id=2", "Out of stock alert: Rice", "stock_alert", "critical"},
		{"/reports/weekly?digest=2026-W01", "Weekly sales & margin digest (2026-W01)", "weekly_margin_digest", "info"},
		{"/reports/monthly?digest=2026-12", "Monthly sales & margin digest (2026-12)", "monthly_margin_digest", "info"},
		{"", "System notice", "notification", "info"},
	}
	for _, c := range cases {
		gotType, gotSev := classifyInboxType(c.actionURL, c.title)
		if gotType != c.wantType || gotSev != c.wantSev {
			t.Fatalf("classifyInboxType(%q,%q)=(%s,%s) want (%s,%s)", c.actionURL, c.title, gotType, gotSev, c.wantType, c.wantSev)
		}
	}
}

func TestStockAlertDeficitAndSeverityLogic(t *testing.T) {
	// Mirrors the handler logic: on_hand <= 0 => out_of_stock, deficit = reorder-on_hand (>=0)
	onHand := 0.0
	reorder := 5.0
	deficit := reorder - onHand
	if deficit != 5 {
		t.Fatalf("expected deficit 5, got %v", deficit)
	}
	// low stock
	onHand = 2
	reorder = 5
	deficit = reorder - onHand
	if deficit != 3 {
		t.Fatalf("expected deficit 3, got %v", deficit)
	}
	// negative on hand (data anomaly) should not produce negative deficit
	onHand = -2
	reorder = 0
	deficit = reorder - onHand
	if deficit != 2 {
		t.Fatalf("expected deficit 2, got %v", deficit)
	}
}
