package fiscal

import (
	"context"
	"fmt"
	"strings"

	"github.com/NasTecSol/nembus-core/repository"
	"github.com/NasTecSol/nembus-core/usecase"
	"github.com/jackc/pgx/v5/pgtype"
)

// ZatcaSubmitter is the narrow delegate used by the ZATCA regime adapter.
// It allows wiring to existing packages/core/zatca service/usecase flows
// without coupling the fiscal router to concrete ZATCA internals.
type ZatcaSubmitter interface {
	SubmitFiscalInvoice(ctx context.Context, invoice *InvoiceContext) (StatusResponse, error)
	SubmitFiscalCreditNote(ctx context.Context, note *InvoiceContext) (StatusResponse, error)
	CheckFiscalStatus(ctx context.Context, submissionID string) (StatusResponse, error)
}

type zatcaAdapter struct {
	repo      *repository.Queries
	uc        *usecase.ZatcaUseCase
	submitter ZatcaSubmitter
}

var _ RegimeAdapter = (*zatcaAdapter)(nil)

func NewZATCAAdapter(repo *repository.Queries, uc *usecase.ZatcaUseCase, submitter ZatcaSubmitter) *zatcaAdapter {
	return &zatcaAdapter{repo: repo, uc: uc, submitter: submitter}
}

// SubmitInvoice delegates to the wired ZATCA submitter. When no submitter is
// wired, it validates config and returns an explicit not-configured error
// (no silent success, no country conditionals).
func (a *zatcaAdapter) SubmitInvoice(ctx context.Context, invoice *InvoiceContext) error {
	if err := invoice.Validate(); err != nil {
		return err
	}
	if a.submitter == nil {
		if err := a.ValidateConfig(ctx, invoice.OrganizationID); err != nil {
			return err
		}
		return fmt.Errorf("fiscal/zatca: submit delegate is not wired: %w", ErrNotConfigured)
	}
	resp, err := a.submitter.SubmitFiscalInvoice(ctx, invoice)
	if err != nil {
		return err
	}
	if isFailureStatus(resp.Status) {
		return fmt.Errorf("fiscal/zatca: submission failed: %s", strings.TrimSpace(resp.Message))
	}
	return nil
}

func (a *zatcaAdapter) SubmitCreditNote(ctx context.Context, note *InvoiceContext) error {
	if err := note.Validate(); err != nil {
		return err
	}
	if a.submitter == nil {
		if err := a.ValidateConfig(ctx, note.OrganizationID); err != nil {
			return err
		}
		return fmt.Errorf("fiscal/zatca: credit note delegate is not wired: %w", ErrNotConfigured)
	}
	resp, err := a.submitter.SubmitFiscalCreditNote(ctx, note)
	if err != nil {
		return err
	}
	if isFailureStatus(resp.Status) {
		return fmt.Errorf("fiscal/zatca: credit note submission failed: %s", strings.TrimSpace(resp.Message))
	}
	return nil
}

func (a *zatcaAdapter) CheckStatus(ctx context.Context, submissionID string) (StatusResponse, error) {
	submissionID = strings.TrimSpace(submissionID)
	if submissionID == "" {
		return StatusResponse{}, fmt.Errorf("%w: submission id is required", ErrInvalidContext)
	}
	if a.submitter == nil {
		return StatusResponse{Regime: RegimeZATCA, Status: "unknown", ReferenceID: submissionID, Message: "zatca status delegate is not wired"}, nil
	}
	resp, err := a.submitter.CheckFiscalStatus(ctx, submissionID)
	if err != nil {
		return StatusResponse{}, err
	}
	if resp.Regime == "" {
		resp.Regime = RegimeZATCA
	}
	if resp.ReferenceID == "" {
		resp.ReferenceID = submissionID
	}
	return resp, nil
}

// ValidateConfig confirms ZATCA is configured for the organization.
// It delegates to existing ZATCA usecase config/org enablement semantics and,
// when a repo is available, verifies an active ZATCA device exists.
func (a *zatcaAdapter) ValidateConfig(ctx context.Context, orgID int32) error {
	if orgID <= 0 {
		return fmt.Errorf("%w: organization_id is required", ErrInvalidContext)
	}
	if a.uc != nil && a.uc.GetConfig() == nil {
		return fmt.Errorf("fiscal/zatca: missing ZATCA config: %w", ErrNotConfigured)
	}
	if a.repo == nil {
		// No tenant repo bound: config shape is valid; runtime enablement is
		// enforced by existing ZATCA usecase/service flows.
		return nil
	}
	org, err := a.repo.GetOrganization(ctx, orgID)
	if err != nil {
		return fmt.Errorf("fiscal/zatca: load organization: %w", err)
	}
	enabled, err := usecase.OrganizationZatcaEnabled(&org)
	if err != nil {
		return fmt.Errorf("fiscal/zatca: organization zatca config: %w", err)
	}
	if !enabled {
		return fmt.Errorf("fiscal/zatca: zatca is not enabled for organization: %w", ErrNotConfigured)
	}
	_, err = a.ucWithRepo().SelectZatcaDevice(ctx, orgID, pgtype.Int4{}, nil)
	if err != nil {
		return fmt.Errorf("fiscal/zatca: no active zatca device: %w", err)
	}
	return nil
}

func (a *zatcaAdapter) ucWithRepo() *usecase.ZatcaUseCase {
	if a.uc == nil {
		return usecase.NewZatcaUseCase(nil)
	}
	return a.uc.WithRepository(a.repo)
}

func isFailureStatus(status string) bool {
	switch strings.ToLower(strings.TrimSpace(status)) {
	case "rejected", "failed", "error", "invalid":
		return true
	default:
		return false
	}
}
