package usecase

import (
	"encoding/json"
	"errors"
	"testing"
	"time"
)

func testSAOrg() *ComplianceOrgContext {
	return &ComplianceOrgContext{
		OrganizationID: 1, OrganizationName: "KSA Demo", CountryCode: "SA",
		Currency: "SAR", FiscalRegime: "zatca", FiscalYearStartMonth: 1,
	}
}

func testPKOrg() *ComplianceOrgContext {
	return &ComplianceOrgContext{
		OrganizationID: 2, OrganizationName: "PK Demo", CountryCode: "PK",
		Currency: "PKR", FiscalRegime: "fbr", FiscalYearStartMonth: 7,
	}
}

func mustBreakdown(t *testing.T, net float64, inclusive bool, category string, comps ...TaxComponentInput) *TaxBreakdownLine {
	t.Helper()
	b, err := CalculateLineTax(net, inclusive, category, comps)
	if err != nil {
		t.Fatalf("CalculateLineTax: %v", err)
	}
	return b
}

func TestAvailableComplianceReports_CountryIsolation(t *testing.T) {
	sa := AvailableComplianceReports("SA")
	if len(sa) != 2 {
		t.Fatalf("SA reports = %d, want 2", len(sa))
	}
	for _, r := range sa {
		if r.CountryCode != "SA" || r.Regime != "zatca" {
			t.Fatalf("SA report wrong scope: %+v", r)
		}
	}
	pk := AvailableComplianceReports("pk") // case-insensitive
	if len(pk) != 3 {
		t.Fatalf("PK reports = %d, want 3", len(pk))
	}
	for _, r := range pk {
		if r.CountryCode != "PK" || r.Regime != "fbr" {
			t.Fatalf("PK report wrong scope: %+v", r)
		}
	}
	if got := AvailableComplianceReports("AE"); len(got) != 0 {
		t.Fatalf("AE reports = %d, want 0", len(got))
	}
	if got := AvailableComplianceReports(""); len(got) != 0 {
		t.Fatalf("empty-country reports = %d, want 0", len(got))
	}
}

func TestComplianceFilterValidationAndCountryGate(t *testing.T) {
	from := time.Date(2026, 7, 10, 0, 0, 0, 0, time.UTC)
	to := time.Date(2026, 7, 1, 0, 0, 0, 0, time.UTC)
	if err := (ComplianceReportFilter{OrganizationID: 1, DateFrom: from, DateTo: to}).validate(); !errors.Is(err, ErrComplianceValidation) {
		t.Fatalf("reversed range err = %v, want ErrComplianceValidation", err)
	}
	if err := (ComplianceReportFilter{OrganizationID: 0}).validate(); !errors.Is(err, ErrComplianceValidation) {
		t.Fatalf("missing org err = %v, want ErrComplianceValidation", err)
	}
	if err := requireComplianceCountry(testPKOrg(), "SA"); !errors.Is(err, ErrComplianceCountryMismatch) {
		t.Fatalf("PK org on SA report err = %v, want ErrComplianceCountryMismatch", err)
	}
	if err := requireComplianceCountry(testSAOrg(), "SA"); err != nil {
		t.Fatalf("SA org on SA report err = %v", err)
	}
}

