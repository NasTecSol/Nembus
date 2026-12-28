package possync

import (
	"encoding/json"
	"reflect"
	"strings"
	"testing"

	"github.com/NasTecSol/nembus-core/grpc/syncpb"
	"github.com/NasTecSol/nembus-core/usecase"
)

func offlineComps(code string, rate float64, seq int, gl string, compliance string) usecase.TaxComponentInput {
	return usecase.TaxComponentInput{
		Code:           code,
		Name:           code,
		RatePercent:    rate,
		Sequence:       seq,
		AppliesOn:      "base",
		GLRoleKey:      gl,
		ComplianceCode: compliance,
	}
}

func TestOfflineTaxParity_StackedST18FT4(t *testing.T) {
	comps := []usecase.TaxComponentInput{
		offlineComps("ST18", 18, 1, "sales_tax_payable", "ST"),
		offlineComps("FT4", 4, 2, "further_tax_payable", "FT"),
	}
	raw, got, err := OfflinePOSLineTax(100, false, "ST18_FT4", comps)
	if err != nil {
		t.Fatalf("OfflinePOSLineTax: %v", err)
	}
	cloud, err := usecase.CalculateLineTax(100, false, "ST18_FT4", comps)
	if err != nil {
		t.Fatalf("CalculateLineTax: %v", err)
	}
	cloudRaw, _ := usecase.MarshalTaxBreakdown(cloud)
	if string(raw) != string(cloudRaw) {
		t.Fatalf("offline breakdown differs from cloud:\noffline=%s\ncloud  =%s", raw, cloudRaw)
	}
	if !reflect.DeepEqual(got, cloud) {
		t.Fatalf("offline result != cloud result: %+v vs %+v", got, cloud)
	}
	if got.TotalTaxCents != 2200 || got.GrossCents != 12200 || got.NetBaseCents != 10000 {
		t.Fatalf("unexpected ST18+FT4 totals: %+v", got)
	}
	if len(got.Components) != 2 || got.Components[0].TaxAmountCents != 1800 || got.Components[1].TaxAmountCents != 400 {
		t.Fatalf("unexpected ST18+FT4 components: %+v", got.Components)
	}
}

func TestOfflineTaxParity_StackedST18WHT4(t *testing.T) {
	comps := []usecase.TaxComponentInput{
		offlineComps("ST18", 18, 1, "sales_tax_payable", "ST"),
	}
	_, breakdown, err := OfflinePOSLineTax(100, false, "ST18", comps)
	if err != nil {
		t.Fatalf("OfflinePOSLineTax: %v", err)
	}
	raw, err := OfflinePOSLineWHT(breakdown, 100, 4, "WHT4", "WHT 4%", "wht_payable")
	if err != nil {
		t.Fatalf("OfflinePOSLineWHT: %v", err)
	}
	cloud, err := usecase.CalculateLineTax(100, false, "ST18", comps)
	if err != nil {
		t.Fatalf("CalculateLineTax: %v", err)
	}
	wht, err := usecase.CalculateWHT(100, 4, "WHT4", "WHT 4%", "wht_payable")
	if err != nil {
		t.Fatalf("CalculateWHT: %v", err)
	}
	cloud.WHT = wht
	cloudRaw, _ := usecase.MarshalTaxBreakdown(cloud)
	if string(raw) != string(cloudRaw) {
		t.Fatalf("offline WHT breakdown differs from cloud:\noffline=%s\ncloud  =%s", raw, cloudRaw)
	}
	var decoded usecase.TaxBreakdownLine
	if err := json.Unmarshal(raw, &decoded); err != nil {
		t.Fatalf("unmarshal offline breakdown: %v", err)
	}
	if decoded.GrossCents != 11800 || decoded.WHT == nil || decoded.WHT.TaxAmountCents != 400 {
		t.Fatalf("unexpected ST18+WHT4 breakdown: %+v", decoded)
	}
}

func TestOfflineTaxParity_ZATCAComplianceCodes(t *testing.T) {
	cases := []struct {
		code       string
		rate       float64
		grossCents int64
		taxCents   int64
	}{
		{"S", 15, 11500, 1500},
		{"Z", 0, 10000, 0},
		{"E", 0, 10000, 0},
		{"O", 0, 10000, 0},
	}
	for _, tc := range cases {
		comps := []usecase.TaxComponentInput{offlineComps("VAT", tc.rate, 1, "vat_payable", tc.code)}
		raw, got, err := OfflinePOSLineTax(100, false, tc.code, comps)
		if err != nil {
			t.Fatalf("code %s: %v", tc.code, err)
		}
		cloud, err := usecase.CalculateLineTax(100, false, tc.code, comps)
		if err != nil {
			t.Fatalf("code %s cloud: %v", tc.code, err)
		}
		cloudRaw, _ := usecase.MarshalTaxBreakdown(cloud)
		if string(raw) != string(cloudRaw) {
			t.Fatalf("code %s offline breakdown differs from cloud", tc.code)
		}
		if got.GrossCents != tc.grossCents || got.TotalTaxCents != tc.taxCents {
			t.Fatalf("code %s totals gross=%d tax=%d", tc.code, got.GrossCents, got.TotalTaxCents)
		}
		if len(got.Components) != 1 || got.Components[0].ComplianceCode != tc.code {
			t.Fatalf("code %s compliance metadata lost: %+v", tc.code, got.Components)
		}
	}
}

