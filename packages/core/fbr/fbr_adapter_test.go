package fbr

import (
	"context"
	"errors"
	"testing"

	"github.com/NasTecSol/nembus-core/fiscal"
)

type fakeSender struct {
	lastEndpoint string
	lastPayload  Payload
	result       StatusResult
	err          error
	status       StatusResult
	statusErr    error
}

func (f *fakeSender) SendFBR(_ context.Context, endpoint string, _ Config, payload Payload) (StatusResult, error) {
	f.lastEndpoint = endpoint
	f.lastPayload = payload
	return f.result, f.err
}
func (f *fakeSender) CheckFBRStatus(_ context.Context, endpoint string, _ Config, submissionID string) (StatusResult, error) {
	f.lastEndpoint = endpoint
	f.status.ReferenceID = submissionID
	if f.status.Status == "" {
		f.status.Status = "accepted"
	}
	return f.status, f.statusErr
}

func sampleInvoice() *fiscal.InvoiceContext {
	return &fiscal.InvoiceContext{
		OrganizationID: 7,
		InvoiceID:      "inv-100",
		InvoiceNumber:  "INV-100",
		Date:           "2026-12-28",
		Currency:       "PKR",
		CountryCode:    "PK",
		RegimeConfig: map[string]any{
			"enabled":     true,
			"sandbox":     true,
			"pos_id":      "POS-001",
			"ntn":         "1234567-8",
			"strn":        "3277876123456",
			"branch_code": "MAIN",
		},
		Lines: []fiscal.LineContext{
			{
				LineID: "L1", Description: "Item A", Quantity: "2", NetBaseCents: 10000,
				Components: []fiscal.ComponentContext{
					{Code: "ST18", Name: "Sales Tax 18%", Rate: 18, TaxCents: 1800, TaxableCents: 10000},
					{Code: "FT4", Name: "Further Tax 4%", Rate: 4, TaxCents: 400, TaxableCents: 10000},
				},
			},
			{
				LineID: "L2", Description: "Item B", Quantity: "1", NetBaseCents: 5000,
				Components: []fiscal.ComponentContext{
					{Code: "ST18", Name: "Sales Tax 18%", Rate: 18, TaxCents: 900, TaxableCents: 5000},
				},
			},
		},
	}
}

func TestBuildPayloadFromImmutableTaxBreakdown(t *testing.T) {
	inv := sampleInvoice()
	cfg := Config{Enabled: true, Sandbox: true, POSID: "POS-001", NTN: "1234567-8"}.normalized()
	p, err := BuildPayload(inv, cfg, "Sale Invoice")
	if err != nil {
		t.Fatalf("build payload: %v", err)
	}
	if p.POSID != "POS-001" || p.InvoiceNumber != "INV-100" || p.InvoiceType != "Sale Invoice" {
		t.Fatalf("unexpected header: %+v", p)
	}
	if p.USIN == "" {
		t.Fatalf("expected USIN")
	}
	if len(p.Items) != 2 {
		t.Fatalf("expected 2 items, got %d", len(p.Items))
	}
	// Line 1: net 10000 + ST 1800 + FT 400 = 12200
	if p.Items[0].SaleValue != 10000 || p.Items[0].TaxCharged != 1800 || p.Items[0].FurtherTax != 400 || p.Items[0].TotalAmount != 12200 {
		t.Fatalf("unexpected line 1: %+v", p.Items[0])
	}
	if p.Items[0].TaxRate == "" || p.Items[0].ItemCode != "L1" {
		t.Fatalf("unexpected line 1 metadata: %+v", p.Items[0])
	}
	// Line 2: net 5000 + ST 900 = 5900
	if p.Items[1].SaleValue != 5000 || p.Items[1].TaxCharged != 900 || p.Items[1].FurtherTax != 0 || p.Items[1].TotalAmount != 5900 {
		t.Fatalf("unexpected line 2: %+v", p.Items[1])
	}
	if p.TotalSaleValue != 15000 || p.TotalTaxCharged != 2700 || p.FurtherTax != 400 || p.TotalBillAmount != 18100 {
		t.Fatalf("unexpected totals: %+v", p)
	}
	if p.TotalQuantity != 3 {
		t.Fatalf("expected quantity 3, got %v", p.TotalQuantity)
	}
}

func TestBuildPayloadWHTComponent(t *testing.T) {
	inv := sampleInvoice()
	inv.Lines = []fiscal.LineContext{{
		LineID: "L1", Description: "Service", Quantity: "1", NetBaseCents: 10000,
		Components: []fiscal.ComponentContext{
			{Code: "ST18", Name: "Sales Tax 18%", Rate: 18, TaxCents: 1800},
			{Code: "WHT4", Name: "Withholding Tax 4%", Rate: 4, TaxCents: 400},
		},
	}}
	p, err := BuildPayload(inv, Config{Enabled: true, POSID: "P", NTN: "N"}, "Sale Invoice")
	if err != nil {
		t.Fatalf("build payload: %v", err)
	}
	// WHT is treated as tax component (not further tax) by splitTaxComponents.
	if p.Items[0].TaxCharged != 2200 || p.Items[0].FurtherTax != 0 || p.TotalTaxCharged != 2200 {
		t.Fatalf("unexpected WHT split: %+v", p.Items[0])
	}
}

