package usecase

import (
	"encoding/json"
	"testing"
	"time"
)

func TestSalesSummaryFilterValidate(t *testing.T) {
	t.Parallel()
	valid := SalesSummaryFilter{OrganizationID: 1, Period: PeriodDaily}
	if err := valid.Validate(); err != nil {
		t.Fatalf("expected valid, got %v", err)
	}
	cases := []SalesSummaryFilter{
		{OrganizationID: 0, Period: PeriodDaily},
		{OrganizationID: 1, Period: "bad"},
		{OrganizationID: 1, Period: PeriodWeekly, DateFrom: time.Date(2026, 2, 2, 0, 0, 0, 0, time.UTC), DateTo: time.Date(2026, 2, 1, 0, 0, 0, 0, time.UTC)},
	}
	for i, c := range cases {
		if err := c.Validate(); err == nil {
			t.Fatalf("case %d expected error", i)
		}
	}
}

func TestNormalizePeriodDatesDefaults(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 12, 31, 12, 0, 0, 0, time.UTC)

	from, to := normalizePeriodDates(now, PeriodDaily, time.Time{}, time.Time{})
	if from.Format("2006-01-02") != "2026-12-31" || to.Day() != 31 {
		t.Fatalf("daily: %v %v", from, to)
	}

	from, to = normalizePeriodDates(now, PeriodWeekly, time.Time{}, time.Time{})
	if from.Weekday() != time.Monday {
		t.Fatalf("weekly should start monday, got %v", from.Weekday())
	}
	if !to.After(from) {
		t.Fatalf("weekly end before start: %v %v", from, to)
	}

	from, to = normalizePeriodDates(now, PeriodMonthly, time.Time{}, time.Time{})
	if from.Day() != 1 || from.Month() != 12 {
		t.Fatalf("monthly start: %v", from)
	}
	if to.Month() != 12 || to.Day() != 31 {
		t.Fatalf("monthly end: %v", to)
	}

	from, to = normalizePeriodDates(now, PeriodYearly, time.Time{}, time.Time{})
	if from.Year() != 2026 || from.Month() != 1 || from.Day() != 1 {
		t.Fatalf("yearly start: %v", from)
	}
	if to.Year() != 2026 || to.Month() != 12 || to.Day() != 31 {
		t.Fatalf("yearly end: %v", to)
	}
}

func TestNormalizePeriodDatesExplicit(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 12, 31, 0, 0, 0, 0, time.UTC)
	from, to := normalizePeriodDates(now, PeriodMonthly, time.Date(2026, 6, 1, 0, 0, 0, 0, time.UTC), time.Date(2026, 6, 30, 0, 0, 0, 0, time.UTC))
	if from.Format("2006-01-02") != "2026-06-01" || to.Format("2006-01-02") != "2026-06-30" {
		t.Fatalf("explicit: %v %v", from, to)
	}
}

func TestComputeDeltaPct(t *testing.T) {
	t.Parallel()
	if v := computeDeltaPct(110, 100); v == nil || *v != 10 {
		t.Fatalf("expected 10, got %v", v)
	}
	if v := computeDeltaPct(90, 100); v == nil || *v != -10 {
		t.Fatalf("expected -10, got %v", v)
	}
	if v := computeDeltaPct(0, 0); v == nil || *v != 0 {
		t.Fatalf("expected 0, got %v", v)
	}
	if v := computeDeltaPct(50, 0); v == nil || *v != 100 {
		t.Fatalf("expected 100, got %v", v)
	}
}

func TestAggregateSalesRows(t *testing.T) {
	t.Parallel()
	rows := []salesRow{
		{Gross: 100, Discount: 10, Net: 90, Tax: 9, TxCount: 1},
		{Gross: 50, Discount: 0, Net: 50, Tax: 5, TxCount: 1},
		{Gross: -20, Discount: 0, Net: -20, Tax: -2, TxCount: -1}, // return
	}
	gross, discount, net, tax, count := aggregateSalesRows(rows)
	if gross != 130 || discount != 10 || net != 120 || tax != 12 || count != 1 {
		t.Fatalf("got gross=%v discount=%v net=%v tax=%v count=%v", gross, discount, net, tax, count)
	}
}