func TestBuildComplianceVATReturn_SA_BucketsAndCreditNotes(t *testing.T) {
	org := testSAOrg()
	filter := ComplianceReportFilter{
		OrganizationID: 1,
		DateFrom:       time.Date(2026, 7, 1, 0, 0, 0, 0, time.UTC),
		DateTo:         time.Date(2026, 7, 31, 0, 0, 0, 0, time.UTC),
	}
	lines := []ComplianceTaxLine{
		{
			Source: "sales", DocType: "standard", DocNumber: "INV-1", DocDate: "2026-07-02", PartyName: "Customer A",
			Breakdowns: []*TaxBreakdownLine{mustBreakdown(t, 100, false, "S",
				TaxComponentInput{Code: "S", Name: "Standard VAT 15%", RatePercent: 15, Sequence: 1, GLRoleKey: "tax_payable", ComplianceCode: "S"})},
		},
		{
			Source: "sales", DocType: "credit_note", DocNumber: "CN-1", DocDate: "2026-07-03", PartyName: "Customer A",
			Breakdowns: []*TaxBreakdownLine{mustBreakdown(t, 40, false, "S",
				TaxComponentInput{Code: "S", Name: "Standard VAT 15%", RatePercent: 15, Sequence: 1, GLRoleKey: "tax_payable", ComplianceCode: "S"})},
		},
		{
			// Inclusive sale: bucket must resolve from S_INCL category code and use exact net/tax.
			Source: "sales", DocType: "standard", DocNumber: "INV-2", DocDate: "2026-07-04", PartyName: "Customer B",
			Breakdowns: []*TaxBreakdownLine{mustBreakdown(t, 69, true, "S_INCL",
				TaxComponentInput{Code: "VAT15", Name: "Standard VAT 15% (Inclusive)", RatePercent: 15, Sequence: 1, GLRoleKey: "tax_payable", ComplianceCode: "S"})},
		},
		{
			Source: "sales", DocType: "standard", DocNumber: "INV-3", DocDate: "2026-07-05", PartyName: "Customer C",
			Breakdowns: []*TaxBreakdownLine{mustBreakdown(t, 200, false, "Z",
				TaxComponentInput{Code: "Z", Name: "Zero Rated", RatePercent: 0, Sequence: 1, GLRoleKey: "tax_payable", ComplianceCode: "Z"})},
		},
		{
			Source: "sales", DocType: "standard", DocNumber: "INV-4", DocDate: "2026-07-06", PartyName: "Customer D",
			Breakdowns: []*TaxBreakdownLine{mustBreakdown(t, 50, false, "E",
				TaxComponentInput{Code: "E", Name: "Exempt", RatePercent: 0, Sequence: 1, GLRoleKey: "tax_payable", ComplianceCode: "E"})},
		},
		{
			Source: "sales", DocType: "standard", DocNumber: "INV-5", DocDate: "2026-07-07", PartyName: "Customer E",
			Breakdowns: []*TaxBreakdownLine{mustBreakdown(t, 30, false, "O",
				TaxComponentInput{Code: "O", Name: "Out of Scope", RatePercent: 0, Sequence: 1, GLRoleKey: "tax_payable", ComplianceCode: "O"})},
		},
		{
			Source: "purchase", DocType: "purchase", DocNumber: "PO-1", DocDate: "2026-07-08", PartyName: "Vendor A",
			Breakdowns: []*TaxBreakdownLine{mustBreakdown(t, 80, false, "S",
				TaxComponentInput{Code: "S", Name: "Standard VAT 15%", RatePercent: 15, Sequence: 1, GLRoleKey: "tax_payable", ComplianceCode: "S"})},
		},
	}

	got := BuildComplianceVATReturn(org, filter, lines)
	if got.CountryCode != "SA" || got.Regime != "zatca" || got.Currency != "SAR" {
		t.Fatalf("unexpected header: %+v", got)
	}
	if got.DateFrom != "2026-07-01" || got.DateTo != "2026-07-31" {
		t.Fatalf("unexpected date range: %s..%s", got.DateFrom, got.DateTo)
	}
	if len(got.Buckets) != 4 {
		t.Fatalf("buckets = %d, want 4", len(got.Buckets))
	}
	byCode := map[string]ComplianceVATBucket{}
	for _, b := range got.Buckets {
		byCode[b.Code] = b
	}
	// S: 100 + (69 inclusive -> net 60, tax 9) - 40 credit = 120 net, tax 15 + 9 - 6 = 18.
	if byCode["S"].SalesNet != 120 || byCode["S"].SalesTax != 18 {
		t.Fatalf("S sales = net %v tax %v, want 120/18", byCode["S"].SalesNet, byCode["S"].SalesTax)
	}
	if byCode["S"].PurchasesNet != 80 || byCode["S"].PurchasesTax != 12 {
		t.Fatalf("S purchases = net %v tax %v, want 80/12", byCode["S"].PurchasesNet, byCode["S"].PurchasesTax)
	}
	if byCode["Z"].SalesNet != 200 || byCode["Z"].SalesTax != 0 {
		t.Fatalf("Z sales = %+v, want net 200 tax 0", byCode["Z"])
	}
	if byCode["E"].SalesNet != 50 {
		t.Fatalf("E sales net = %v, want 50", byCode["E"].SalesNet)
	}
	if byCode["O"].SalesNet != 30 {
		t.Fatalf("O sales net = %v, want 30", byCode["O"].SalesNet)
	}
	if got.TotalSalesNet != 400 || got.TotalSalesTax != 18 {
		t.Fatalf("totals sales = net %v tax %v, want 400/18", got.TotalSalesNet, got.TotalSalesTax)
	}
	if got.TotalPurchasesNet != 80 || got.TotalPurchasesTax != 12 {
		t.Fatalf("totals purchases = net %v tax %v, want 80/12", got.TotalPurchasesNet, got.TotalPurchasesTax)
	}
	if got.NetVATPayable != 6 {
		t.Fatalf("net VAT payable = %v, want 6", got.NetVATPayable)
	}
	if byCode["S"].LabelAR == "" || byCode["S"].LabelEN == "" {
		t.Fatalf("expected bilingual bucket labels, got %+v", byCode["S"])
	}
}

