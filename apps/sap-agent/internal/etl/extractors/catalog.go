package extractors

import (
	"context"
	"database/sql"
	"fmt"
	"log"
	"strings"
	"time"

	"github.com/NasTecSol/nembus-sap/mappings"
	"github.com/NasTecSol/nembus-sap/schema"
	"github.com/NasTecSol/nembus-sap-agent/internal/db"
)

type CatalogExtractor struct {
	mssql *db.MSSQLClient
}

func NewCatalogExtractor(mssql *db.MSSQLClient) *CatalogExtractor {
	return &CatalogExtractor{mssql: mssql}
}

func (e *CatalogExtractor) ExtractCategories(ctx context.Context) ([]mappings.CanonicalCategory, error) {
	if e.mssql == nil || e.mssql.DB == nil {
		return nil, fmt.Errorf("mssql database is not connected")
	}

	rows, err := e.mssql.DB.QueryContext(ctx, schema.QueryCategories)
	if err != nil {
		return nil, fmt.Errorf("failed to query OITB: %w", err)
	}
	defer rows.Close()

	var categories []mappings.CanonicalCategory
	for rows.Next() {
		var cat mappings.SAPCategory
		var name sql.NullString
		if err := rows.Scan(&cat.ItmsGrpCod, &name); err != nil {
			return nil, fmt.Errorf("failed to scan OITB row: %w", err)
		}
		cat.ItmsGrpNam = name.String
		categories = append(categories, cat.ToCanonical())
	}
	return categories, nil
}

func (e *CatalogExtractor) ExtractBrands(ctx context.Context) ([]mappings.CanonicalBrand, error) {
	if e.mssql == nil || e.mssql.DB == nil {
		return nil, fmt.Errorf("mssql database is not connected")
	}

	rows, err := e.mssql.DB.QueryContext(ctx, schema.QueryBrands)
	if err != nil {
		// OMRG table is optional in some SAP B1 installations
		return []mappings.CanonicalBrand{}, nil
	}
	defer rows.Close()

	var brands []mappings.CanonicalBrand
	for rows.Next() {
		var b mappings.SAPBrand
		var name sql.NullString
		if err := rows.Scan(&b.FirmCode, &name); err != nil {
			return nil, fmt.Errorf("failed to scan OMRG row: %w", err)
		}
		b.FirmName = name.String
		brands = append(brands, b.ToCanonical())
	}
	return brands, nil
}

func (e *CatalogExtractor) ExtractProducts(ctx context.Context) ([]mappings.CanonicalProduct, error) {
	if e.mssql == nil || e.mssql.DB == nil {
		return nil, fmt.Errorf("mssql database is not connected")
	}

	rows, err := e.mssql.DB.QueryContext(ctx, schema.QueryProducts)
	if err != nil {
		return nil, fmt.Errorf("failed to query OITM: %w", err)
	}
	defer rows.Close()

	var products []mappings.CanonicalProduct
	for rows.Next() {
		var p mappings.SAPProduct
		var userText, codeBars, buyUnitMsr, salUnitMsr, invntryUom, vatGroup, assetItem, itemType sql.NullString
		if err := rows.Scan(
			&p.ItemCode,
			&p.ItemName,
			&userText,
			&p.ItmsGrpCod,
			&p.FirmCode,
			&p.InvntItem,
			&p.SellItem,
			&p.PrchseItem,
			&p.ValidFor,
			&codeBars,
			&buyUnitMsr,
			&salUnitMsr,
			&invntryUom,
			&p.NumInSale,
			&p.NumInBuy,
			&p.UgpEntry,
			&p.IUoMEntry,
			&p.SUoMEntry,
			&p.PUoMEntry,
			&p.ManSerNum,
			&p.ManBtchNum,
			&vatGroup,
			&assetItem,
			&itemType,
			&p.AvgPrice,
		); err != nil {
			return nil, fmt.Errorf("failed to scan OITM row: %w", err)
		}
		p.UserText = userText.String
		p.CodeBars = codeBars.String
		p.BuyUnitMsr = buyUnitMsr.String
		p.SalUnitMsr = salUnitMsr.String
		p.InvntryUom = invntryUom.String
		p.VatGourpSa = vatGroup.String
		p.AssetItem = assetItem.String
		p.ItemType = itemType.String

		products = append(products, p.ToCanonical())
	}
	return products, nil
}

