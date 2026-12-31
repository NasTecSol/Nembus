package fiscal

import (
	"context"
	"errors"
	"testing"
)

type fakeRepo struct {
	cfg TenantFiscalConfig
	err error
}

func (f fakeRepo) GetActiveFiscalConfig(_ context.Context, orgID int32) (TenantFiscalConfig, error) {
	if f.err != nil {
		return TenantFiscalConfig{}, f.err
	}
	cfg := f.cfg
	if cfg.OrganizationID == 0 {
		cfg.OrganizationID = orgID
	}
	return cfg, nil
}

type fakeAdapter struct {
	regime       string
	validateErr  error
	submitErr    error
	creditErr    error
	status       StatusResponse
	statusErr    error
	lastValidate int32
	lastSubmit   *InvoiceContext
	lastCredit   *InvoiceContext
	lastStatus   string
}

func (f *fakeAdapter) SubmitInvoice(_ context.Context, invoice *InvoiceContext) error {
	f.lastSubmit = invoice
	return f.submitErr
}
func (f *fakeAdapter) SubmitCreditNote(_ context.Context, note *InvoiceContext) error {
	f.lastCredit = note
	return f.creditErr
}
func (f *fakeAdapter) CheckStatus(_ context.Context, submissionID string) (StatusResponse, error) {
	f.lastStatus = submissionID
	if f.status.Regime == "" {
		f.status.Regime = f.regime
	}
	if f.status.Status == "" {
		f.status.Status = "submitted"
	}
	return f.status, f.statusErr
}
func (f *fakeAdapter) ValidateConfig(_ context.Context, orgID int32) error {
	f.lastValidate = orgID
	return f.validateErr
}

func newTestRouter() (*Router, *fakeAdapter, *fakeAdapter, *fakeAdapter) {
	r := NewRouter()
	zatca := &fakeAdapter{regime: RegimeZATCA}
	fbr := &fakeAdapter{regime: RegimeFBR}
	noop := &fakeAdapter{regime: RegimeNoop}
	r.Register(RegimeZATCA, zatca)
	r.Register(RegimeFBR, fbr)
	r.Register(RegimeNoop, noop)
	r.SetFallback(noop)
	return r, zatca, fbr, noop
}

func TestRouterResolveRegimes(t *testing.T) {
	r, zatca, fbr, noop := newTestRouter()
	got, err := r.Resolve("zatca")
	if err != nil || got != zatca {
		t.Fatalf("expected zatca adapter, got %v err=%v", got, err)
	}
	got, err = r.Resolve("FBR")
	if err != nil || got != fbr {
		t.Fatalf("expected fbr adapter, got %v err=%v", got, err)
	}
	got, err = r.Resolve("noop")
	if err != nil || got != noop {
		t.Fatalf("expected noop adapter, got %v err=%v", got, err)
	}
	_, err = r.Resolve("egypt_eta")
	if !errors.Is(err, ErrUnknownRegime) {
		t.Fatalf("expected ErrUnknownRegime, got %v", err)
	}
	_, err = r.Resolve("")
	if !errors.Is(err, ErrMissingRegime) {
		t.Fatalf("expected ErrMissingRegime, got %v", err)
	}
}

func TestRouterResolveForTenantDrivenByFiscalConfig(t *testing.T) {
	r, zatca, fbr, _ := newTestRouter()
	ctx := context.Background()

	adapter, cfg, err := r.ResolveForTenant(ctx, fakeRepo{cfg: TenantFiscalConfig{OrganizationID: 10, CountryCode: "SA", FiscalRegime: "zatca", IsActive: true}}, 10)
	if err != nil || adapter != zatca || cfg.FiscalRegime != "zatca" {
		t.Fatalf("expected SA/zatca dispatch, adapter=%v cfg=%+v err=%v", adapter, cfg, err)
	}

	adapter, cfg, err = r.ResolveForTenant(ctx, fakeRepo{cfg: TenantFiscalConfig{OrganizationID: 11, CountryCode: "PK", FiscalRegime: "fbr", IsActive: true}}, 11)
	if err != nil || adapter != fbr || cfg.FiscalRegime != "fbr" {
		t.Fatalf("expected PK/fbr dispatch, adapter=%v cfg=%+v err=%v", adapter, cfg, err)
	}
}

