package usecase

import (
	"context"

	"github.com/NasTecSol/nembus-core/repository"
	"github.com/NasTecSol/nembus-core/utils"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"
)

type CashierSessionUseCase struct {
	repo *repository.Queries
}

func NewCashierSessionUseCase() *CashierSessionUseCase {
	return &CashierSessionUseCase{}
}

func (uc *CashierSessionUseCase) SetRepository(repo *repository.Queries) {
	uc.repo = repo
}

func (uc *CashierSessionUseCase) repoOrErr() *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}
	return nil
}

func (uc *CashierSessionUseCase) OpenCashierSession(ctx context.Context, arg repository.OpenCashierSessionParams) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	if IsWeakOrEmptyDocNumber(arg.SessionNumber) {
		termCode := LookupTerminalCode(ctx, uc.repo, arg.PosTerminalID, "")
		arg.SessionNumber = GenerateTerminalDocNumber("SES", termCode)
	}
	session, err := uc.repo.OpenCashierSession(ctx, arg)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to open cashier session", err.Error())
	}
	return utils.NewResponse(utils.CodeCreated, "cashier session opened successfully", session)
}

func (uc *CashierSessionUseCase) GetActiveCashierSession(ctx context.Context, cashierID int32) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	session, err := uc.repo.GetActiveCashierSession(ctx, cashierID)
	if err != nil {
		return utils.NewResponse(utils.CodeNotFound, "active cashier session not found", nil)
	}
	return utils.NewResponse(utils.CodeOK, "active cashier session fetched successfully", session)
}

func (uc *CashierSessionUseCase) RestoreOpenCashierSession(ctx context.Context, payload []byte) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	if err := uc.repo.RestoreOpenCashierSession(ctx, payload); err != nil {
		return utils.NewResponse(utils.CodeError, "failed to restore open cashier session", err.Error())
	}
	return utils.NewResponse(utils.CodeOK, "open cashier session restored", nil)
}

func (uc *CashierSessionUseCase) GetSessionByID(ctx context.Context, id uuid.UUID) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	session, err := uc.repo.GetSessionByID(ctx, id)
	if err != nil {
		return utils.NewResponse(utils.CodeNotFound, "cashier session not found", nil)
	}
	return utils.NewResponse(utils.CodeOK, "session fetched successfully", session)
}

func (uc *CashierSessionUseCase) CloseCashierSession(ctx context.Context, arg repository.CloseCashierSessionParams) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	// Ensure session exists and is open before closing
	session, err := uc.repo.GetSessionByID(ctx, arg.ID)
	if err != nil {
		return utils.NewResponse(utils.CodeNotFound, "cashier session not found", nil)
	}
	if session.Status.Valid && session.Status.String != "open" {
		return utils.NewResponse(utils.CodeBadReq, "session is not open", nil)
	}
	// Reconcile: use physical closing_balance and compute variance = closing_balance - expected_balance
	row, err := uc.repo.CloseCashierSessionReconcile(ctx, repository.CloseCashierSessionReconcileParams{
		ID:             arg.ID,
		ClosingBalance: arg.ClosingBalance,
		Column3:        arg.Column5,
		Column4:        arg.Column6,
		Column5:        arg.Column7,
	})
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to close cashier session", err.Error())
	}
	return utils.NewResponse(utils.CodeOK, "cashier session closed successfully", row)
}

func (uc *CashierSessionUseCase) GetSessionSummary(ctx context.Context, id uuid.UUID) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	summary, err := uc.repo.GetSessionSummary(ctx, id)
	if err != nil {
		return utils.NewResponse(utils.CodeNotFound, "session summary not found", nil)
	}
	return utils.NewResponse(utils.CodeOK, "session summary fetched successfully", summary)
}

func (uc *CashierSessionUseCase) GetCashierSessions(ctx context.Context, arg repository.GetCashierSessionsParams) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	sessions, err := uc.repo.GetCashierSessions(ctx, arg)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to get cashier sessions", err.Error())
	}
	return utils.NewResponse(utils.CodeOK, "cashier sessions fetched successfully", sessions)
}

// GetCashierSessionsByStore returns every cashier session for a store, newest first.
// Empty stores return 200 with an empty list (never 404).
func (uc *CashierSessionUseCase) GetCashierSessionsByStore(ctx context.Context, storeID int32) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	if storeID <= 0 {
		return utils.NewResponse(utils.CodeBadReq, "invalid store_id", nil)
	}
	sessions, err := uc.repo.GetCashierSessionsByStore(ctx, storeID)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to get cashier sessions for store", err.Error())
	}
	if sessions == nil {
		sessions = []repository.GetCashierSessionsByStoreRow{}
	}
	return utils.NewResponse(utils.CodeOK, "cashier sessions fetched successfully", sessions)
}

func (uc *CashierSessionUseCase) SetSessionOpenedSupervisor(ctx context.Context, sessionID uuid.UUID, supervisorUserID int32) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	err := uc.repo.SetCashierSessionOpenedSupervisor(ctx, repository.SetCashierSessionOpenedSupervisorParams{
		ID:                   sessionID,
		OpenedBySupervisorID: pgtype.Int4{Int32: supervisorUserID, Valid: supervisorUserID > 0},
	})
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to record opening supervisor", err.Error())
	}
	return utils.NewResponse(utils.CodeOK, "opening supervisor recorded", nil)
}

func (uc *CashierSessionUseCase) SetSessionClosedSupervisor(ctx context.Context, sessionID uuid.UUID, supervisorUserID int32) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	err := uc.repo.SetCashierSessionClosedSupervisor(ctx, repository.SetCashierSessionClosedSupervisorParams{
		ID:                   sessionID,
		ClosedBySupervisorID: pgtype.Int4{Int32: supervisorUserID, Valid: supervisorUserID > 0},
	})
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to record closing supervisor", err.Error())
	}
	return utils.NewResponse(utils.CodeOK, "closing supervisor recorded", nil)
}
