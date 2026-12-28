package fiscal

import "context"

type noopAdapter struct{}

var _ RegimeAdapter = (*noopAdapter)(nil)

func NewNoopAdapter() *noopAdapter { return &noopAdapter{} }

func (a *noopAdapter) SubmitInvoice(_ context.Context, invoice *InvoiceContext) error {
	if err := invoice.Validate(); err != nil {
		return err
	}
	return nil
}

func (a *noopAdapter) SubmitCreditNote(_ context.Context, note *InvoiceContext) error {
	if err := note.Validate(); err != nil {
		return err
	}
	return nil
}

func (a *noopAdapter) CheckStatus(_ context.Context, submissionID string) (StatusResponse, error) {
	_ = submissionID
	return StatusResponse{Regime: RegimeNoop, Status: "disabled", Message: "no fiscal e-invoicing regime configured"}, nil
}

func (a *noopAdapter) ValidateConfig(_ context.Context, _ int32) error {
	return nil
}
