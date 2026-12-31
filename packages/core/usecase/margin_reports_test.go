package usecase

import (
	"math"
	"testing"
)

func TestProductMarginFilterValidate(t *testing.T) {
	if err := (ProductMarginFilter{}).Validate(); err == nil {
		t.Fatalf("expected error for empty filter")
	}
	if err := (ProductMarginFilter{OrganizationID: 1, Period: "bad"}).Validate(); err == nil {
		t.Fatalf("expected error for bad period")
	}
	if err := (ProductMarginFilter{OrganizationID: 1, Period: MarginPeriodMonthly}).Validate(); err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
}

func TestSafeMarginPct_ZeroDivision(t *testing.T) {
	if got := safeMarginPct(0, 0); got != 0 {
		t.Fatalf("expected 0, got %v", got)
	}
	if got := safeMarginPct(50, 0); got != 100 {
		t.Fatalf("expected 100, got %v", got)
	}
	if got := safeMarginPct(-25, 0); got != -100 {
		t.Fatalf("expected -100, got %v", got)
	}
	if got := safeMarginPct(25, 100); got != 25 {
		t.Fatalf("expected 25, got %v", got)
	}
}

func TestMarginTier(t *testing.T) {
	cases := []struct {
		pct    float64
		net    float64
		profit float64
		want   string
	}{
		{50, 100, 50, "high"},
		{40, 100, 40, "high"},
		{39.9, 100, 39.9, "healthy"},
		{20, 100, 20, "healthy"},
		{19.9, 100, 19.9, "low"},
		{0, 100, 0, "low"},
		{-1, 100, -1, "loss"},
		{-10, 0, -10, "loss"},
	}
	for _, c := range cases {
		if got := marginTier(c.pct, c.net, c.profit); got != c.want {
			t.Fatalf("marginTier(%v,%v,%v)=%s want %s", c.pct, c.net, c.profit, got, c.want)
		}
	}
}

func TestIsCOGSRoleKey_DynamicRoleBased(t *testing.T) {
	// No hardcoded account codes; role-key driven.
	if !isCOGSRoleKey("cogs", "expense") {
		t.Fatal("expected cogs role key to match")
	}
	if !isCOGSRoleKey("cost_of_goods_sold", "expense") {
		t.Fatal("expected cost_of_goods_sold role key to match")
	}
	if !isCOGSRoleKey("inventory_cost_of_sales", "expense") {
		t.Fatal("expected cost_of_sales substring match")
	}
	if !isCOGSRoleKey("", "cogs") {
		t.Fatal("expected account_type cogs fallback")
	}
	if isCOGSRoleKey("operating_expense", "expense") {
		t.Fatal("operating_expense must not be classified as COGS")
	}
	if isCOGSRoleKey("sales_revenue", "revenue") {
		t.Fatal("revenue must not be classified as COGS")
	}
}

func TestComputePLFromRows_RoleKeyAndTypeAccuracy(t *testing.T) {
	rows := []ProfitLossAccountRow{
		{AccountCode: "4000", AccountName: "Sales Revenue", SystemRoleKey: "sales_revenue", AccountType: "revenue", Amount: 10000},
		{AccountCode: "4100", AccountName: "Service Revenue", SystemRoleKey: "service_revenue", AccountType: "revenue", Amount: 500},
		{AccountCode: "5000", AccountName: "Cost of Goods Sold", SystemRoleKey: "cogs", AccountType: "expense", Amount: 4000},
		{AccountCode: "5100", AccountName: "Freight In", SystemRoleKey: "cost_of_sales_freight", AccountType: "expense", Amount: 200},
		{AccountCode: "6000", AccountName: "Rent Expense", SystemRoleKey: "rent_expense", AccountType: "expense", Amount: 1000},
		{AccountCode: "6100", AccountName: "Salaries", SystemRoleKey: "payroll_expense", AccountType: "expense", Amount: 2000},
	}
	rev, cogs, opex, totalRev, totalCOGS, totalOpEx := computePLFromRows(rows)
	if len(rev) != 2 || len(cogs) != 2 || len(opex) != 2 {
		t.Fatalf("unexpected buckets rev=%d cogs=%d opex=%d", len(rev), len(cogs), len(opex))
	}
	if totalRev != 10500 || totalCOGS != 4200 || totalOpEx != 3000 {
		t.Fatalf("unexpected totals rev=%v cogs=%v opex=%v", totalRev, totalCOGS, totalOpEx)
	}
	net := round2(totalRev - totalCOGS - totalOpEx)
	if net != 3300 {
		t.Fatalf("unexpected net %v", net)
	}
}

