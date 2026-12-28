package usecase

import (
	"encoding/json"
	"testing"
)

func TestCalculateLineTax_ParallelExclusive_ST18_FT4(t *testing.T) {
	// PK: 18% Sales Tax + 4% Further Tax, parallel on net base (exclusive)
	b, err := CalculateLineTax(1000.00, false, "ST18+FT4", []TaxComponentInput{
		{Code: "ST", Name: "Sales Tax", RatePercent: 18, Sequence: 1, AppliesOn: "base", GLRoleKey: "sales_tax_payable"},
		{Code: "FT", Name: "Further Tax", RatePercent: 4, Sequence: 2, AppliesOn: "base", GLRoleKey: "further_tax_payable"},
	})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if b.NetBaseCents != 100000 {
		t.Fatalf("net=%d want 100000", b.NetBaseCents)
	}
	if b.TotalTaxCents != 22000 {
		t.Fatalf("total tax=%d want 22000 (18000+4000)", b.TotalTaxCents)
	}
	if b.GrossCents != 122000 {
		t.Fatalf("gross=%d want 122000", b.GrossCents)
	}
	if len(b.Components) != 2 {
		t.Fatalf("components=%d", len(b.Components))
	}
	if b.Components[0].TaxAmountCents != 18000 || b.Components[0].GLRoleKey != "sales_tax_payable" {
		t.Fatalf("ST component wrong: %+v", b.Components[0])
	}
	if b.Components[1].TaxAmountCents != 4000 || b.Components[1].GLRoleKey != "further_tax_payable" {
		t.Fatalf("FT component wrong: %+v", b.Components[1])
	}
	// Invariant: net + sum(components) == gross
	var sum int64
	for _, c := range b.Components {
		sum += c.TaxAmountCents
	}
	if b.NetBaseCents+sum != b.GrossCents {
		t.Fatalf("invariant broken net+tax!=gross: %d+%d!=%d", b.NetBaseCents, sum, b.GrossCents)
	}
}

func TestCalculateLineTax_ParallelExclusive_ST18_WHT4(t *testing.T) {
	// PK: 18% ST + 4% WHT (both parallel on net base) - exclusive
	b, err := CalculateLineTax(2500.00, false, "ST18+WHT4", []TaxComponentInput{
		{Code: "ST", Name: "Sales Tax", RatePercent: 18, Sequence: 1, AppliesOn: "base", GLRoleKey: "sales_tax_payable"},
		{Code: "WHT", Name: "Withholding Tax", RatePercent: 4, Sequence: 2, AppliesOn: "base", GLRoleKey: "wht_payable"},
	})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if b.Components[0].TaxAmountCents != 45000 {
		t.Fatalf("ST=%d want 45000", b.Components[0].TaxAmountCents)
	}
	if b.Components[1].TaxAmountCents != 10000 {
		t.Fatalf("WHT=%d want 10000", b.Components[1].TaxAmountCents)
	}
	if b.GrossCents != 305000 {
		t.Fatalf("gross=%d want 305000", b.GrossCents)
	}
}

func TestCalculateLineTax_Inclusive_PennyReconciliation(t *testing.T) {
	// Inclusive 15% VAT on 115.00 gross => net 100.00, tax 15.00 (clean)
	b, err := CalculateLineTax(115.00, true, "S", []TaxComponentInput{
		{Code: "VAT", Name: "VAT 15%", RatePercent: 15, Sequence: 1, AppliesOn: "base", GLRoleKey: "vat_payable"},
	})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if b.GrossCents != 11500 || b.NetBaseCents != 10000 || b.TotalTaxCents != 1500 {
		t.Fatalf("unexpected breakdown: %+v", b)
	}

	// Messy inclusive: 100.00 gross with 15% VAT => net=86.96, tax=13.04 (penny reconciliation)
	b2, err := CalculateLineTax(100.00, true, "S", []TaxComponentInput{
		{Code: "VAT", Name: "VAT 15%", RatePercent: 15, Sequence: 1, AppliesOn: "base", GLRoleKey: "vat_payable"},
	})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if b2.GrossCents != 10000 {
		t.Fatalf("gross=%d", b2.GrossCents)
	}
	if b2.NetBaseCents+b2.TotalTaxCents != b2.GrossCents {
		t.Fatalf("penny invariant broken: net=%d tax=%d gross=%d", b2.NetBaseCents, b2.TotalTaxCents, b2.GrossCents)
	}
	// 10000/1.15 = 8695.65... => 8696 cents net, 1304 cents tax
	if b2.NetBaseCents != 8696 || b2.TotalTaxCents != 1304 {
		t.Fatalf("expected net=8696 tax=1304 got net=%d tax=%d", b2.NetBaseCents, b2.TotalTaxCents)
	}
}

