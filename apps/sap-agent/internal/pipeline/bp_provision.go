package pipeline

import (
	"context"
	"fmt"
	"log"
	"strings"

	"github.com/NasTecSol/nembus-sap-agent/internal/nembus"
	"github.com/NasTecSol/nembus-sap-agent/internal/sap"
	"github.com/google/uuid"
)

// bpProvisioner is implemented by the SAP Service Layer client.
type bpProvisioner interface {
	BusinessPartnerExists(ctx context.Context, cardCode string) (bool, error)
	FindBusinessPartnerByAdditionalID(ctx context.Context, additionalID string) (string, error)
	CreateBusinessPartner(ctx context.Context, req *sap.BusinessPartnerRequest) (string, error)
}

// customerLinker is implemented by the Nembus clients (direct-DB and HTTP).
type customerLinker interface {
	FetchCustomerProfile(ctx context.Context, customerID uuid.UUID) (*nembus.CustomerProfile, error)
	LinkCustomerSAPCard(ctx context.Context, customerID uuid.UUID, cardCode string) error
}

func truncateRunes(s string, n int) string {
	r := []rune(strings.TrimSpace(s))
	if len(r) > n {
		r = r[:n]
	}
	return string(r)
}

// ensureSAPBusinessPartner guarantees that the customer has a real SAP Business
// Partner and returns its CardCode.
//
// handled=false means auto-provisioning is disabled or unsupported by the wired
// clients; the caller must use its legacy resolution. Otherwise:
//  1. a candidate CardCode that exists in SAP is used as is;
//  2. else a BP previously created for this customer (AdditionalID = customer UUID)
//     is re-linked, so a failed link-back never produces duplicates;
//  3. else a new BP is created using the agent-side defaults (group, series,
//     currency, payment terms, credit limit) and the SAP-assigned CardCode is
//     written back to the Nembus customer, which syncs to Cloud and POS.
func (s *UpstreamSync) ensureSAPBusinessPartner(ctx context.Context, candidate string, customerID uuid.UUID) (code string, handled bool, err error) {
	if s.cfg == nil || !s.cfg.SAPBPAutoCreate {
		return "", false, nil
	}
	prov, okP := s.sapClient.(bpProvisioner)
	linker, okL := s.nembusClient.(customerLinker)
	if !okP || !okL {
		return "", false, nil
	}

	// Serialise so two documents for the same new customer never create two BPs.
	s.bpMu.Lock()
	defer s.bpMu.Unlock()
	if cached, ok := s.bpVerified[customerID]; ok {
		return cached, true, nil
	}

	candidate = strings.TrimSpace(candidate)
	if candidate != "" {
		exists, err := prov.BusinessPartnerExists(ctx, candidate)
		if err != nil {
			return "", true, err // transient: do not post with an unverified code
		}
		if exists {
			s.rememberBP(customerID, candidate)
			return candidate, true, nil
		}
	}

	profile, err := linker.FetchCustomerProfile(ctx, customerID)
	if err != nil {
		return "", true, err
	}

	// A BP may already exist from an earlier attempt whose link-back failed.
	existing, err := prov.FindBusinessPartnerByAdditionalID(ctx, customerID.String())
	if err != nil {
		return "", true, err
	}
	if existing != "" {
		s.linkBestEffort(ctx, linker, customerID, existing)
		s.rememberBP(customerID, existing)
		return existing, true, nil
	}

	name := truncateRunes(profile.Name, 100)
	if name == "" {
		name = truncateRunes("Nembus Customer "+profile.Code, 100)
	}
	req := &sap.BusinessPartnerRequest{
		CardName:        name,
		CardType:        "cCustomer",
		GroupCode:       s.cfg.SAPBPGroupCode,
		Series:          s.cfg.SAPBPSeries,
		Currency:        s.cfg.SAPBPCurrency,
		Phone1:          truncateRunes(profile.Phone, 20),
		EmailAddress:    truncateRunes(profile.Email, 100),
		FederalTaxID:    truncateRunes(profile.TaxID, 32),
		AdditionalID:    customerID.String(),
		PayTermsGrpCode: s.cfg.SAPBPPaymentTermsCode,
		CreditLimit:     s.cfg.SAPBPCreditLimit,
		VatGroup:        strings.TrimSpace(s.cfg.SAPBPTaxGroup),
	}
	if s.cfg.SAPBPSeries == 0 {
		// Without a series SAP cannot assign a CardCode; fall back to a deterministic,
		// SAP-safe code derived from the customer UUID (max 15 chars).
		req.CardCode = "C" + strings.ToUpper(strings.ReplaceAll(customerID.String(), "-", ""))[:14]
	}

	created, err := prov.CreateBusinessPartner(ctx, req)
	if err != nil {
		return "", true, fmt.Errorf("auto-create SAP business partner for customer %s: %w", customerID, err)
	}
	log.Printf("[SAP-AGENT] Created SAP business partner %s for Nembus customer %s (%s)", created, customerID, name)
	s.linkBestEffort(ctx, linker, customerID, created)
	s.rememberBP(customerID, created)
	return created, true, nil
}

func (s *UpstreamSync) linkBestEffort(ctx context.Context, l customerLinker, id uuid.UUID, code string) {
	if err := l.LinkCustomerSAPCard(ctx, id, code); err != nil {
		// SAP already has the BP; the AdditionalID lookup recovers on the next attempt.
		log.Printf("[SAP-AGENT] ⚠️ Created SAP BP %s but could not link customer %s in Nembus: %v", code, id, err)
	}
}

func (s *UpstreamSync) rememberBP(id uuid.UUID, code string) {
	if s.bpVerified == nil {
		s.bpVerified = make(map[uuid.UUID]string)
	}
	s.bpVerified[id] = code
}
