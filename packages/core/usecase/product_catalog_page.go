package usecase

import (
	"context"

	"github.com/NasTecSol/nembus-core/repository"
	"github.com/NasTecSol/nembus-core/utils"
)

type ProductCatalogPage struct {
	Data   []map[string]any `json:"data"`
	Total  int64            `json:"total"`
	Limit  int32            `json:"limit"`
	Offset int32            `json:"offset"`
}

func (uc *ProductCatalogUseCase) GetPage(ctx context.Context, params repository.GetProductCatalogPageParams, fields []string) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	total, err := uc.repo.CountProductCatalogPage(ctx, repository.CountProductCatalogPageParams{
		OrganizationID: params.OrganizationID,
		Q:              params.Q,
		BarcodePrefix:  params.BarcodePrefix,
		CategoryID:     params.CategoryID,
		BrandID:        params.BrandID,
		IsActive:       params.IsActive,
		HasVariants:    params.HasVariants,
		Sellable:       params.Sellable,
	})
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to count product catalog", err.Error())
	}
	rows, err := uc.repo.GetProductCatalogPage(ctx, params)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to fetch product catalog page", err.Error())
	}
	data := make([]map[string]any, 0, len(rows))
	for _, row := range rows {
		item := map[string]any{"id": row.ID, "name": row.Name}
		for _, field := range fields {
			switch field {
			case "sku":
				item[field] = row.Sku
			case "category":
				if row.CategoryName.Valid {
					item[field] = row.CategoryName.String
				} else {
					item[field] = nil
				}
			case "brand":
				if row.BrandName.Valid {
					item[field] = row.BrandName.String
				} else {
					item[field] = nil
				}
			case "base_uom":
				if row.BaseUomID.Valid {
					item[field] = map[string]any{"id": row.BaseUomID.Int32, "code": row.BaseUomCode.String, "name": row.BaseUomName.String}
				} else {
					item[field] = nil
				}
			case "pack_levels":
				item[field] = row.PackLevels
			case "variant_count":
				item[field] = row.VariantCount
			case "barcode_count":
				item[field] = row.BarcodeCount
			case "stock":
				if row.Stock.Valid {
					item[field] = row.Stock
				} else {
					item[field] = nil
				}
			case "status":
				if row.IsActive.Valid && row.IsActive.Bool {
					item[field] = "active"
				} else {
					item[field] = "inactive"
				}
			case "updated_at":
				if row.UpdatedAt.Valid {
					item[field] = row.UpdatedAt.Time
				} else {
					item[field] = nil
				}
			}
		}
		data = append(data, item)
	}
	if data == nil {
		data = []map[string]any{}
	}
	return utils.NewResponse(utils.CodeOK, "product catalog page fetched successfully", ProductCatalogPage{
		Data: data, Total: total, Limit: params.PageLimit, Offset: params.PageOffset,
	})
}