func TestCalculateLineTax_Inclusive_StackedPennyReconciliation(t *testing.T) {
	// Inclusive stacked 18%+4% on gross 122.00 => net 100.00, ST 18.00, FT 4.00
	b, err := CalculateLineTax(122.00, true, "ST18+FT4", []TaxComponentInput{
		{Code: "ST", Name: "Sales Tax", RatePercent: 18, Sequence: 1, AppliesOn: "base", GLRoleKey: "sales_tax_payable"},
		{Code: "FT", Name: "Further Tax", RatePercent: 4, Sequence: 2, AppliesOn: "base", GLRoleKey: "further_tax_payable"},
	})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if b.NetBaseCents != 10000 || b.TotalTaxCents != 2200 || b.GrossCents != 12200 {
		t.Fatalf("unexpected: net=%d tax=%d gross=%d", b.NetBaseCents, b.TotalTaxCents, b.GrossCents)
	}

	// Messy inclusive stacked: gross 100.00 with 18+4=22% => net = round(10000*100/122)=8197, tax total=1803
	b2, err := CalculateLineTax(100.00, true, "ST18+FT4", []TaxComponentInput{
		{Code: "ST", Name: "Sales Tax", RatePercent: 18, Sequence: 1, AppliesOn: "base", GLRoleKey: "sales_tax_payable"},
		{Code: "FT", Name: "Further Tax", RatePercent: 4, Sequence: 2, AppliesOn: "base", GLRoleKey: "further_tax_payable"},
	})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	var sum int64
	for _, c := range b2.Components {
		sum += c.TaxAmountCents
	}
	if b2.NetBaseCents+sum != b2.GrossCents {
		t.Fatalf("stacked inclusive penny invariant broken: net=%d sumTax=%d gross=%d", b2.NetBaseCents, sum, b2.GrossCents)
	}
	if b2.GrossCents != 10000 {
		t.Fatalf("gross must remain 10000, got %d", b2.GrossCents)
	}
	// Components should be parallel on net base.
	if b2.Components[0].Code != "ST" || b2.Components[1].Code != "FT" {
		t.Fatalf("order wrong: %+v", b2.Components)
	}
	// net 8197: ST=round(8197*18/100)=1475, FT=round(8197*4/100)=328, sum=1803 matches gross-net
	if b2.Components[0].TaxAmountCents+b2.Components[1].TaxAmountCents != b2.TotalTaxCents {
		t.Fatalf("component sum != total: %+v", b2)
	}
}

func TestCalculateLineTax_ZATCA_Categories(t *testing.T) {
	// S - Standard 15%
	s, err := CalculateLineTax(200.00, false, "S", []TaxComponentInput{{Code: "VAT15", Name: "VAT 15%", RatePercent: 15, Sequence: 1, AppliesOn: "base", GLRoleKey: "vat_payable"}})
	if err != nil || s.TotalTaxCents != 3000 || s.GrossCents != 23000 {
		t.Fatalf("ZATCA S wrong: b=%+v err=%v", s, err)
	}
	// Z - Zero rated 0%
	z, err := CalculateLineTax(200.00, false, "Z", []TaxComponentInput{{Code: "ZERO", Name: "Zero Rated", RatePercent: 0, Sequence: 1, AppliesOn: "base", GLRoleKey: "vat_payable"}})
	if err != nil || z.TotalTaxCents != 0 || z.GrossCents != 20000 {
		t.Fatalf("ZATCA Z wrong: b=%+v err=%v", z, err)
	}
	// E - Exempt (no VAT charged, but tracked)
	e, err := CalculateLineTax(200.00, false, "E", []TaxComponentInput{{Code: "EXEMPT", Name: "Exempt", RatePercent: 0, Sequence: 1, AppliesOn: "base", GLRoleKey: "vat_payable"}})
	if err != nil || e.TotalTaxCents != 0 || e.GrossCents != 20000 {
		t.Fatalf("ZATCA E wrong: b=%+v err=%v", e, err)
	}
	// O - Out of scope (no components / zero)
	o, err := CalculateLineTax(200.00, false, "O", nil)
	if err != nil || o.TotalTaxCents != 0 || o.GrossCents != 20000 || o.NetBaseCents != 20000 {
		t.Fatalf("ZATCA O wrong: b=%+v err=%v", o, err)
	}
}