func TestBuildBilingualTrialBalanceAndBalanceSheet(t *testing.T) {
	org := testSAOrg()
	filter := ComplianceReportFilter{OrganizationID: 1}
	rows := []ComplianceAccountBalanceRow{
		{
			AccountID: 1, AccountCode: "1010", AccountName: "Cash on Hand", AccountType: "asset",
			SystemRoleKey: "cash", NameAR: "النقد في الصندوق",
			Labels: map[string]string{"en": "Cash on Hand", "ar": "النقد في الصندوق"}, DebitCents: 100000,
		},
		{
			AccountID: 2, AccountCode: "2010", AccountName: "Accounts Payable", AccountType: "liability",
			SystemRoleKey: "accounts_payable", Labels: map[string]string{"en": "Accounts Payable", "ar": "الذمم الدائنة"},
			CreditCents: 30000,
		},
		{
			AccountID: 3, AccountCode: "4000", AccountName: "Sales Revenue", AccountType: "revenue",
			SystemRoleKey: "sales_revenue", NameAR: "إيرادات المبيعات", CreditCents: 100000,
		},
		{
			AccountID: 4, AccountCode: "5000", AccountName: "Cost of Goods Sold", AccountType: "expense",
			SystemRoleKey: "cogs", Labels: map[string]string{"en": "Cost of Goods Sold", "ar": "تكلفة البضاعة المباعة"},
			DebitCents: 30000,
		},
	}

	rep := BuildBilingualFinancialReport(org, filter, rows)
	tb := rep.TrialBalance
	if !tb.Balanced || tb.TotalDebit != 1300 || tb.TotalCredit != 1300 {
		t.Fatalf("trial balance not balanced: debit=%v credit=%v balanced=%v", tb.TotalDebit, tb.TotalCredit, tb.Balanced)
	}
	if len(tb.Rows) != 4 {
		t.Fatalf("tb rows = %d, want 4", len(tb.Rows))
	}
	// rows sorted by account code; AR fallback from labels where name_ar is empty.
	if tb.Rows[0].AccountCode != "1010" || tb.Rows[0].NameAR != "النقد في الصندوق" || tb.Rows[0].SystemRoleKey != "cash" {
		t.Fatalf("unexpected first tb row: %+v", tb.Rows[0])
	}
	if tb.Rows[1].AccountCode != "2010" || tb.Rows[1].NameAR != "الذمم الدائنة" {
		t.Fatalf("expected AR label fallback from labels map, got %+v", tb.Rows[1])
	}
	if tb.Rows[0].Balance != 1000 || tb.Rows[1].Balance != -300 {
		t.Fatalf("unexpected TB balances: cash=%v ap=%v", tb.Rows[0].Balance, tb.Rows[1].Balance)
	}

	bs := rep.BalanceSheet
	if !bs.Balanced {
		t.Fatalf("balance sheet not balanced: assets=%v liab+eq=%v", bs.TotalAssets, bs.TotalLiabilitiesAndEquity)
	}
	if bs.TotalAssets != 1000 || bs.TotalLiabilities != 300 || bs.TotalEquity != 0 {
		t.Fatalf("unexpected BS totals: %+v", bs)
	}
	if bs.TotalRevenue != 1000 || bs.TotalExpense != 300 || bs.NetIncome != 700 {
		t.Fatalf("unexpected BS income: rev=%v exp=%v ni=%v", bs.TotalRevenue, bs.TotalExpense, bs.NetIncome)
	}
	if bs.TotalLiabilitiesAndEquity != 1000 {
		t.Fatalf("liab+equity = %v, want 1000", bs.TotalLiabilitiesAndEquity)
	}
	if len(bs.Sections) != 5 || bs.Sections[0].Key != "assets" || bs.Sections[0].LabelAR != "الأصول" {
		t.Fatalf("unexpected BS sections: %+v", bs.Sections)
	}
	if rep.Currency != "SAR" || rep.CountryCode != "SA" {
		t.Fatalf("unexpected header: %+v", rep)
	}
}

