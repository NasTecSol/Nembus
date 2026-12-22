package usecase

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"

	"github.com/NasTecSol/nembus-core/repository"
	"github.com/NasTecSol/nembus-core/utils"
	"github.com/jackc/pgx/v5/pgxpool"
)

type ProductVariantAxisInput struct {
	Name   string   `json:"name"`
	Values []string `json:"values"`
}

type ProductVariantAxesUseCase struct {
	repo *repository.Queries
}

func NewProductVariantAxesUseCase() *ProductVariantAxesUseCase {
	return &ProductVariantAxesUseCase{}
}

func (uc *ProductVariantAxesUseCase) SetRepository(repo *repository.Queries) {
	uc.repo = repo
}

func (uc *ProductVariantAxesUseCase) List(ctx context.Context, productID int32) *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}
	rows, err := uc.repo.ListProductVariantAxes(ctx, productID)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to list product variant axes", err.Error())
	}
	if rows == nil {
		rows = []repository.ProductVariantAx{}
	}
	return utils.NewResponse(utils.CodeOK, "product variant axes fetched successfully", rows)
}

func (uc *ProductVariantAxesUseCase) Replace(ctx context.Context, productID int32, axes []ProductVariantAxisInput) *repository.Response {
	return replaceVariantAxes(ctx, uc.repo, productID, axes)
}

// ReplaceAtomic runs Replace inside a transaction owned by the use case, so the
// HTTP handler never touches the database directly.
func (uc *ProductVariantAxesUseCase) ReplaceAtomic(ctx context.Context, pool *pgxpool.Pool, productID int32, axes []ProductVariantAxisInput) *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}
	if pool == nil {
		return utils.NewResponse(utils.CodeError, "tenant database not available", nil)
	}
	tx, err := pool.Begin(ctx)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "could not begin axes transaction", err.Error())
	}
	defer tx.Rollback(ctx)
	resp := replaceVariantAxes(ctx, uc.repo.WithTx(tx), productID, axes)
	if resp.StatusCode >= 400 {
		return resp
	}
	if err := tx.Commit(ctx); err != nil {
		return utils.NewResponse(utils.CodeError, "failed to commit axes replacement", err.Error())
	}
	return resp
}

func replaceVariantAxes(ctx context.Context, repo *repository.Queries, productID int32, axes []ProductVariantAxisInput) *repository.Response {
	if repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}
	if productID <= 0 {
		return utils.NewResponse(utils.CodeBadReq, "product_id must be positive", nil)
	}
	if len(axes) > 6 {
		return utils.NewResponse(utils.CodeBadReq, "at most 6 variant axes are allowed", nil)
	}
	if _, err := repo.GetProduct(ctx, productID); err != nil {
		return utils.NewResponse(utils.CodeNotFound, "product not found", nil)
	}

	seenNames := make(map[string]struct{}, len(axes))
	combinations := 1
	for i := range axes {
		axes[i].Name = strings.TrimSpace(axes[i].Name)
		if axes[i].Name == "" || len(axes[i].Name) > 100 {
			return utils.NewResponse(utils.CodeBadReq, "axis names must contain 1 to 100 characters", nil)
		}
		key := strings.ToLower(axes[i].Name)
		if _, ok := seenNames[key]; ok {
			return utils.NewResponse(utils.CodeBadReq, "axis names must be unique", nil)
		}
		seenNames[key] = struct{}{}
		if axes[i].Values == nil {
			return utils.NewResponse(utils.CodeBadReq, fmt.Sprintf("axis %q values must be an array", axes[i].Name), nil)
		}
		valueSet := make(map[string]struct{}, len(axes[i].Values))
		for j := range axes[i].Values {
			axes[i].Values[j] = strings.TrimSpace(axes[i].Values[j])
			if axes[i].Values[j] == "" {
				return utils.NewResponse(utils.CodeBadReq, fmt.Sprintf("axis %q contains an empty value", axes[i].Name), nil)
			}
			if _, ok := valueSet[axes[i].Values[j]]; ok {
				return utils.NewResponse(utils.CodeBadReq, fmt.Sprintf("axis %q contains duplicate value %q", axes[i].Name, axes[i].Values[j]), nil)
			}
			valueSet[axes[i].Values[j]] = struct{}{}
		}
		if len(axes[i].Values) == 0 {
			combinations = 0
		} else if combinations > 0 {
			if len(axes[i].Values) > 400 || combinations > 400/len(axes[i].Values) {
				return utils.NewResponse(utils.CodeBadReq, "variant axes exceed 400 implied combinations", nil)
			}
			combinations *= len(axes[i].Values)
		}
	}

	names := make([]string, len(axes))
	for i := range axes {
		names[i] = axes[i].Name
	}
	if err := repo.DeleteProductVariantAxesExcept(ctx, repository.DeleteProductVariantAxesExceptParams{ProductID: productID, Column2: names}); err != nil {
		return utils.NewResponse(utils.CodeError, "failed to replace product variant axes", err.Error())
	}
	for i, axis := range axes {
		values, err := json.Marshal(axis.Values)
		if err != nil {
			return utils.NewResponse(utils.CodeBadReq, fmt.Sprintf("invalid values for axis %q", axis.Name), nil)
		}
		if _, err := repo.UpsertProductVariantAxis(ctx, repository.UpsertProductVariantAxisParams{
			ProductID: productID,
			Name:      axis.Name,
			SortOrder: int32(i),
			Values:    values,
		}); err != nil {
			return utils.NewResponse(utils.CodeError, "failed to replace product variant axes", err.Error())
		}
	}
	rows, err := repo.ListProductVariantAxes(ctx, productID)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to load replaced product variant axes", err.Error())
	}
	return utils.NewResponse(utils.CodeOK, "product variant axes replaced successfully", rows)
}