func TestCalculateWHT_Additive(t *testing.T) {
	w, err := CalculateWHT(1220.00, 4.0, "WHT4", "Withholding Tax 4%", "wht_payable")
	if err != nil {
		t.Fatalf("unexpected: %v", err)
	}
	if w.TaxAmountCents != 4880 {
		t.Fatalf("wht=%d want 4880 (1220*4%%)", w.TaxAmountCents)
	}
	if w.GLRoleKey != "wht_payable" {
		t.Fatalf("role=%s", w.GLRoleKey)
	}
}

func TestBuildSalesTaxJournalLines_DR_Equals_CR(t *testing.T) {
	roleMap := map[string]int32{
		"accounts_receivable": 1100,
		"sales_revenue":       4000,
		"sales_tax_payable":   2100,
		"further_tax_payable": 2101,
	}
	lines, err := BuildSalesTaxJournalLines(roleMap, "accounts_receivable", "sales_revenue", 1000.00, map[string]int64{
		"sales_tax_payable":   18000, // 180.00
		"further_tax_payable": 4000,  // 40.00
	}, "INV-001")
	if err != nil {
		t.Fatalf("unexpected: %v", err)
	}
	var dr, cr int64
	seen := map[int32]bool{}
	for _, l := range lines {
		dr += Cents(l.Debit)
		cr += Cents(l.Credit)
		seen[l.AccountID] = true
	}
	if dr != cr {
		t.Fatalf("unbalanced dr=%d cr=%d", dr, cr)
	}
	if dr != 122000 {
		t.Fatalf("expected gross 122000 cents, got dr=%d", dr)
	}
	// Must have 4 lines: AR debit, revenue credit, ST credit, FT credit (separate per component)
	if len(lines) != 4 {
		t.Fatalf("expected 4 lines, got %d: %+v", len(lines), lines)
	}
	if !seen[1100] || !seen[4000] || !seen[2100] || !seen[2101] {
		t.Fatalf("missing expected accounts: %+v", lines)
	}
	// Verify per-component separation
	creditsByAcct := map[int32]int64{}
	for _, l := range lines {
		creditsByAcct[l.AccountID] += Cents(l.Credit)
	}
	if creditsByAcct[2100] != 18000 {
		t.Fatalf("ST credit=%d", creditsByAcct[2100])
	}
	if creditsByAcct[2101] != 4000 {
		t.Fatalf("FT credit=%d", creditsByAcct[2101])
	}
}

func TestBuildSalesTaxJournalLines_StrictRoleResolution(t *testing.T) {
	roleMap := map[string]int32{"accounts_receivable": 1100, "sales_revenue": 4000}
	_, err := BuildSalesTaxJournalLines(roleMap, "accounts_receivable", "sales_revenue", 100.00, map[string]int64{
		"vat_payable": 1500,
	}, "INV-002")
	if err == nil {
		t.Fatalf("expected error for missing vat_payable role mapping")
	}
}