func TestBuildFBRSalesTaxReconciliation_StackedTaxes(t *testing.T) {
	org := testPKOrg()
	filter := ComplianceReportFilter{OrganizationID: 2}
	st18 := TaxComponentInput{Code: "ST18", Name: "Sales Tax 18%", RatePercent: 18, Sequence: 1, GLRoleKey: "tax_payable", ComplianceCode: "ST"}
	ft4 := TaxComponentInput{Code: "FT4", Name: "Further Tax 4%", RatePercent: 4, Sequence: 2, GLRoleKey: "further_tax_payable", ComplianceCode: "FT"}
	wht4 := TaxComponentInput{Code: "WHT4", Name: "Withholding Tax 4%", RatePercent: 4, Sequence: 2, GLRoleKey: "wht_payable", ComplianceCode: "WHT"}

	lines := []ComplianceTaxLine{
		{Source: "sales", DocType: "standard", DocNumber: "SI-1", PartyName: "Buyer A",
			Breakdowns: []*TaxBreakdownLine{mustBreakdown(t, 100, false, "ST18", st18)}},
		{Source: "sales", DocType: "standard", DocNumber: "SI-2", PartyName: "Buyer B",
			Breakdowns: []*TaxBreakdownLine{mustBreakdown(t, 100, false, "ST18_FT4", st18, ft4)}},
		{Source: "sales", DocType: "standard", DocNumber: "SI-3", PartyName: "Buyer C",
			Breakdowns: []*TaxBreakdownLine{mustBreakdown(t, 100, false, "ST18_WHT4", st18, wht4)}},
		{Source: "sales", DocType: "credit_note", DocNumber: "CN-1", PartyName: "Buyer A",
			Breakdowns: []*TaxBreakdownLine{mustBreakdown(t, 20, false, "ST18", st18)}},
		{Source: "purchase", DocType: "purchase", DocNumber: "PI-1", PartyName: "Vendor X",
			Breakdowns: []*TaxBreakdownLine{mustBreakdown(t, 50, false, "ST18", st18)}},
	}

	got := BuildFBRSalesTaxReconciliation(org, filter, lines)
	if got.CountryCode != "PK" || got.Regime != "fbr" || got.Currency != "PKR" {
		t.Fatalf("unexpected header: %+v", got)
	}
	// Output ST taxable = 100 + 100 + 100 - 20 = 280; ST tax = 18 + 18 + 18 - 3.6 = 50.4.
	if got.OutputTaxableValue != 280 || got.OutputTax != 50.4 {
		t.Fatalf("output = taxable %v tax %v, want 280/50.4", got.OutputTaxableValue, got.OutputTax)
	}
	if got.FurtherTaxableValue != 100 || got.FurtherTax != 4 {
		t.Fatalf("further = taxable %v tax %v, want 100/4", got.FurtherTaxableValue, got.FurtherTax)
	}
	if got.InputTaxableValue != 50 || got.InputTax != 9 {
		t.Fatalf("input = taxable %v tax %v, want 50/9", got.InputTaxableValue, got.InputTax)
	}
	if got.WHTDeducted != 4 {
		t.Fatalf("wht deducted = %v, want 4", got.WHTDeducted)
	}
	// Net = Output - Input + Further = 50.4 - 9 + 4 = 45.4.
	if got.NetSalesTaxPayable != 45.4 {
		t.Fatalf("net payable = %v, want 45.4", got.NetSalesTaxPayable)
	}
	if len(got.OutputByCode) != 3 {
		t.Fatalf("output_by_code = %+v, want 3 codes", got.OutputByCode)
	}
	if got.OutputByCode[0].Code != "FT" || got.OutputByCode[0].TaxAmount != 4 {
		t.Fatalf("output_by_code[0] = %+v, want FT 4", got.OutputByCode[0])
	}
	if got.OutputByCode[1].Code != "ST" || got.OutputByCode[1].TaxableValue != 280 || got.OutputByCode[1].TaxAmount != 50.4 {
		t.Fatalf("output_by_code[1] = %+v, want ST 280/50.4", got.OutputByCode[1])
	}
	if got.OutputByCode[2].Code != "WHT" || got.OutputByCode[2].TaxAmount != 4 {
		t.Fatalf("output_by_code[2] = %+v, want WHT 4", got.OutputByCode[2])
	}
	if len(got.InputByCode) != 1 || got.InputByCode[0].Code != "ST" || got.InputByCode[0].TaxAmount != 9 {
		t.Fatalf("input_by_code = %+v, want ST 9", got.InputByCode)
	}
}