func TestSignedGLAmount(t *testing.T) {
	// Revenue: credit-debit
	if got := signedGLAmount("revenue", 100, 1000); got != 900 {
		t.Fatalf("revenue got %v", got)
	}
	// Expense/COGS: debit-credit
	if got := signedGLAmount("expense", 1000, 100); got != 900 {
		t.Fatalf("expense got %v", got)
	}
	if got := signedGLAmount("cogs", 500, 0); got != 500 {
		t.Fatalf("cogs got %v", got)
	}
}

func TestProductMarginSummaryMath(t *testing.T) {
	// Simulate two products: one profitable, one loss-making after "return" adjustment.
	items := []ProductMarginRow{
		{ProductID: 1, UnitsSold: 10, NetRevenue: 1000, COGSTotal: 600, DiscountTotal: 50},
		{ProductID: 2, UnitsSold: 5, NetRevenue: 200, COGSTotal: 250, DiscountTotal: 0},
	}
	var sumUnits, sumNet, sumCOGS, sumDiscount, sumProfit float64
	for i := range items {
		items[i].GrossProfit = round2(items[i].NetRevenue - items[i].COGSTotal)
		items[i].GrossMarginPct = safeMarginPct(items[i].GrossProfit, items[i].NetRevenue)
		items[i].MarginTier = marginTier(items[i].GrossMarginPct, items[i].NetRevenue, items[i].GrossProfit)
		sumUnits += items[i].UnitsSold
		sumNet += items[i].NetRevenue
		sumCOGS += items[i].COGSTotal
		sumDiscount += items[i].DiscountTotal
		sumProfit += items[i].GrossProfit
	}
	if sumUnits != 15 || sumNet != 1200 || sumCOGS != 850 || sumProfit != 350 {
		t.Fatalf("unexpected summary units=%v net=%v cogs=%v profit=%v", sumUnits, sumNet, sumCOGS, sumProfit)
	}
	if items[0].MarginTier != "high" { // 40% boundary = high
		t.Fatalf("expected high, got %s (%v)", items[0].MarginTier, items[0].GrossMarginPct)
	}
	if items[1].MarginTier != "loss" {
		t.Fatalf("expected loss, got %s (%v)", items[1].MarginTier, items[1].GrossMarginPct)
	}
	// zero division safety on margin pct
	if pct := safeMarginPct(items[1].GrossProfit, items[1].NetRevenue); pct != -25 {
		t.Fatalf("expected -25, got %v", pct)
	}
	_ = math.Abs
}

func TestProfitLossFilterValidate(t *testing.T) {
	if err := (ProfitLossFilter{}).Validate(); err == nil {
		t.Fatal("expected error")
	}
	if err := (ProfitLossFilter{OrganizationID: 1, Period: MarginPeriodWeekly}).Validate(); err != nil {
		t.Fatalf("unexpected: %v", err)
	}
	if err := (ProfitLossFilter{OrganizationID: 1, Period: MarginPeriodMonthly}).Validate(); err != nil {
		t.Fatalf("unexpected: %v", err)
	}
	if err := (ProfitLossFilter{OrganizationID: 1, Period: MarginPeriodYearly}).Validate(); err != nil {
		t.Fatalf("unexpected: %v", err)
	}
}