func TestBuildPurchaseTaxJournalLinesWithWHT_DR_Equals_CR(t *testing.T) {
	roleMap := map[string]int32{
		"accounts_payable":  2000,
		"inventory_retail":   1300,
		"input_vat":         1150,
		"wht_payable":       2102,
	}
	// Net 1000, input VAT 150 (recoverable), WHT 40 withheld on gross (additive withholding)
	// DR inventory 1000, DR input_vat 150 = 1150
	// CR AP 1110 (1150-40), CR wht_payable 40 = 1150
	lines, err := BuildPurchaseTaxJournalLinesWithWHT(roleMap, "accounts_payable", "inventory_retail", "wht_payable", 1000.00, map[string]int64{
		"input_vat": 15000,
	}, 4000, "BILL-001")
	if err != nil {
		t.Fatalf("unexpected: %v", err)
	}
	var dr, cr int64
	for _, l := range lines {
		dr += Cents(l.Debit)
		cr += Cents(l.Credit)
	}
	if dr != cr {
		t.Fatalf("unbalanced dr=%d cr=%d", dr, cr)
	}
	if dr != 115000 {
		t.Fatalf("expected total 115000 cents dr, got %d", dr)
	}
	creditsByAcct := map[int32]int64{}
	for _, l := range lines {
		creditsByAcct[l.AccountID] += Cents(l.Credit)
	}
	if creditsByAcct[2000] != 111000 {
		t.Fatalf("AP credit=%d want 111000 (gross 115000 - wht 4000)", creditsByAcct[2000])
	}
	if creditsByAcct[2102] != 4000 {
		t.Fatalf("WHT payable credit=%d want 4000", creditsByAcct[2102])
	}
}

func TestBuildPurchaseTaxJournalLines_DR_Equals_CR(t *testing.T) {
	roleMap := map[string]int32{
		"accounts_payable": 2000,
		"inventory_retail": 1300,
		"input_vat":        1150,
	}
	lines, err := BuildPurchaseTaxJournalLines(roleMap, "accounts_payable", "inventory_retail", 500.00, map[string]int64{
		"input_vat": 7500,
	}, "PO-001")
	if err != nil {
		t.Fatalf("unexpected: %v", err)
	}
	var dr, cr int64
	for _, l := range lines {
		dr += Cents(l.Debit)
		cr += Cents(l.Credit)
	}
	if dr != cr || dr != 57500 {
		t.Fatalf("dr=%d cr=%d", dr, cr)
	}
}

func TestAggregateTaxComponentsByRole_Strict(t *testing.T) {
	b := &TaxBreakdownLine{
		Components: []TaxComponentResult{
			{Code: "ST", GLRoleKey: "sales_tax_payable", TaxAmountCents: 1800},
			{Code: "FT", GLRoleKey: "further_tax_payable", TaxAmountCents: 400},
		},
	}
	totals, err := AggregateTaxComponentsByRole([]*TaxBreakdownLine{b, b})
	if err != nil {
		t.Fatalf("unexpected: %v", err)
	}
	if totals["sales_tax_payable"] != 3600 || totals["further_tax_payable"] != 800 {
		t.Fatalf("totals=%+v", totals)
	}

	// Missing role key should fail strict resolution.
	bad := &TaxBreakdownLine{Components: []TaxComponentResult{{Code: "X", TaxAmountCents: 100}}}
	if _, err := AggregateTaxComponentsByRole([]*TaxBreakdownLine{bad}); err == nil {
		t.Fatalf("expected error for missing gl_role_key")
	}
}

func TestMarshalUnmarshalTaxBreakdown(t *testing.T) {
	b, _ := CalculateLineTax(100.00, false, "S", []TaxComponentInput{{Code: "VAT15", RatePercent: 15, Sequence: 1, AppliesOn: "base", GLRoleKey: "vat_payable"}})
	raw, err := MarshalTaxBreakdown(b)
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	var check map[string]any
	if err := json.Unmarshal(raw, &check); err != nil {
		t.Fatalf("json: %v", err)
	}
	if check["tax_category_code"] != "S" {
		t.Fatalf("missing category: %s", string(raw))
	}
	got, err := UnmarshalTaxBreakdown(raw)
	if err != nil || got == nil {
		t.Fatalf("unmarshal: %v got=%+v", err, got)
	}
	if got.TotalTaxCents != 1500 {
		t.Fatalf("total=%d", got.TotalTaxCents)
	}
}

func TestValidateJournalLines_StillWorks(t *testing.T) {
	// Ensure we didn't break existing validation behavior.
	_, _, err := ValidateJournalLines([]CreateJournalLineInput{{AccountID: 1, Debit: 10}, {AccountID: 2, Credit: 10}})
	if err != nil {
		t.Fatalf("expected valid: %v", err)
	}
}

