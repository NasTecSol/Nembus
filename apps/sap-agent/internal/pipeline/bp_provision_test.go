package pipeline

import (
	"context"
	"errors"
	"testing"

	"github.com/NasTecSol/nembus-sap-agent/config"
	"github.com/NasTecSol/nembus-sap-agent/internal/nembus"
	"github.com/NasTecSol/nembus-sap-agent/internal/sap"
	"github.com/google/uuid"
)

type fakeBPSAP struct {
	SAPClient
	existing    map[string]bool
	byAdditial  map[string]string
	created     []*sap.BusinessPartnerRequest
	createCode  string
	createErr   error
	existsCalls int
}

func (f *fakeBPSAP) BusinessPartnerExists(_ context.Context, code string) (bool, error) {
	f.existsCalls++
	return f.existing[code], nil
}
func (f *fakeBPSAP) FindBusinessPartnerByAdditionalID(_ context.Context, id string) (string, error) {
	return f.byAdditial[id], nil
}
func (f *fakeBPSAP) CreateBusinessPartner(_ context.Context, req *sap.BusinessPartnerRequest) (string, error) {
	if f.createErr != nil {
		return "", f.createErr
	}
	f.created = append(f.created, req)
	return f.createCode, nil
}

type fakeBPNembus struct {
	NembusClient
	profile  *nembus.CustomerProfile
	linked   map[uuid.UUID]string
	linkErr  error
	fetchErr error
}

func (f *fakeBPNembus) FetchCustomerProfile(_ context.Context, id uuid.UUID) (*nembus.CustomerProfile, error) {
	if f.fetchErr != nil {
		return nil, f.fetchErr
	}
	p := *f.profile
	p.ID = id
	return &p, nil
}
func (f *fakeBPNembus) LinkCustomerSAPCard(_ context.Context, id uuid.UUID, code string) error {
	if f.linkErr != nil {
		return f.linkErr
	}
	if f.linked == nil {
		f.linked = map[uuid.UUID]string{}
	}
	f.linked[id] = code
	return nil
}

func newBPSync(auto bool, s *fakeBPSAP, n *fakeBPNembus) *UpstreamSync {
	cfg := &config.Config{
		SAPBPAutoCreate: auto, SAPBPGroupCode: 100, SAPBPSeries: 77,
		SAPBPCurrency: "SAR", SAPBPPaymentTermsCode: 2, SAPBPCreditLimit: 500,
		SAPBPTaxGroup: "O1",
		NembusDefaultCustomer: "C-WALKIN",
	}
	return NewUpstreamSync(cfg, s, n)
}

func TestBP_UnknownPOSCustomerIsCreatedAndLinked(t *testing.T) {
	id := uuid.New()
	s := &fakeBPSAP{existing: map[string]bool{}, createCode: "C00042"}
	n := &fakeBPNembus{profile: &nembus.CustomerProfile{Code: "CUST-223032", Name: "Ahmed", Phone: "0500000000", TaxID: "300123"}}
	u := newBPSync(true, s, n)

	code, err := u.resolveDocumentCardCode(context.Background(), "CUST-223032", &id)
	if err != nil || code != "C00042" {
		t.Fatalf("code=%q err=%v, want C00042", code, err)
	}
	if len(s.created) != 1 {
		t.Fatalf("want 1 BP created, got %d", len(s.created))
	}
	r := s.created[0]
	if r.GroupCode != 100 || r.Series != 77 || r.Currency != "SAR" || r.PayTermsGrpCode != 2 ||
		r.CreditLimit != 500 || r.VatGroup != "O1" || r.AdditionalID != id.String() || r.CardCode != "" || r.CardType != "cCustomer" {
		t.Fatalf("unexpected BP request: %+v", r)
	}
	if n.linked[id] != "C00042" {
		t.Fatalf("SAP CardCode was not written back to Nembus customer: %+v", n.linked)
	}

	// Second document for the same customer must not hit SAP again or create another BP.
	calls := s.existsCalls
	if code, err := u.resolveDocumentCardCode(context.Background(), "CUST-223032", &id); err != nil || code != "C00042" {
		t.Fatalf("second resolve: code=%q err=%v", code, err)
	}
	if len(s.created) != 1 || s.existsCalls != calls {
		t.Fatalf("expected cached result; created=%d existsCalls %d->%d", len(s.created), calls, s.existsCalls)
	}
}