func (e *CatalogExtractor) ExtractBarcodes(ctx context.Context) ([]mappings.CanonicalBarcode, error) {
	if e.mssql == nil || e.mssql.DB == nil {
		return nil, fmt.Errorf("mssql database is not connected")
	}

	rows, err := e.mssql.DB.QueryContext(ctx, schema.QueryProductBarcodes)
	if err != nil {
		// OBCD might be empty or not used in some SAP installations
		return []mappings.CanonicalBarcode{}, nil
	}
	defer rows.Close()

	var barcodes []mappings.CanonicalBarcode
	for rows.Next() {
		var b mappings.SAPBarcode
		var uomCode, isPrimary sql.NullString
		if err := rows.Scan(&b.BcdEntry, &b.BcdCode, &b.ItemCode, &b.UomEntry, &uomCode, &isPrimary); err != nil {
			continue
		}
		b.UomCode = uomCode.String
		b.IsPrimary = isPrimary.String
		barcodes = append(barcodes, b.ToCanonical(false))
	}
	return barcodes, nil
}

// ExtractPriceLists extracts all price list headers from OPLN.
func (e *CatalogExtractor) ExtractPriceLists(ctx context.Context) ([]mappings.CanonicalPriceList, error) {
	return e.ExtractPriceListsWithDefault(ctx, 0)
}

// ExtractPriceListsWithDefault extracts SAP OPLN price lists without explicit type mappings.
func (e *CatalogExtractor) ExtractPriceListsWithDefault(ctx context.Context, defaultListNum int64) ([]mappings.CanonicalPriceList, error) {
	return e.ExtractPriceListsWithMappings(ctx, defaultListNum, nil)
}

// ExtractPriceListsWithMappings extracts all price list headers from OPLN, applies operator-configured
// price_list_type classifications, and marks only an explicitly configured selling list as default.
func (e *CatalogExtractor) ExtractPriceListsWithMappings(ctx context.Context, defaultListNum int64, typeMappings map[int64]string) ([]mappings.CanonicalPriceList, error) {
	if e.mssql == nil || e.mssql.DB == nil {
		return nil, fmt.Errorf("mssql database is not connected")
	}

	rows, err := e.mssql.DB.QueryContext(ctx, schema.QueryPriceLists)
	if err != nil {
		// Attempt fallback without specialized columns
		var fbErr error
		rows, fbErr = e.mssql.DB.QueryContext(ctx, schema.QueryPriceListsFallback)
		if fbErr != nil {
			return []mappings.CanonicalPriceList{}, nil // OPLN table might not exist
		}
	}
	defer rows.Close()

	var lists []mappings.CanonicalPriceList
	matchedDefault := false
	for rows.Next() {
		var pl mappings.SAPPriceList
		var name, currency sql.NullString
		if err := rows.Scan(&pl.ListNum, &name, &currency, &pl.Factor, &pl.BasedOn, &pl.ValidFor); err != nil {
			return nil, fmt.Errorf("failed to scan OPLN row: %w", err)
		}
		pl.ListName = name.String
		pl.Currency = currency.String
		canonical := pl.ToCanonical()
		if typeMappings != nil {
			canonical.PriceListType = mappings.NormalizePriceListType(typeMappings[pl.ListNum])
		}
		if defaultListNum > 0 && pl.ListNum == defaultListNum {
			if canonical.PriceListType != "" && !mappings.IsSellingPriceListType(canonical.PriceListType) {
				return nil, fmt.Errorf("configured default_price_list_num %d is classified as %q and cannot be a selling default", defaultListNum, canonical.PriceListType)
			}
			canonical.IsDefault = true
			matchedDefault = true
		}
		lists = append(lists, canonical)
	}
	if defaultListNum > 0 && !matchedDefault {
		return nil, fmt.Errorf("configured default_price_list_num %d was not found in SAP OPLN", defaultListNum)
	}
	return lists, nil
}