func TestAggregatePayments(t *testing.T) {
	t.Parallel()
	out := aggregatePayments([]paymentRow{
		{Method: "cash", Amount: 100},
		{Method: "Cash", Amount: 50},
		{Method: "card", Amount: 75},
		{Method: "", Amount: 10},
	})
	if len(out) != 3 {
		t.Fatalf("expected 3 methods, got %d: %+v", len(out), out)
	}
	// sorted by amount desc: cash 150, card 75, unknown 10
	if out[0].Method != "cash" || out[0].Amount != 150 || out[0].Count != 2 {
		t.Fatalf("unexpected first: %+v", out[0])
	}
	if out[2].Method != "unknown" {
		t.Fatalf("expected unknown last: %+v", out[2])
	}
}

func TestAggregateTaxComponents(t *testing.T) {
	t.Parallel()
	breakdown := []TaxBreakdownLine{{
		TaxCategoryCode: "S",
		Components: []TaxComponentResult{
			{Code: "VAT", Name: "VAT 15%", TaxAmount: 15},
		},
	}}
	raw, _ := json.Marshal(breakdown)
	out := aggregateTaxComponents([]salesRow{{Breakdown: raw}, {Breakdown: raw}})
	if len(out) != 1 || out[0].Code != "VAT" || out[0].Amount != 30 {
		t.Fatalf("unexpected: %+v", out)
	}
}

func TestBuildSeriesDailyHourlyBuckets(t *testing.T) {
	t.Parallel()
	loc := time.UTC
	from := time.Date(2026, 12, 31, 0, 0, 0, 0, loc)
	to := time.Date(2026, 12, 31, 23, 59, 59, 0, loc)
	rows := []salesRow{
		{At: time.Date(2026, 12, 31, 9, 15, 0, 0, loc), Gross: 100, Discount: 0, Net: 100, Tax: 10, TxCount: 1},
		{At: time.Date(2026, 12, 31, 9, 45, 0, 0, loc), Gross: 50, Discount: 5, Net: 45, Tax: 4.5, TxCount: 1},
	}
	series := buildSeries(rows, from, to, PeriodDaily)
	if len(series) != 24 {
		t.Fatalf("expected 24 hourly buckets, got %d", len(series))
	}
	// 09:00 bucket
	var b9 *SalesSummaryBucket
	for i := range series {
		if series[i].Label == "09:00" {
			b9 = &series[i]
			break
		}
	}
	if b9 == nil {
		t.Fatalf("missing 09:00 bucket")
	}
	if b9.TransactionCount != 2 || b9.NetSales != 145 || b9.GrossSales != 150 {
		t.Fatalf("unexpected bucket: %+v", b9)
	}
}

func TestBuildSeriesYearlyMonthlyBuckets(t *testing.T) {
	t.Parallel()
	loc := time.UTC
	from := time.Date(2026, 1, 1, 0, 0, 0, 0, loc)
	to := time.Date(2026, 12, 31, 23, 59, 59, 0, loc)
	rows := []salesRow{{At: time.Date(2026, 3, 5, 0, 0, 0, 0, loc), Gross: 10, Net: 10, TxCount: 1}}
	series := buildSeries(rows, from, to, PeriodYearly)
	if len(series) != 12 {
		t.Fatalf("expected 12 monthly buckets, got %d", len(series))
	}
	if series[2].Label != "Mar 2026" || series[2].NetSales != 10 {
		t.Fatalf("march bucket wrong: %+v", series[2])
	}
}

func TestFlattenBreakdownArray(t *testing.T) {
	t.Parallel()
	nested := []byte(`[[{"tax_category_code":"S","components":[{"code":"VAT","name":"VAT","rate_percent":15,"applies_on":"base","tax_amount":15,"tax_amount_cents":1500,"sequence":1}],"net_base":100,"net_base_cents":10000,"gross_amount":115,"gross_cents":11500,"total_tax":15,"total_tax_cents":1500,"is_inclusive":false}]]`)
	flat := flattenBreakdownArray(nested)
	var out []map[string]any
	if err := json.Unmarshal(flat, &out); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	if len(out) != 1 {
		t.Fatalf("expected 1 flattened item, got %d: %s", len(out), string(flat))
	}
}