func TestBP_ExistingSAPCodeIsUsedAsIs(t *testing.T) {
	id := uuid.New()
	s := &fakeBPSAP{existing: map[string]bool{"C00001": true}}
	n := &fakeBPNembus{profile: &nembus.CustomerProfile{Name: "X"}}
	u := newBPSync(true, s, n)
	code, err := u.resolveDocumentCardCode(context.Background(), "C00001", &id)
	if err != nil || code != "C00001" || len(s.created) != 0 {
		t.Fatalf("code=%q err=%v created=%d", code, err, len(s.created))
	}
}

func TestBP_RecoversBPFromFailedLinkBackWithoutDuplicate(t *testing.T) {
	id := uuid.New()
	s := &fakeBPSAP{existing: map[string]bool{}, byAdditial: map[string]string{id.String(): "C00099"}}
	n := &fakeBPNembus{profile: &nembus.CustomerProfile{Name: "Y"}}
	u := newBPSync(true, s, n)
	code, err := u.resolveDocumentCardCode(context.Background(), "CUST-1", &id)
	if err != nil || code != "C00099" || len(s.created) != 0 || n.linked[id] != "C00099" {
		t.Fatalf("code=%q err=%v created=%d linked=%v", code, err, len(s.created), n.linked)
	}
}

func TestBP_LinkFailureStillReturnsCreatedCode(t *testing.T) {
	id := uuid.New()
	s := &fakeBPSAP{existing: map[string]bool{}, createCode: "C00050"}
	n := &fakeBPNembus{profile: &nembus.CustomerProfile{Name: "Z"}, linkErr: errors.New("cloud down")}
	u := newBPSync(true, s, n)
	code, err := u.resolveDocumentCardCode(context.Background(), "", &id)
	if err != nil || code != "C00050" {
		t.Fatalf("code=%q err=%v", code, err)
	}
}

func TestBP_CreateFailureSurfacesError(t *testing.T) {
	id := uuid.New()
	s := &fakeBPSAP{existing: map[string]bool{}, createErr: &sap.APIError{StatusCode: 400, Message: "bad group"}}
	n := &fakeBPNembus{profile: &nembus.CustomerProfile{Name: "Z"}}
	u := newBPSync(true, s, n)
	_, err := u.resolveDocumentCardCode(context.Background(), "CUST-9", &id)
	if err == nil || !sap.IsPermanentBusinessError(err) {
		t.Fatalf("want permanent business error, got %v", err)
	}
}

func TestBP_DisabledKeepsLegacyBehaviour(t *testing.T) {
	id := uuid.New()
	s := &fakeBPSAP{existing: map[string]bool{}}
	n := &fakeBPNembus{profile: &nembus.CustomerProfile{Name: "Z"}}
	u := newBPSync(false, s, n)
	code, err := u.resolveDocumentCardCode(context.Background(), "CUST-9", &id)
	if err != nil || code != "CUST-9" || s.existsCalls != 0 || len(s.created) != 0 {
		t.Fatalf("code=%q err=%v exists=%d created=%d", code, err, s.existsCalls, len(s.created))
	}
}

func TestBP_NoSeriesGeneratesSAPSafeCardCode(t *testing.T) {
	id := uuid.New()
	s := &fakeBPSAP{existing: map[string]bool{}, createCode: "x"}
	n := &fakeBPNembus{profile: &nembus.CustomerProfile{Name: "Z"}}
	u := newBPSync(true, s, n)
	u.cfg.SAPBPSeries = 0
	if _, err := u.resolveDocumentCardCode(context.Background(), "", &id); err != nil {
		t.Fatal(err)
	}
	cc := s.created[0].CardCode
	if len(cc) != 15 || cc[0] != 'C' {
		t.Fatalf("generated CardCode %q must be 15 chars starting with C", cc)
	}
}
