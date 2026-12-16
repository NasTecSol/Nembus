package extractors

import (
	"context"
	"database/sql"
	"fmt"
	"log"
	"strings"
	"sync/atomic"

	"github.com/NasTecSol/nembus-sap/mappings"
)

var lastITM9RowCount atomic.Int64

func init() {
	lastITM9RowCount.Store(-1)
}

// isITM9Missing reports whether the error means the ITM9 table itself does not exist
// (pre-UoM-price SAP versions). This is the only failure that may safely fall back to ITM1.
func isITM9Missing(err error) bool {
	if err == nil {
		return false
	}
	msg := strings.ToLower(err.Error())
	return strings.Contains(msg, "invalid object name") && strings.Contains(msg, "itm9")
}

// queryITM9 runs one of the ITM9 UoM price queries and returns canonical items.
//
// A missing ITM9 table degrades to an empty result with a warning. Any other failure
// (invalid column, permission, timeout, scan/iteration error) is returned to the caller
// so the sync fails loudly instead of silently dropping every sap_itm9 row and letting
// the cloud derive prices from conversion factors.
func queryITM9(ctx context.Context, db *sql.DB, query string, args ...any) ([]mappings.CanonicalPriceListItem, error) {
	rows, err := db.QueryContext(ctx, query, args...)
	if err != nil {
		if isITM9Missing(err) {
			log.Printf("[SAP-AGENT] ⚠️ ITM9 table not present; using ITM1 prices only: %v", err)
			return nil, nil
		}
		return nil, fmt.Errorf("ITM9 UoM price query failed: %w", err)
	}
	defer rows.Close()

	var items []mappings.CanonicalPriceListItem
	scanErrs := 0
	for rows.Next() {
		var item mappings.SAPPriceListItem
		var currency, uomCode, autoFlag sql.NullString
		var reduceBy sql.NullFloat64
		if err := rows.Scan(&item.ItemCode, &item.PriceList, &item.Price, &currency, &item.UomEntry, &uomCode, &autoFlag, &reduceBy); err != nil {
			scanErrs++
			continue
		}
		item.Currency = currency.String
		item.UomCode = uomCode.String
		item.Auto = autoFlag.String
		item.ReduceBy = reduceBy.Float64
		item.Source = "sap_itm9"
		items = append(items, item.ToCanonical())
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("ITM9 UoM price iteration failed: %w", err)
	}
	if scanErrs > 0 {
		log.Printf("[SAP-AGENT] ⚠️ ITM9: skipped %d unscannable rows", scanErrs)
	}
	if count := int64(len(items)); lastITM9RowCount.Swap(count) != count {
		log.Printf("[SAP-AGENT] ITM9 UoM prices extracted: %d rows", count)
	}
	return items, nil
}