func TestRouterResolveForTenantRejectsUnknownAndInactive(t *testing.T) {
	r, _, _, _ := newTestRouter()
	ctx := context.Background()

	_, _, err := r.ResolveForTenant(ctx, fakeRepo{cfg: TenantFiscalConfig{OrganizationID: 12, CountryCode: "EG", FiscalRegime: "eta", IsActive: true}}, 12)
	if !errors.Is(err, ErrUnknownRegime) {
		t.Fatalf("expected ErrUnknownRegime for unknown regime, got %v", err)
	}

	_, _, err = r.ResolveForTenant(ctx, fakeRepo{cfg: TenantFiscalConfig{OrganizationID: 13, CountryCode: "PK", FiscalRegime: "fbr", IsActive: false}}, 13)
	if !errors.Is(err, ErrRegimeInactive) {
		t.Fatalf("expected ErrRegimeInactive, got %v", err)
	}

	_, _, err = r.ResolveForTenant(ctx, fakeRepo{err: ErrNotConfigured}, 14)
	if !errors.Is(err, ErrNotConfigured) {
		t.Fatalf("expected ErrNotConfigured passthrough, got %v", err)
	}
}

func TestRouterDispatchSubmitInvoiceUsesConfiguredRegime(t *testing.T) {
	r, _, fbr, _ := newTestRouter()
	ctx := context.Background()
	repo := fakeRepo{cfg: TenantFiscalConfig{OrganizationID: 22, CountryCode: "PK", FiscalRegime: "fbr", IsActive: true, RegimeConfig: []byte(`{"enabled":true,"sandbox":true,"pos_id":"P1","ntn":"123"}`)}}
	inv := &InvoiceContext{InvoiceID: "inv-1"}
	regime, err := r.DispatchSubmitInvoice(ctx, repo, 22, inv)
	if err != nil {
		t.Fatalf("dispatch submit: %v", err)
	}
	if regime != "fbr" {
		t.Fatalf("expected fbr regime, got %s", regime)
	}
	if fbr.lastSubmit == nil || fbr.lastSubmit.OrganizationID != 22 || fbr.lastSubmit.CountryCode != "PK" {
		t.Fatalf("expected context to be enriched with org/country, got %+v", fbr.lastSubmit)
	}
	if fbr.lastSubmit.RegimeConfig["pos_id"] != "P1" {
		t.Fatalf("expected regime config to be attached, got %+v", fbr.lastSubmit.RegimeConfig)
	}
}

func TestRouterDispatchCheckStatusAndValidate(t *testing.T) {
	r, zatca, _, _ := newTestRouter()
	ctx := context.Background()
	repo := fakeRepo{cfg: TenantFiscalConfig{OrganizationID: 33, CountryCode: "SA", FiscalRegime: "zatca", IsActive: true}}

	regime, err := r.DispatchValidateConfig(ctx, repo, 33)
	if err != nil || regime != "zatca" || zatca.lastValidate != 33 {
		t.Fatalf("validate dispatch failed: regime=%s org=%d err=%v", regime, zatca.lastValidate, err)
	}

	resp, err := r.DispatchCheckStatus(ctx, repo, 33, "sub-1")
	if err != nil || resp.Regime != "zatca" || zatca.lastStatus != "sub-1" {
		t.Fatalf("status dispatch failed: resp=%+v last=%s err=%v", resp, zatca.lastStatus, err)
	}
}

func TestRouterDispatchRejectsMismatchedOrg(t *testing.T) {
	r, _, _, _ := newTestRouter()
	ctx := context.Background()
	repo := fakeRepo{cfg: TenantFiscalConfig{OrganizationID: 44, CountryCode: "PK", FiscalRegime: "fbr", IsActive: true}}
	_, err := r.DispatchSubmitInvoice(ctx, repo, 44, &InvoiceContext{OrganizationID: 99, InvoiceID: "x"})
	if !errors.Is(err, ErrInvalidContext) {
		t.Fatalf("expected ErrInvalidContext, got %v", err)
	}
}

func TestNoopAdapter(t *testing.T) {
	a := NewNoopAdapter()
	ctx := context.Background()
	if err := a.SubmitInvoice(ctx, &InvoiceContext{OrganizationID: 1, InvoiceID: "i"}); err != nil {
		t.Fatalf("noop submit: %v", err)
	}
	if err := a.SubmitCreditNote(ctx, &InvoiceContext{OrganizationID: 1, InvoiceID: "c"}); err != nil {
		t.Fatalf("noop credit note: %v", err)
	}
	resp, err := a.CheckStatus(ctx, "x")
	if err != nil || resp.Status != "disabled" || resp.Regime != RegimeNoop {
		t.Fatalf("unexpected noop status: %+v err=%v", resp, err)
	}
	if err := a.ValidateConfig(ctx, 1); err != nil {
		t.Fatalf("noop validate: %v", err)
	}
}