func TestBuildProvincialTaxBreakdown_PK(t *testing.T) {
	org := testPKOrg()
	filter := ComplianceReportFilter{OrganizationID: 2}
	mk := func(code, compliance, role string, rate float64, net float64) ComplianceTaxLine {
		return ComplianceTaxLine{
			Source: "sales", DocType: "standard", DocNumber: "SI-" + code, PartyName: "Buyer",
			Breakdowns: []*TaxBreakdownLine{mustBreakdown(t, net, false, code,
				TaxComponentInput{Code: code, Name: code + " Services Tax", RatePercent: rate, Sequence: 1, GLRoleKey: role, ComplianceCode: compliance})},
		}
	}
	lines := []ComplianceTaxLine{
		mk("SRB_SST15", "SRB", "provincial_sales_tax_payable", 15, 100),   // 15
		mk("PRA_SST16", "PRA", "provincial_sales_tax_payable", 16, 200),   // 32
		mk("KPRA_SST15", "KPRA", "provincial_sales_tax_payable", 15, 100), // 15
		mk("BRA_SST15", "BRA", "provincial_sales_tax_payable", 15, 50),    // 7.5
		mk("PST_MISC", "", "provincial_sales_tax_payable", 10, 10),        // 1 -> UNALLOCATED
	}

	got := BuildProvincialTaxBreakdown(org, filter, lines)
	if len(got.Lines) != 5 {
		t.Fatalf("lines = %d, want 5", len(got.Lines))
	}
	want := []struct {
		code    string
		taxable float64
		tax     float64
	}{
		{"SRB", 100, 15}, {"PRA", 200, 32}, {"KPRA", 100, 15}, {"BRA", 50, 7.5}, {"UNALLOCATED", 10, 1},
	}
	for i, w := range want {
		l := got.Lines[i]
		if l.Code != w.code || l.TaxableValue != w.taxable || l.TaxAmount != w.tax {
			t.Fatalf("line[%d] = %+v, want %s %v/%v", i, l, w.code, w.taxable, w.tax)
		}
		if l.Authority == "" {
			t.Fatalf("line[%d] missing authority", i)
		}
	}
	if got.TotalTaxableValue != 460 || got.TotalTax != 70.5 {
		t.Fatalf("totals = %v/%v, want 460/70.5", got.TotalTaxableValue, got.TotalTax)
	}

	empty := BuildProvincialTaxBreakdown(org, filter, nil)
	if len(empty.Lines) != 4 || empty.TotalTax != 0 {
		t.Fatalf("empty breakdown = %+v, want 4 zero lines", empty)
	}
}

