package usecase

import (
	"context"
	"encoding/json"
	"fmt"
	"strconv"
	"strings"

	"github.com/NasTecSol/nembus-core/repository"
	"github.com/NasTecSol/nembus-core/utils"
	"github.com/jackc/pgx/v5/pgtype"
)

var validAccountTypes = map[string]struct{}{
	"asset":      {},
	"liability":  {},
	"equity":     {},
	"revenue":    {},
	"expense":    {},
}

func ValidateChartAccountType(accountType string) error {
	t := strings.ToLower(strings.TrimSpace(accountType))
	if _, ok := validAccountTypes[t]; !ok {
		return fmt.Errorf("invalid account_type: must be asset, liability, equity, revenue, or expense")
	}
	return nil
}

type ChartOfAccountsUseCase struct {
	repo *repository.Queries
}

func NewChartOfAccountsUseCase() *ChartOfAccountsUseCase {
	return &ChartOfAccountsUseCase{}
}

func (uc *ChartOfAccountsUseCase) SetRepository(repo *repository.Queries) {
	uc.repo = repo
}

type ChartOfAccountOutput struct {
	ID              int32             `json:"id"`
	OrganizationID  int32             `json:"organization_id"`
	AccountCode     string            `json:"account_code"`
	AccountName     string            `json:"account_name"`
	NameAr          string            `json:"name_ar,omitempty"`
	Labels          map[string]string `json:"labels,omitempty"`
	AccountType     string            `json:"account_type"`
	ParentAccountID *int32            `json:"parent_account_id,omitempty"`
	SystemRoleKey   string            `json:"system_role_key,omitempty"`
	CatalogOrigin   string            `json:"catalog_origin,omitempty"`
	IsCustomized    bool              `json:"is_customized"`
	IsActive        bool              `json:"is_active"`
	CreatedAt       string            `json:"created_at"`
}

func chartOfAccountToOutput(a repository.ChartOfAccount) ChartOfAccountOutput {
	out := ChartOfAccountOutput{
		ID:             a.ID,
		OrganizationID: a.OrganizationID,
		AccountCode:    a.AccountCode,
		AccountName:    a.AccountName,
		AccountType:    a.AccountType,
		IsActive:       a.IsActive.Bool,
		IsCustomized:   a.IsCustomized,
		CreatedAt:      utils.FormatTimestamp(a.CreatedAt),
	}
	if a.NameAr.Valid {
		out.NameAr = a.NameAr.String
	}
	if a.SystemRoleKey.Valid {
		out.SystemRoleKey = a.SystemRoleKey.String
	}
	if a.CatalogOrigin.Valid {
		out.CatalogOrigin = a.CatalogOrigin.String
	}
	if len(a.Labels) > 0 {
		var labels map[string]string
		if err := json.Unmarshal(a.Labels, &labels); err == nil && len(labels) > 0 {
			out.Labels = labels
		}
	}
	if a.ParentAccountID.Valid {
		out.ParentAccountID = &a.ParentAccountID.Int32
	}
	return out
}

type CreateChartOfAccountInput struct {
	OrganizationID  int32  `json:"organization_id"`
	AccountCode     string `json:"account_code"`
	AccountName     string `json:"account_name"`
	AccountType     string `json:"account_type"`
	ParentAccountID *int32 `json:"parent_account_id"`
	IsActive        bool   `json:"is_active"`
}

type UpdateChartOfAccountInput struct {
	AccountName     *string `json:"account_name"`
	AccountType     *string `json:"account_type"`
	ParentAccountID *int32  `json:"parent_account_id"`
	IsActive        *bool   `json:"is_active"`
}