func TestInvoiceContextValidate(t *testing.T) {
	if err := (*InvoiceContext)(nil).Validate(); !errors.Is(err, ErrInvalidContext) {
		t.Fatalf("nil context should fail: %v", err)
	}
	if err := (&InvoiceContext{InvoiceID: "x"}).Validate(); !errors.Is(err, ErrInvalidContext) {
		t.Fatalf("missing org should fail: %v", err)
	}
	if err := (&InvoiceContext{OrganizationID: 1}).Validate(); !errors.Is(err, ErrInvalidContext) {
		t.Fatalf("missing identity should fail: %v", err)
	}
	if err := (&InvoiceContext{OrganizationID: 1, InvoiceID: "x"}).Validate(); err != nil {
		t.Fatalf("valid context failed: %v", err)
	}
}

func TestRouterEntitlementGatingDispatchesNoopWhenPackDisabled(t *testing.T) {
	r, zatca, fbr, _ := newTestRouter()
	ctx := context.Background()

	// ZATCA configured, but tenant has NOT opted into the zatca integration pack.
	repo := fakeRepo{cfg: TenantFiscalConfig{
		OrganizationID: 71, CountryCode: "SA", FiscalRegime: "zatca", IsActive: true,
		EnabledIntegrations: []string{}, EntitlementsLoaded: true,
		RegimeConfig: []byte(`{"enabled":true}`),
	}}
	adapter, cfg, err := r.ResolveForTenant(ctx, repo, 71)
	if err != nil {
		t.Fatalf("disabled entitlement must not error: %v", err)
	}
	if cfg.FiscalRegime != RegimeNoop || adapter == zatca {
		t.Fatalf("expected clean noop degradation, got regime=%s adapter=%v", cfg.FiscalRegime, adapter)
	}
	regime, err := r.DispatchSubmitInvoice(ctx, repo, 71, &InvoiceContext{InvoiceID: "inv-noop"})
	if err != nil || regime != RegimeNoop {
		t.Fatalf("expected clean noop submit, got regime=%s err=%v", regime, err)
	}
	if zatca.lastSubmit != nil {
		t.Fatalf("disabled zatca adapter must not be invoked")
	}

	// FBR configured on a PK org with only sap enabled => still noop.
	repoFBR := fakeRepo{cfg: TenantFiscalConfig{
		OrganizationID: 72, CountryCode: "PK", FiscalRegime: "fbr", IsActive: true,
		EnabledIntegrations: []string{"sap"}, EntitlementsLoaded: true,
	}}
	regime, err = r.DispatchSubmitInvoice(ctx, repoFBR, 72, &InvoiceContext{InvoiceID: "inv-fbr-noop"})
	if err != nil || regime != RegimeNoop || fbr.lastSubmit != nil {
		t.Fatalf("expected fbr noop degradation, got regime=%s err=%v called=%v", regime, err, fbr.lastSubmit != nil)
	}
}

func TestRouterEntitlementGatingDispatchesLiveWhenPackEnabled(t *testing.T) {
	r, zatca, fbr, _ := newTestRouter()
	ctx := context.Background()

	repo := fakeRepo{cfg: TenantFiscalConfig{
		OrganizationID: 81, CountryCode: "SA", FiscalRegime: "zatca", IsActive: true,
		EnabledIntegrations: []string{"zatca", "fbr"}, EntitlementsLoaded: true,
	}}
	regime, err := r.DispatchSubmitInvoice(ctx, repo, 81, &InvoiceContext{InvoiceID: "inv-live"})
	if err != nil || regime != RegimeZATCA || zatca.lastSubmit == nil {
		t.Fatalf("expected live zatca dispatch, got regime=%s err=%v called=%v", regime, err, zatca.lastSubmit != nil)
	}

	repoPK := fakeRepo{cfg: TenantFiscalConfig{
		OrganizationID: 82, CountryCode: "PK", FiscalRegime: "fbr", IsActive: true,
		EnabledIntegrations: []string{"fbr"}, EntitlementsLoaded: true,
	}}
	regime, err = r.DispatchSubmitInvoice(ctx, repoPK, 82, &InvoiceContext{InvoiceID: "inv-fbr"})
	if err != nil || regime != RegimeFBR || fbr.lastSubmit == nil {
		t.Fatalf("expected live fbr dispatch, got regime=%s err=%v called=%v", regime, err, fbr.lastSubmit != nil)
	}
}
