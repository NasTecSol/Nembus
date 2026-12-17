package usecase

import (
	"context"
	"fmt"
	"strings"

	"github.com/NasTecSol/nembus-core/repository"
	"github.com/jackc/pgx/v5/pgtype"
)

type CostCenterOutput struct {
	ID             int32  `json:"id"`
	OrganizationID int32  `json:"organization_id"`
	Code           string `json:"code"`
	Name           string `json:"name"`
	Dimension      string `json:"dimension"`
	IsActive       bool   `json:"is_active"`
}

type CreateCostCenterInput struct {
	OrganizationID int32  `json:"organization_id"`
	Code           string `json:"code"`
	Name           string `json:"name"`
	Dimension      string `json:"dimension"`
}

type UpdateCostCenterInput struct {
	OrganizationID int32   `json:"organization_id"`
	ID             int32   `json:"id"`
	Name           *string `json:"name"`
	Dimension      *string `json:"dimension"`
	IsActive       *bool   `json:"is_active"`
}

type CostCentersUseCase struct{}

func NewCostCentersUseCase() *CostCentersUseCase {
	return &CostCentersUseCase{}
}

func mapCostCenter(cc repository.CostCenter) CostCenterOutput {
	return CostCenterOutput{
		ID:             cc.ID,
		OrganizationID: cc.OrganizationID,
		Code:           cc.Code,
		Name:           cc.Name,
		Dimension:      cc.Dimension.String,
		IsActive:       cc.IsActive.Bool,
	}
}

func (u *CostCentersUseCase) CreateCostCenter(ctx context.Context, repo *repository.Queries, input CreateCostCenterInput) (*CostCenterOutput, error) {
	if repo == nil || input.OrganizationID <= 0 {
		return nil, fmt.Errorf("repository and valid organization_id are required")
	}
	code := strings.TrimSpace(input.Code)
	name := strings.TrimSpace(input.Name)
	if code == "" || name == "" {
		return nil, fmt.Errorf("code and name are required")
	}
	dim := strings.TrimSpace(input.Dimension)
	cc, err := repo.CreateCostCenter(ctx, repository.CreateCostCenterParams{
		OrganizationID: input.OrganizationID,
		Code:           code,
		Name:           name,
		Dimension:      pgtype.Text{String: dim, Valid: dim != ""},
	})
	if err != nil {
		return nil, err
	}
	out := mapCostCenter(cc)
	return &out, nil
}

func (u *CostCentersUseCase) ListCostCenters(ctx context.Context, repo *repository.Queries, orgID int32, isActive *bool) ([]CostCenterOutput, error) {
	if repo == nil || orgID <= 0 {
		return nil, fmt.Errorf("repository and valid organization_id are required")
	}
	var activeParam pgtype.Bool
	if isActive != nil {
		activeParam = pgtype.Bool{Bool: *isActive, Valid: true}
	}
	items, err := repo.ListCostCentersByOrg(ctx, repository.ListCostCentersByOrgParams{
		OrganizationID: orgID,
		IsActive:       activeParam,
	})
	if err != nil {
		return nil, err
	}
	out := make([]CostCenterOutput, 0, len(items))
	for _, cc := range items {
		out = append(out, mapCostCenter(cc))
	}
	return out, nil
}

func (u *CostCentersUseCase) GetCostCenter(ctx context.Context, repo *repository.Queries, orgID, id int32) (*CostCenterOutput, error) {
	if repo == nil || orgID <= 0 || id <= 0 {
		return nil, fmt.Errorf("repository, organization_id, and id are required")
	}
	cc, err := repo.GetCostCenterByID(ctx, repository.GetCostCenterByIDParams{
		ID:             id,
		OrganizationID: orgID,
	})
	if err != nil {
		return nil, err
	}
	out := mapCostCenter(cc)
	return &out, nil
}

func (u *CostCentersUseCase) UpdateCostCenter(ctx context.Context, repo *repository.Queries, input UpdateCostCenterInput) (*CostCenterOutput, error) {
	if repo == nil || input.OrganizationID <= 0 || input.ID <= 0 {
		return nil, fmt.Errorf("repository, organization_id, and id are required")
	}
	var nameParam pgtype.Text
	if input.Name != nil {
		trimmed := strings.TrimSpace(*input.Name)
		if trimmed == "" {
			return nil, fmt.Errorf("name cannot be empty")
		}
		nameParam = pgtype.Text{String: trimmed, Valid: true}
	}
	var dimParam pgtype.Text
	if input.Dimension != nil {
		dimParam = pgtype.Text{String: strings.TrimSpace(*input.Dimension), Valid: true}
	}
	var activeParam pgtype.Bool
	if input.IsActive != nil {
		activeParam = pgtype.Bool{Bool: *input.IsActive, Valid: true}
	}
	cc, err := repo.UpdateCostCenter(ctx, repository.UpdateCostCenterParams{
		ID:             input.ID,
		OrganizationID: input.OrganizationID,
		Name:           nameParam,
		Dimension:      dimParam,
		IsActive:       activeParam,
	})
	if err != nil {
		return nil, err
	}
	out := mapCostCenter(cc)
	return &out, nil
}