// ExtractSellingPriceListItems extracts active ITM1 prices and explicit ITM9 per-UoM overrides
// directly for the given selling OPLN.ListNum values regardless of OITM.UpdateDate (Rule 4).
func (e *CatalogExtractor) ExtractSellingPriceListItems(ctx context.Context, sellingListNums []int64) ([]mappings.CanonicalPriceListItem, error) {
	if e.mssql == nil || e.mssql.DB == nil {
		return nil, fmt.Errorf("mssql database is not connected")
	}
	if len(sellingListNums) == 0 {
		return nil, nil
	}
	parts := make([]string, 0, len(sellingListNums))
	for _, n := range sellingListNums {
		if n > 0 {
			parts = append(parts, fmt.Sprintf("%d", n))
		}
	}
	if len(parts) == 0 {
		return nil, nil
	}
	csvNums := strings.Join(parts, ",")

	rows, err := e.mssql.DB.QueryContext(ctx, schema.QuerySellingPriceListItems,
		sql.Named("PriceListNums", csvNums),
	)
	if err != nil {
		return nil, fmt.Errorf("failed to query selling ITM1 price lists (%s): %w", csvNums, err)
	}
	defer rows.Close()

	var baseItems []mappings.CanonicalPriceListItem
	for rows.Next() {
		var item mappings.SAPPriceListItem
		var currency, uomCode sql.NullString
		if err := rows.Scan(&item.ItemCode, &item.PriceList, &item.Price, &currency, &item.UomEntry, &uomCode); err != nil {
			continue
		}
		item.Currency = currency.String
		item.UomCode = uomCode.String
		item.Source = "sap_itm1"
		baseItems = append(baseItems, item.ToCanonical())
	}

	var uomItems []mappings.CanonicalPriceListItem
	if itm9Rows, itm9Err := e.mssql.DB.QueryContext(ctx, schema.QuerySellingPriceListUoMItems,
		sql.Named("PriceListNums", csvNums),
	); itm9Err != nil {
		log.Printf("[SAP-AGENT] ⚠️ ITM9 UoM price query failed (falling back to ITM1): %v", itm9Err)
	} else {
		defer itm9Rows.Close()
		for itm9Rows.Next() {
			var item mappings.SAPPriceListItem
			var currency, uomCode, autoFlag sql.NullString
			var reduceBy sql.NullFloat64
			if err := itm9Rows.Scan(&item.ItemCode, &item.PriceList, &item.Price, &currency, &item.UomEntry, &uomCode, &autoFlag, &reduceBy); err != nil {
				continue
			}
			item.Currency = currency.String
			item.UomCode = uomCode.String
			item.Auto = autoFlag.String
			item.ReduceBy = reduceBy.Float64
			item.Source = "sap_itm9"
			uomItems = append(uomItems, item.ToCanonical())
		}
	}

	return mergePriceListItems(baseItems, uomItems), nil
}

// ExtractPriceListItems extracts all item base prices from ITM1 and explicit per-UoM prices from ITM9.
func (e *CatalogExtractor) ExtractPriceListItems(ctx context.Context) ([]mappings.CanonicalPriceListItem, error) {
	if e.mssql == nil || e.mssql.DB == nil {
		return nil, fmt.Errorf("mssql database is not connected")
	}

	rows, err := e.mssql.DB.QueryContext(ctx, schema.QueryPriceListItems)
	if err != nil {
		// Attempt fallback without OUOM/OITM join
		var fbErr error
		rows, fbErr = e.mssql.DB.QueryContext(ctx, schema.QueryPriceListItemsFallback)
		if fbErr != nil {
			return []mappings.CanonicalPriceListItem{}, nil
		}
	}
	defer rows.Close()

	var baseItems []mappings.CanonicalPriceListItem
	for rows.Next() {
		var item mappings.SAPPriceListItem
		var currency, uomCode sql.NullString
		if err := rows.Scan(&item.ItemCode, &item.PriceList, &item.Price, &currency, &item.UomEntry, &uomCode); err != nil {
			continue // Skip malformed rows
		}
		item.Currency = currency.String
		item.UomCode = uomCode.String
		item.Source = "sap_itm1"
		baseItems = append(baseItems, item.ToCanonical())
	}

	// Best-effort extraction of verbatim per-UoM prices from ITM9 (may not exist on older SAP versions).
	var uomItems []mappings.CanonicalPriceListItem
	if itm9Rows, itm9Err := e.mssql.DB.QueryContext(ctx, schema.QueryPriceListUoMItems); itm9Err != nil {
		log.Printf("[SAP-AGENT] ⚠️ ITM9 UoM price query failed (falling back to ITM1): %v", itm9Err)
	} else {
		defer itm9Rows.Close()
		for itm9Rows.Next() {
			var item mappings.SAPPriceListItem
			var currency, uomCode, autoFlag sql.NullString
			var reduceBy sql.NullFloat64
			if err := itm9Rows.Scan(&item.ItemCode, &item.PriceList, &item.Price, &currency, &item.UomEntry, &uomCode, &autoFlag, &reduceBy); err != nil {
				continue
			}
			item.Currency = currency.String
			item.UomCode = uomCode.String
			item.Auto = autoFlag.String
			item.ReduceBy = reduceBy.Float64
			item.Source = "sap_itm9"
			uomItems = append(uomItems, item.ToCanonical())
		}
	}

	return mergePriceListItems(baseItems, uomItems), nil
}