func TestOfflineTaxParity_InclusivePennyRemainder(t *testing.T) {
	comps := []usecase.TaxComponentInput{
		offlineComps("A175", 17.5, 1, "vat_payable", "S"),
		offlineComps("B25", 2.5, 2, "further_tax_payable", "FT"),
	}
	raw, got, err := OfflinePOSLineTax(100, true, "S_INCL", comps)
	if err != nil {
		t.Fatalf("OfflinePOSLineTax: %v", err)
	}
	cloud, err := usecase.CalculateLineTax(100, true, "S_INCL", comps)
	if err != nil {
		t.Fatalf("CalculateLineTax: %v", err)
	}
	cloudRaw, _ := usecase.MarshalTaxBreakdown(cloud)
	if string(raw) != string(cloudRaw) {
		t.Fatalf("inclusive offline differs from cloud")
	}
	if got.NetBaseCents+got.TotalTaxCents != got.GrossCents || got.GrossCents != 10000 {
		t.Fatalf("inclusive invariant broken: %+v", got)
	}
	// Remainder is assigned deterministically to the largest-rate component.
	if got.Components[0].TaxAmountCents+got.Components[1].TaxAmountCents != got.TotalTaxCents {
		t.Fatalf("component taxes do not sum to total: %+v", got.Components)
	}
	if got.Components[0].TaxAmountCents != 1459 || got.Components[1].TaxAmountCents != 208 {
		t.Fatalf("unexpected remainder allocation: %+v", got.Components)
	}
}

func TestOfflinePOSLinePayloadCarriesTaxBreakdown(t *testing.T) {
	comps := []usecase.TaxComponentInput{offlineComps("ST18", 18, 1, "sales_tax_payable", "ST")}
	raw, _, err := OfflinePOSLineTax(50, false, "ST18", comps)
	if err != nil {
		t.Fatalf("OfflinePOSLineTax: %v", err)
	}
	line := map[string]any{"id": 7, "transaction_id": 3, "subtotal": 50.0, "tax_amount": 9.0}
	payload, err := OfflinePOSLinePayload(line, raw)
	if err != nil {
		t.Fatalf("OfflinePOSLinePayload: %v", err)
	}
	var decoded map[string]any
	if err := json.Unmarshal(payload, &decoded); err != nil {
		t.Fatalf("unmarshal payload: %v", err)
	}
	tb, ok := decoded["tax_breakdown"].(map[string]any)
	if !ok {
		t.Fatalf("payload missing tax_breakdown object: %s", payload)
	}
	if tb["total_tax_cents"].(float64) != 900 {
		t.Fatalf("unexpected payload tax_breakdown: %v", tb)
	}
}

func TestSkippedDeltaColumns(t *testing.T) {
	if !skippedDeltaColumns("tax_categories")["gl_account_id"] {
		t.Fatal("tax_categories must skip gl_account_id")
	}
	if !skippedDeltaColumns("tax_category_components")["gl_account_id"] {
		t.Fatal("tax_category_components must skip gl_account_id")
	}
	if !skippedDeltaColumns("tenant_payment_methods")["clearing_account_id"] {
		t.Fatal("tenant_payment_methods must skip clearing_account_id")
	}
	if skippedDeltaColumns("products") != nil {
		t.Fatal("products must not skip columns")
	}
}

func TestOfflineReplicationEntitiesRegistered(t *testing.T) {
	if !syncpb.IsPullEntity("tax_category_components") {
		t.Fatal("tax_category_components must be a pull entity")
	}
	if !syncpb.IsPullEntity("tenant_payment_methods") {
		t.Fatal("tenant_payment_methods must be a pull entity")
	}
	if syncpb.PullEntityRank("tax_category_components") <= syncpb.PullEntityRank("tax_categories") {
		t.Fatal("tax_category_components must sort after tax_categories")
	}
	if syncpb.PullEntityRank("tenant_payment_methods") <= syncpb.PullEntityRank("organizations") {
		t.Fatal("tenant_payment_methods must sort after organizations")
	}
}

func TestOfflineLoadQueriesFilterActiveAndEnabled(t *testing.T) {
	if !strings.Contains(offlineTaxComponentsQuery, "is_active = true") {
		t.Fatal("tax component loader must filter active rows")
	}
	if !strings.Contains(offlinePaymentMethodsQuery, "is_active = true AND is_enabled = true") {
		t.Fatal("payment method loader must filter active+enabled rows")
	}
}
