package usecase

import (
	"context"
	"fmt"
	"strconv"
	"strings"

	"github.com/NasTecSol/nembus-core/repository"
	"github.com/NasTecSol/nembus-core/utils"
	"github.com/jackc/pgx/v5/pgtype"
)

type GlAccountMappingsUseCase struct {
	repo *repository.Queries
}

func NewGlAccountMappingsUseCase() *GlAccountMappingsUseCase {
	return &GlAccountMappingsUseCase{}
}

func (uc *GlAccountMappingsUseCase) SetRepository(repo *repository.Queries) {
	uc.repo = repo
}

type GlAccountMappingOutput struct {
	ID             int32  `json:"id"`
	OrganizationID int32  `json:"organization_id"`
	MappingType    string `json:"mapping_type"`
	StoreID        *int32 `json:"store_id,omitempty"`
	GlAccountID    int32  `json:"gl_account_id"`
}

func glMappingToOutput(m repository.GlAccountMapping) GlAccountMappingOutput {
	out := GlAccountMappingOutput{
		ID:             m.ID,
		OrganizationID: m.OrganizationID,
		MappingType:    m.MappingType,
		GlAccountID:    m.GlAccountID,
	}
	if m.StoreID.Valid {
		out.StoreID = &m.StoreID.Int32
	}
	return out
}

type CreateGlAccountMappingInput struct {
	OrganizationID int32  `json:"organization_id"`
	MappingType    string `json:"mapping_type"`
	StoreID        *int32 `json:"store_id"`
	GlAccountID    int32  `json:"gl_account_id"`
}

type UpdateGlAccountMappingInput struct {
	MappingType *string `json:"mapping_type"`
	StoreID     *int32  `json:"store_id"`
	GlAccountID *int32  `json:"gl_account_id"`
}

func (uc *GlAccountMappingsUseCase) ensureGLAccount(ctx context.Context, orgID, glAccountID int32) *repository.Response {
	acct, err := uc.repo.GetChartOfAccount(ctx, glAccountID)
	if err != nil || acct.OrganizationID != orgID {
		return utils.NewResponse(utils.CodeBadReq, "gl_account_id not found for organization", nil)
	}
	return nil
}

func (uc *GlAccountMappingsUseCase) CreateGlAccountMapping(ctx context.Context, input CreateGlAccountMappingInput) *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}
	mappingType := strings.TrimSpace(input.MappingType)
	if mappingType == "" {
		return utils.NewResponse(utils.CodeBadReq, "mapping_type is required", nil)
	}
	if input.GlAccountID <= 0 {
		return utils.NewResponse(utils.CodeBadReq, "gl_account_id is required", nil)
	}
	if bad := uc.ensureGLAccount(ctx, input.OrganizationID, input.GlAccountID); bad != nil {
		return bad
	}

	row, err := uc.repo.CreateGlAccountMapping(ctx, repository.CreateGlAccountMappingParams{
		OrganizationID: input.OrganizationID,
		MappingType:    mappingType,
		StoreID:        utils.Int32ToPgInt4(input.StoreID),
		GlAccountID:    input.GlAccountID,
	})
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}
	return utils.NewResponse(utils.CodeCreated, "gl account mapping created", glMappingToOutput(row))
}

func (uc *GlAccountMappingsUseCase) ListGlAccountMappings(ctx context.Context, orgID int32) *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}
	rows, err := uc.repo.ListGlAccountMappingsByOrganization(ctx, orgID)
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}
	out := make([]GlAccountMappingOutput, 0, len(rows))
	for _, row := range rows {
		out = append(out, glMappingToOutput(row))
	}
	return utils.NewResponse(utils.CodeOK, "gl account mappings listed", out)
}

func (uc *GlAccountMappingsUseCase) UpdateGlAccountMapping(ctx context.Context, orgID int32, idStr string, input UpdateGlAccountMappingInput) *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}
	id, err := strconv.ParseInt(idStr, 10, 32)
	if err != nil {
		return utils.NewResponse(utils.CodeBadReq, "invalid id", nil)
	}
	existing, err := uc.repo.GetGlAccountMapping(ctx, int32(id))
	if err != nil || existing.OrganizationID != orgID {
		return utils.NewResponse(utils.CodeNotFound, "gl account mapping not found", nil)
	}

	params := repository.UpdateGlAccountMappingParams{
		ID:             int32(id),
		OrganizationID: orgID,
	}
	if input.MappingType != nil {
		mt := strings.TrimSpace(*input.MappingType)
		if mt == "" {
			return utils.NewResponse(utils.CodeBadReq, "mapping_type cannot be empty", nil)
		}
		params.MappingType = pgtype.Text{String: mt, Valid: true}
	}
	if input.StoreID != nil {
		params.StoreID = utils.Int32ToPgInt4(input.StoreID)
	}
	if input.GlAccountID != nil {
		if *input.GlAccountID <= 0 {
			return utils.NewResponse(utils.CodeBadReq, "invalid gl_account_id", nil)
		}
		if bad := uc.ensureGLAccount(ctx, orgID, *input.GlAccountID); bad != nil {
			return bad
		}
		params.GlAccountID = pgtype.Int4{Int32: *input.GlAccountID, Valid: true}
	}

	row, err := uc.repo.UpdateGlAccountMapping(ctx, params)
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}
	return utils.NewResponse(utils.CodeOK, "gl account mapping updated", glMappingToOutput(row))
}

func (uc *GlAccountMappingsUseCase) DeleteGlAccountMapping(ctx context.Context, orgID int32, idStr string) *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}
	id, err := strconv.ParseInt(idStr, 10, 32)
	if err != nil {
		return utils.NewResponse(utils.CodeBadReq, "invalid id", nil)
	}
	existing, err := uc.repo.GetGlAccountMapping(ctx, int32(id))
	if err != nil || existing.OrganizationID != orgID {
		return utils.NewResponse(utils.CodeNotFound, "gl account mapping not found", nil)
	}
	if err := uc.repo.DeleteGlAccountMapping(ctx, repository.DeleteGlAccountMappingParams{
		ID: int32(id), OrganizationID: orgID,
	}); err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}
	return utils.NewResponse(utils.CodeOK, fmt.Sprintf("mapping %d deleted", id), nil)
}