// mergePriceListItems combines ITM1 base prices and ITM9 explicit UoM prices so that
// ITM1 rows are emitted first and any ITM9 row for the same (SKU, PriceList, UOM)
// overrides the ITM1 entry while preserving all distinct UoM prices.
func mergePriceListItems(baseItems, uomItems []mappings.CanonicalPriceListItem) []mappings.CanonicalPriceListItem {
	if len(uomItems) == 0 {
		return baseItems
	}
	if len(baseItems) == 0 {
		return uomItems
	}
	keyOf := func(it mappings.CanonicalPriceListItem) string {
		return fmt.Sprintf("%s|%s|%s", it.ProductSKU, it.PriceListCode, it.UOMCode)
	}
	overrideKeys := make(map[string]struct{}, len(uomItems))
	for _, it := range uomItems {
		overrideKeys[keyOf(it)] = struct{}{}
	}
	merged := make([]mappings.CanonicalPriceListItem, 0, len(baseItems)+len(uomItems))
	for _, it := range baseItems {
		if _, overridden := overrideKeys[keyOf(it)]; overridden {
			continue
		}
		merged = append(merged, it)
	}
	merged = append(merged, uomItems...)
	return merged
}

// sapDeltaParams converts a watermark timestamp into SAP B1's calendar date (YYYY-MM-DD)
// and integer time-of-day (HHMMSS) using the timestamp's own location (SAP server clock),
// never shifting it into the agent host's local timezone.
func sapDeltaParams(since time.Time) (string, int, string) {
	if since.IsZero() {
		now := time.Now()
		return now.Format("2006-01-02"), 0, now.Format("2006-01-02T00:00:00")
	}
	sinceDate := since.Format("2006-01-02")
	sinceTime := since.Hour()*10000 + since.Minute()*100 + since.Second()
	sinceDateTime := since.Format("2006-01-02T15:04:05")
	return sinceDate, sinceTime, sinceDateTime
}

// ExtractProductsDelta extracts only products created or updated since the given timestamp.
func (e *CatalogExtractor) ExtractProductsDelta(ctx context.Context, since time.Time) ([]mappings.CanonicalProduct, error) {
	if e.mssql == nil || e.mssql.DB == nil {
		return nil, fmt.Errorf("mssql database is not connected")
	}
	sinceDate, sinceTime, sinceDateTime := sapDeltaParams(since)

	rows, err := e.mssql.DB.QueryContext(ctx, schema.QueryProductsDelta,
		sql.Named("SinceDate", sinceDate),
		sql.Named("SinceTime", sinceTime),
		sql.Named("SinceDateTime", sinceDateTime),
	)
	if err != nil {
		return nil, fmt.Errorf("failed to query OITM delta since %s %06d: %w", sinceDate, sinceTime, err)
	}
	defer rows.Close()

	var products []mappings.CanonicalProduct
	for rows.Next() {
		var p mappings.SAPProduct
		var userText, codeBars, buyUnitMsr, salUnitMsr, invntryUom, vatGroup, assetItem, itemType sql.NullString
		if err := rows.Scan(
			&p.ItemCode,
			&p.ItemName,
			&userText,
			&p.ItmsGrpCod,
			&p.FirmCode,
			&p.InvntItem,
			&p.SellItem,
			&p.PrchseItem,
			&p.ValidFor,
			&codeBars,
			&buyUnitMsr,
			&salUnitMsr,
			&invntryUom,
			&p.NumInSale,
			&p.NumInBuy,
			&p.UgpEntry,
			&p.IUoMEntry,
			&p.SUoMEntry,
			&p.PUoMEntry,
			&p.ManSerNum,
			&p.ManBtchNum,
			&vatGroup,
			&assetItem,
			&itemType,
			&p.AvgPrice,
		); err != nil {
			return nil, fmt.Errorf("failed to scan OITM row: %w", err)
		}
		p.UserText = userText.String
		p.CodeBars = codeBars.String
		p.BuyUnitMsr = buyUnitMsr.String
		p.SalUnitMsr = salUnitMsr.String
		p.InvntryUom = invntryUom.String
		p.VatGourpSa = vatGroup.String
		p.AssetItem = assetItem.String
		p.ItemType = itemType.String

		products = append(products, p.ToCanonical())
	}
	return products, nil
}