func TestAdapterSubmitSandboxGracefulWhenNoSender(t *testing.T) {
	a := NewAdapter(nil)
	inv := sampleInvoice() // sandbox=true
	if err := a.SubmitInvoice(context.Background(), inv); err != nil {
		t.Fatalf("expected sandbox/no-sender graceful success, got %v", err)
	}
}

func TestAdapterSubmitDisabledGraceful(t *testing.T) {
	a := NewAdapter(nil)
	inv := sampleInvoice()
	inv.RegimeConfig["enabled"] = false
	if err := a.SubmitInvoice(context.Background(), inv); err != nil {
		t.Fatalf("expected disabled graceful no-op, got %v", err)
	}
}

func TestAdapterSubmitLiveRequiresSender(t *testing.T) {
	a := NewAdapter(nil)
	inv := sampleInvoice()
	inv.RegimeConfig["sandbox"] = false
	inv.RegimeConfig["base_url"] = "https://example.fbr.test"
	err := a.SubmitInvoice(context.Background(), inv)
	if !errors.Is(err, fiscal.ErrNotConfigured) {
		t.Fatalf("expected ErrNotConfigured for missing live sender, got %v", err)
	}
}

func TestAdapterSubmitUsesSenderAndMapsFailure(t *testing.T) {
	s := &fakeSender{result: StatusResult{Status: "accepted", ReferenceID: "FBR-1"}}
	a := NewAdapter(s)
	inv := sampleInvoice()
	if err := a.SubmitInvoice(context.Background(), inv); err != nil {
		t.Fatalf("submit: %v", err)
	}
	if s.lastEndpoint != defaultSandboxURL {
		t.Fatalf("unexpected endpoint: %s", s.lastEndpoint)
	}
	if s.lastPayload.TotalBillAmount != 18100 {
		t.Fatalf("payload not built: %+v", s.lastPayload)
	}

	s2 := &fakeSender{result: StatusResult{Status: "failed", Message: "bad invoice"}}
	a2 := NewAdapter(s2)
	if err := a2.SubmitInvoice(context.Background(), sampleInvoice()); err == nil {
		t.Fatalf("expected failure")
	}
}

func TestAdapterValidateConfig(t *testing.T) {
	a := NewAdapter(nil)
	if err := a.ValidateConfig(context.Background(), 7); !errors.Is(err, fiscal.ErrNotConfigured) {
		t.Fatalf("expected not configured without loader/config, got %v", err)
	}

	a2 := NewAdapterWithConfigLoader(nil, func(_ context.Context, orgID int32) (Config, error) {
		return Config{Enabled: true, POSID: "P1", NTN: "N1"}, nil
	})
	if err := a2.ValidateConfig(context.Background(), 7); err != nil {
		t.Fatalf("validate: %v", err)
	}

	a3 := NewAdapterWithConfigLoader(nil, func(_ context.Context, orgID int32) (Config, error) {
		return Config{Enabled: true, POSID: "", NTN: ""}, nil
	})
	if err := a3.ValidateConfig(context.Background(), 7); !errors.Is(err, fiscal.ErrNotConfigured) {
		t.Fatalf("expected invalid config error, got %v", err)
	}
}

func TestAdapterCreditNotePayloadType(t *testing.T) {
	s := &fakeSender{result: StatusResult{Status: "accepted"}}
	a := NewAdapter(s)
	note := sampleInvoice()
	note.InvoiceType = ""
	if err := a.SubmitCreditNote(context.Background(), note); err != nil {
		t.Fatalf("submit credit note: %v", err)
	}
	if s.lastPayload.InvoiceType != "Credit Note" {
		t.Fatalf("expected Credit Note type, got %s", s.lastPayload.InvoiceType)
	}
}

func TestMapFBRStatus(t *testing.T) {
	cases := map[string]string{
		"accepted": "accepted",
		"posted":   "accepted",
		"pending":  "pending",
		"failed":   "rejected",
		"rejected": "rejected",
		"disabled": "disabled",
		"":         "unknown",
		"WEIRD":    "weird",
	}
	for in, want := range cases {
		if got := mapFBRStatus(in); got != want {
			t.Fatalf("mapFBRStatus(%q)=%q want %q", in, got, want)
		}
	}
}

func TestConfigFromJSON(t *testing.T) {
	cfg, err := ConfigFromJSON([]byte(`{"enabled":true,"sandbox":true,"pos_id":"P1","ntn":"N1"}`))
	if err != nil {
		t.Fatalf("parse: %v", err)
	}
	if !cfg.Enabled || !cfg.Sandbox || cfg.POSID != "P1" || cfg.NTN != "N1" {
		t.Fatalf("unexpected cfg: %+v", cfg)
	}
	empty, err := ConfigFromJSON(nil)
	if err != nil || empty != (Config{}) {
		t.Fatalf("expected empty config, got %+v err=%v", empty, err)
	}
}

func TestStatusForOrgDisabled(t *testing.T) {
	a := NewAdapterWithConfigLoader(&fakeSender{}, func(_ context.Context, orgID int32) (Config, error) {
		return Config{Enabled: false}, nil
	})
	resp, err := a.CheckStatusForOrg(context.Background(), 1, "sub-1")
	if err != nil {
		t.Fatalf("status: %v", err)
	}
	if resp.Status != "disabled" {
		t.Fatalf("expected disabled, got %+v", resp)
	}
}
