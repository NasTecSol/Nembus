package extractors

import (
	"context"
	"database/sql"
	"fmt"
	"strings"

	"github.com/NasTecSol/nembus-sap/mappings"
	"github.com/NasTecSol/nembus-sap/schema"
	"github.com/NasTecSol/nembus-sap-agent/internal/db"
)

type UOMExtractor struct {
	mssql *db.MSSQLClient
}

func NewUOMExtractor(mssql *db.MSSQLClient) *UOMExtractor {
	return &UOMExtractor{mssql: mssql}
}

// ExtractUOMs extracts all units of measure from OUOM and item master fields.
func (e *UOMExtractor) ExtractUOMs(ctx context.Context) ([]mappings.CanonicalUOM, error) {
	if e.mssql == nil || e.mssql.DB == nil {
		return nil, fmt.Errorf("mssql database is not connected")
	}

	rows, err := e.mssql.DB.QueryContext(ctx, schema.QueryUOM)
	if err != nil {
		// Fallback to item master UOMs if OUOM query fails
		var fallbackErr error
		rows, fallbackErr = e.mssql.DB.QueryContext(ctx, schema.QueryUOMFallback)
		if fallbackErr != nil {
			return []mappings.CanonicalUOM{}, nil
		}
	}
	defer rows.Close()

	var uoms []mappings.CanonicalUOM
	for rows.Next() {
		var u mappings.SAPUOM
		var name sql.NullString
		if err := rows.Scan(&u.UomEntry, &u.UomCode, &name, &u.Locked); err != nil {
			continue
		}
		u.UomName = name.String
		uoms = append(uoms, u.ToCanonical())
	}
	return uoms, nil
}

func isMissingSAPObjectError(err error) bool {
	if err == nil {
		return false
	}
	msg := strings.ToLower(err.Error())
	return strings.Contains(msg, "invalid object name")
}

// ExtractUOMGroups extracts UoM groups and their hierarchical conversion definitions from OUGP & UGP1.
func (e *UOMExtractor) ExtractUOMGroups(ctx context.Context) ([]mappings.CanonicalUOMGroup, error) {
	if e.mssql == nil || e.mssql.DB == nil {
		return nil, fmt.Errorf("mssql database is not connected")
	}

	rows, err := e.mssql.DB.QueryContext(ctx, schema.QueryUOMGroups)
	if err != nil {
		// Only tolerate genuinely absent OUGP/UGP1 tables on legacy SAP installs;
		// real DB/permission/network errors must fail the step loudly.
		if isMissingSAPObjectError(err) {
			return []mappings.CanonicalUOMGroup{}, nil
		}
		return nil, fmt.Errorf("failed to query OUGP/UGP1: %w", err)
	}
	defer rows.Close()

	// Group rows by UgpEntry
	groupMap := make(map[int64]*mappings.CanonicalUOMGroup)
	groupOrder := make([]int64, 0)

	for rows.Next() {
		var detail mappings.SAPUOMGroupDetail
		var name, baseCode, altCode sql.NullString
		if err := rows.Scan(
			&detail.UgpEntry,
			&detail.UgpCode,
			&name,
			&detail.BaseUomEntry,
			&baseCode,
			&detail.AltUomEntry,
			&altCode,
			&detail.AltQty,
			&detail.BaseQty,
		); err != nil {
			continue // Skip malformed rows
		}

		detail.UgpName = name.String
		detail.BaseUomCode = baseCode.String
		detail.AltUomCode = altCode.String

		grp, exists := groupMap[detail.UgpEntry]
		if !exists {
			groupOrder = append(groupOrder, detail.UgpEntry)
			grp = &mappings.CanonicalUOMGroup{
				Code:        fmt.Sprintf("UGP-%d", detail.UgpEntry),
				Name:        detail.UgpName,
				BaseUOMCode: detail.BaseUomCode,
				IsActive:    true,
				Levels:      make([]mappings.CanonicalUOMGroupLevel, 0),
				Metadata: map[string]interface{}{
					"sap_ugp_entry":      detail.UgpEntry,
					"sap_ugp_code":       detail.UgpCode,
					"sap_base_uom_entry": detail.BaseUomEntry,
				},
			}
			groupMap[detail.UgpEntry] = grp
		}

		// Calculate conversion factor: BaseQty / AltQty (how many base units in 1 alternate unit)
		conversionFactor := 1.0
		if detail.AltQty > 0 {
			conversionFactor = detail.BaseQty / detail.AltQty
		}

		level := mappings.CanonicalUOMGroupLevel{
			LevelOrder:       len(grp.Levels) + 1,
			UOMCode:          detail.AltUomCode,
			Multiplier:       detail.BaseQty,
			ConversionFactor: conversionFactor,
		}
		grp.Levels = append(grp.Levels, level)
	}

	result := make([]mappings.CanonicalUOMGroup, 0, len(groupOrder))
	for _, entry := range groupOrder {
		if grp, ok := groupMap[entry]; ok {
			result = append(result, *grp)
		}
	}
	return result, nil
}