// ExtractBarcodesDelta extracts only barcodes belonging to products created or updated since the given timestamp.
func (e *CatalogExtractor) ExtractBarcodesDelta(ctx context.Context, since time.Time) ([]mappings.CanonicalBarcode, error) {
	if e.mssql == nil || e.mssql.DB == nil {
		return nil, fmt.Errorf("mssql database is not connected")
	}
	sinceDate, sinceTime, sinceDateTime := sapDeltaParams(since)

	rows, err := e.mssql.DB.QueryContext(ctx, schema.QueryProductBarcodesDelta,
		sql.Named("SinceDate", sinceDate),
		sql.Named("SinceTime", sinceTime),
		sql.Named("SinceDateTime", sinceDateTime),
	)
	if err != nil {
		return []mappings.CanonicalBarcode{}, nil
	}
	defer rows.Close()

	var barcodes []mappings.CanonicalBarcode
	for rows.Next() {
		var b mappings.SAPBarcode
		var uomCode, isPrimary sql.NullString
		if err := rows.Scan(&b.BcdEntry, &b.BcdCode, &b.ItemCode, &b.UomEntry, &uomCode, &isPrimary); err != nil {
			continue
		}
		b.UomCode = uomCode.String
		b.IsPrimary = isPrimary.String
		barcodes = append(barcodes, b.ToCanonical(false))
	}
	return barcodes, nil
}

// ExtractPriceListItemsDelta extracts ITM1 and ITM9 price items belonging to products created or updated since the given timestamp.
func (e *CatalogExtractor) ExtractPriceListItemsDelta(ctx context.Context, since time.Time) ([]mappings.CanonicalPriceListItem, error) {
	if e.mssql == nil || e.mssql.DB == nil {
		return nil, fmt.Errorf("mssql database is not connected")
	}
	sinceDate, sinceTime, sinceDateTime := sapDeltaParams(since)

	rows, err := e.mssql.DB.QueryContext(ctx, schema.QueryPriceListItemsDelta,
		sql.Named("SinceDate", sinceDate),
		sql.Named("SinceTime", sinceTime),
		sql.Named("SinceDateTime", sinceDateTime),
	)
	if err != nil {
		return nil, fmt.Errorf("failed to query ITM1 delta since %s %06d: %w", sinceDate, sinceTime, err)
	}
	defer rows.Close()

	var baseItems []mappings.CanonicalPriceListItem
	for rows.Next() {
		var item mappings.SAPPriceListItem
		var currency, uomCode sql.NullString
		if err := rows.Scan(&item.ItemCode, &item.PriceList, &item.Price, &currency, &item.UomEntry, &uomCode); err != nil {
			continue
		}
		item.Currency = currency.String
		item.UomCode = uomCode.String
		item.Source = "sap_itm1"
		baseItems = append(baseItems, item.ToCanonical())
	}

	var uomItems []mappings.CanonicalPriceListItem
	if itm9Rows, itm9Err := e.mssql.DB.QueryContext(ctx, schema.QueryPriceListUoMItemsDelta,
		sql.Named("SinceDate", sinceDate),
		sql.Named("SinceTime", sinceTime),
		sql.Named("SinceDateTime", sinceDateTime),
	); itm9Err != nil {
		log.Printf("[SAP-AGENT] ⚠️ ITM9 UoM price query failed (falling back to ITM1): %v", itm9Err)
	} else {
		defer itm9Rows.Close()
		for itm9Rows.Next() {
			var item mappings.SAPPriceListItem
			var currency, uomCode, autoFlag sql.NullString
			var reduceBy sql.NullFloat64
			if err := itm9Rows.Scan(&item.ItemCode, &item.PriceList, &item.Price, &currency, &item.UomEntry, &uomCode, &autoFlag, &reduceBy); err != nil {
				continue
			}
			item.Currency = currency.String
			item.UomCode = uomCode.String
			item.Auto = autoFlag.String
			item.ReduceBy = reduceBy.Float64
			item.Source = "sap_itm9"
			uomItems = append(uomItems, item.ToCanonical())
		}
	}

	return mergePriceListItems(baseItems, uomItems), nil
}