func TestBuildWHTDeductionLedger(t *testing.T) {
	org := testPKOrg()
	filter := ComplianceReportFilter{OrganizationID: 2}
	st18 := TaxComponentInput{Code: "ST18", Name: "Sales Tax 18%", RatePercent: 18, Sequence: 1, GLRoleKey: "tax_payable", ComplianceCode: "ST"}
	wht4 := TaxComponentInput{Code: "WHT4", Name: "Withholding Tax 4%", RatePercent: 4, Sequence: 2, GLRoleKey: "wht_payable", ComplianceCode: "WHT"}

	lines := []ComplianceTaxLine{
		{Source: "sales", DocType: "standard", DocNumber: "SI-2", DocDate: "2026-07-05", PartyName: "Alpha Trader",
			Breakdowns: []*TaxBreakdownLine{mustBreakdown(t, 100, false, "ST18_WHT4", st18, wht4)}},
		{Source: "purchase", DocType: "purchase", DocNumber: "PI-1", DocDate: "2026-07-01", PartyName: "Beta Supplies",
			Breakdowns: []*TaxBreakdownLine{mustBreakdown(t, 50, false, "ST18_WHT4", st18, wht4)}},
		{
			// Legacy additive WHT field on the breakdown is also captured.
			Source: "sales", DocType: "standard", DocNumber: "SI-1", DocDate: "2026-07-03", PartyName: "Gamma Co",
			Breakdowns: []*TaxBreakdownLine{{
				TaxCategoryCode: "ST18", NetBase: 200, NetBaseCents: 20000, GrossAmount: 236, GrossCents: 23600,
				TotalTax: 36, TotalTaxCents: 3600,
				Components: []TaxComponentResult{{Code: "ST18", Name: "Sales Tax 18%", RatePercent: 18, GLRoleKey: "tax_payable", ComplianceCode: "ST", TaxAmount: 36, TaxAmountCents: 3600, Sequence: 1}},
				WHT:        &TaxComponentResult{Code: "WHT2", Name: "Withholding Tax 2%", RatePercent: 2, GLRoleKey: "wht_payable", ComplianceCode: "WHT", TaxAmount: 4, TaxAmountCents: 400, Sequence: 999},
			}},
		},
	}

	got := BuildWHTDeductionLedger(org, filter, lines)
	if len(got.Entries) != 3 {
		t.Fatalf("entries = %d, want 3 (%+v)", len(got.Entries), got.Entries)
	}
	// Sorted by date: 07-01 PI-1, 07-03 SI-1, 07-05 SI-2.
	if got.Entries[0].DocumentNumber != "PI-1" || got.Entries[0].PartyName != "Beta Supplies" || got.Entries[0].TaxAmount != 2 {
		t.Fatalf("entry[0] = %+v", got.Entries[0])
	}
	if got.Entries[1].DocumentNumber != "SI-1" || got.Entries[1].ComponentCode != "WHT2" || got.Entries[1].TaxAmount != 4 {
		t.Fatalf("entry[1] = %+v", got.Entries[1])
	}
	if got.Entries[2].DocumentNumber != "SI-2" || got.Entries[2].PartyName != "Alpha Trader" || got.Entries[2].TaxAmount != 4 {
		t.Fatalf("entry[2] = %+v", got.Entries[2])
	}
	if len(got.TotalsByComponent) != 2 {
		t.Fatalf("totals_by_component = %+v, want 2", got.TotalsByComponent)
	}
	if got.TotalsByComponent[0].ComponentCode != "WHT2" || got.TotalsByComponent[0].TaxAmount != 4 || got.TotalsByComponent[0].EntryCount != 1 {
		t.Fatalf("totals[0] = %+v", got.TotalsByComponent[0])
	}
	if got.TotalsByComponent[1].ComponentCode != "WHT4" || got.TotalsByComponent[1].TaxAmount != 6 || got.TotalsByComponent[1].EntryCount != 2 {
		t.Fatalf("totals[1] = %+v", got.TotalsByComponent[1])
	}
	if got.TotalTax != 10 {
		t.Fatalf("total tax = %v, want 10", got.TotalTax)
	}
}

func TestDecodeStoredTaxBreakdowns_ObjectArrayEmpty(t *testing.T) {
	b := mustBreakdown(t, 100, false, "S",
		TaxComponentInput{Code: "S", Name: "Standard VAT 15%", RatePercent: 15, Sequence: 1, GLRoleKey: "tax_payable", ComplianceCode: "S"})
	rawObj, err := MarshalTaxBreakdown(b)
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	got, err := DecodeStoredTaxBreakdowns(rawObj)
	if err != nil || len(got) != 1 || got[0].NetBaseCents != 10000 || got[0].TotalTaxCents != 1500 {
		t.Fatalf("object decode = %+v err=%v", got, err)
	}

	arr, _ := json.Marshal([]json.RawMessage{rawObj, rawObj})
	got, err = DecodeStoredTaxBreakdowns(arr)
	if err != nil || len(got) != 2 {
		t.Fatalf("array decode = %d err=%v", len(got), err)
	}

	for _, empty := range []string{"", "null", "[]", "{}"} {
		got, err := DecodeStoredTaxBreakdowns([]byte(empty))
		if err != nil || got != nil {
			t.Fatalf("empty %q decode = %+v err=%v", empty, got, err)
		}
	}
}