func (uc *ChartOfAccountsUseCase) CreateChartOfAccount(ctx context.Context, input CreateChartOfAccountInput) *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}
	code := strings.TrimSpace(input.AccountCode)
	name := strings.TrimSpace(input.AccountName)
	if code == "" || name == "" {
		return utils.NewResponse(utils.CodeBadReq, "account_code and account_name are required", nil)
	}
	accountType := strings.ToLower(strings.TrimSpace(input.AccountType))
	if err := ValidateChartAccountType(accountType); err != nil {
		return utils.NewResponse(utils.CodeBadReq, err.Error(), nil)
	}

	if _, err := uc.repo.GetChartOfAccountByCode(ctx, repository.GetChartOfAccountByCodeParams{
		OrganizationID: input.OrganizationID,
		AccountCode:    code,
	}); err == nil {
		return utils.NewResponse(utils.CodeBadReq, fmt.Sprintf("account_code '%s' already exists", code), nil)
	}

	row, err := uc.repo.CreateChartOfAccount(ctx, repository.CreateChartOfAccountParams{
		OrganizationID:  input.OrganizationID,
		AccountCode:     code,
		AccountName:     name,
		AccountType:     accountType,
		ParentAccountID: utils.Int32ToPgInt4(input.ParentAccountID),
		IsActive:        pgtype.Bool{Bool: input.IsActive, Valid: true},
	})
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}
	return utils.NewResponse(utils.CodeCreated, "chart of account created", chartOfAccountToOutput(row))
}

func (uc *ChartOfAccountsUseCase) ListChartOfAccounts(ctx context.Context, orgID int32, isActive *bool) *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}
	params := repository.ListChartOfAccountsByOrganizationParams{OrganizationID: orgID}
	if isActive != nil {
		params.IsActive = pgtype.Bool{Bool: *isActive, Valid: true}
	}
	rows, err := uc.repo.ListChartOfAccountsByOrganization(ctx, params)
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}
	out := make([]ChartOfAccountOutput, 0, len(rows))
	for _, row := range rows {
		out = append(out, chartOfAccountToOutput(row))
	}
	return utils.NewResponse(utils.CodeOK, "chart of accounts listed", out)
}

func (uc *ChartOfAccountsUseCase) GetChartOfAccount(ctx context.Context, orgID int32, idStr string) *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}
	id, err := strconv.ParseInt(idStr, 10, 32)
	if err != nil {
		return utils.NewResponse(utils.CodeBadReq, "invalid id", nil)
	}
	row, err := uc.repo.GetChartOfAccount(ctx, int32(id))
	if err != nil || row.OrganizationID != orgID {
		return utils.NewResponse(utils.CodeNotFound, "chart of account not found", nil)
	}
	return utils.NewResponse(utils.CodeOK, "chart of account fetched", chartOfAccountToOutput(row))
}

func (uc *ChartOfAccountsUseCase) UpdateChartOfAccount(ctx context.Context, orgID int32, idStr string, input UpdateChartOfAccountInput) *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}
	id, err := strconv.ParseInt(idStr, 10, 32)
	if err != nil {
		return utils.NewResponse(utils.CodeBadReq, "invalid id", nil)
	}
	existing, err := uc.repo.GetChartOfAccount(ctx, int32(id))
	if err != nil || existing.OrganizationID != orgID {
		return utils.NewResponse(utils.CodeNotFound, "chart of account not found", nil)
	}

	params := repository.UpdateChartOfAccountParams{
		ID:             int32(id),
		OrganizationID: orgID,
	}
	if input.AccountName != nil {
		name := strings.TrimSpace(*input.AccountName)
		if name == "" {
			return utils.NewResponse(utils.CodeBadReq, "account_name cannot be empty", nil)
		}
		params.AccountName = pgtype.Text{String: name, Valid: true}
	}
	if input.AccountType != nil {
		t := strings.ToLower(strings.TrimSpace(*input.AccountType))
		if err := ValidateChartAccountType(t); err != nil {
			return utils.NewResponse(utils.CodeBadReq, err.Error(), nil)
		}
		params.AccountType = pgtype.Text{String: t, Valid: true}
	}
	if input.ParentAccountID != nil {
		params.ParentAccountID = utils.Int32ToPgInt4(input.ParentAccountID)
	}
	if input.IsActive != nil {
		if !*input.IsActive {
			count, err := uc.repo.CountJournalLinesForAccount(ctx, repository.CountJournalLinesForAccountParams{
				AccountID:      int32(id),
				OrganizationID: orgID,
			})
			if err != nil {
				return utils.NewResponse(utils.CodeError, err.Error(), nil)
			}
			if count > 0 {
				return utils.NewResponse(utils.CodeBadReq, "cannot deactivate account referenced by journal lines", nil)
			}
		}
		params.IsActive = pgtype.Bool{Bool: *input.IsActive, Valid: true}
	}

	row, err := uc.repo.UpdateChartOfAccount(ctx, params)
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}
	return utils.NewResponse(utils.CodeOK, "chart of account updated", chartOfAccountToOutput(row))
}