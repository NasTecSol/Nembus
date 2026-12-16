package repository

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

var (
	ErrStoreNotFound       = errors.New("store not found")
	ErrPriceListNotFound   = errors.New("price list not found")
	ErrPriceListInactive   = errors.New("price list is inactive")
)

// StorePriceListRecord represents a price list assigned to a store (or resolved as default).
type StorePriceListRecord struct {
	ID            int32            `json:"id"`
	Code          string           `json:"code"`
	Name          string           `json:"name"`
	PriceListType *string          `json:"price_list_type"`
	CurrencyCode  string           `json:"currency_code"`
	ValidFrom     pgtype.Date      `json:"valid_from,omitempty"`
	ValidTo       pgtype.Date      `json:"valid_to,omitempty"`
	IsDefault     bool             `json:"is_default"`
	IsActive      bool             `json:"is_active"`
	Metadata      json.RawMessage  `json:"metadata,omitempty"`
	CreatedAt     pgtype.Timestamp `json:"created_at,omitempty"`
	UpdatedAt     pgtype.Timestamp `json:"updated_at,omitempty"`
}

// StoreDefaultPriceListResult represents the resolved default price list for a store.
type StoreDefaultPriceListResult struct {
	PriceListID  int32                `json:"price_list_id"`
	CurrencyCode string               `json:"currency_code"`
	Source       string               `json:"source"`
	PriceList    StorePriceListRecord `json:"price_list"`
}

// StoreExists reports whether a store with the given ID exists.
func (q *Queries) StoreExists(ctx context.Context, storeID int32) (bool, error) {
	var exists bool
	err := q.db.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM stores WHERE id = $1)`, storeID).Scan(&exists)
	return exists, err
}

// ListStorePriceLists returns all price lists assigned to the given store.
func (q *Queries) ListStorePriceLists(ctx context.Context, storeID int32) ([]StorePriceListRecord, error) {
	rows, err := q.db.Query(ctx, `
		SELECT
			pl.id,
			pl.code,
			pl.name,
			pl.price_list_type,
			COALESCE(pl.currency_code, ''),
			pl.valid_from,
			pl.valid_to,
			spl.is_default,
			(spl.is_active AND COALESCE(pl.is_active, true)) AS is_active,
			COALESCE(pl.metadata, '{}'::jsonb),
			pl.created_at,
			pl.updated_at
		FROM store_price_lists spl
		JOIN price_lists pl ON pl.id = spl.price_list_id
		WHERE spl.store_id = $1
		ORDER BY spl.is_default DESC, pl.name ASC, pl.id ASC
	`, storeID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	result := []StorePriceListRecord{}
	for rows.Next() {
		var rec StorePriceListRecord
		var meta []byte
		if err := rows.Scan(
			&rec.ID,
			&rec.Code,
			&rec.Name,
			&rec.PriceListType,
			&rec.CurrencyCode,
			&rec.ValidFrom,
			&rec.ValidTo,
			&rec.IsDefault,
			&rec.IsActive,
			&meta,
			&rec.CreatedAt,
			&rec.UpdatedAt,
		); err != nil {
			return nil, err
		}
		if len(meta) == 0 {
			rec.Metadata = json.RawMessage(`{}`)
		} else {
			rec.Metadata = json.RawMessage(meta)
		}
		result = append(result, rec)
	}
	return result, rows.Err()
}

// ResolveStoreDefaultPriceList resolves the effective default price list for a store
// regardless of store_type:
//  1. Store-assigned price list with is_default = true AND is_active = true
//  2. First active store-assigned price list
//  3. Legacy stores.default_price_list_id (if active)
//  4. Global default (price_lists where is_default = true AND is_active = true)
func (q *Queries) ResolveStoreDefaultPriceList(ctx context.Context, storeID int32) (StoreDefaultPriceListResult, error) {
	var rec StorePriceListRecord
	var meta []byte
	var source string

	err := q.db.QueryRow(ctx, `
		SELECT
			id,
			code,
			name,
			price_list_type,
			currency_code,
			valid_from,
			valid_to,
			is_default,
			is_active,
			metadata,
			created_at,
			updated_at,
			source
		FROM (
			SELECT
				pl.id,
				pl.code,
				pl.name,
				pl.price_list_type,
				COALESCE(pl.currency_code, '') AS currency_code,
				pl.valid_from,
				pl.valid_to,
				true AS is_default,
				true AS is_active,
				COALESCE(pl.metadata, '{}'::jsonb) AS metadata,
				pl.created_at,
				pl.updated_at,
				'store_default'::text AS source,
				1 AS rank
			FROM store_price_lists spl
			JOIN price_lists pl ON pl.id = spl.price_list_id
			WHERE spl.store_id = $1
			  AND spl.is_default = true
			  AND spl.is_active = true
			  AND COALESCE(pl.is_active, true) = true

			UNION ALL

			SELECT
				pl.id,
				pl.code,
				pl.name,
				pl.price_list_type,
				COALESCE(pl.currency_code, '') AS currency_code,
				pl.valid_from,
				pl.valid_to,
				spl.is_default,
				true AS is_active,
				COALESCE(pl.metadata, '{}'::jsonb) AS metadata,
				pl.created_at,
				pl.updated_at,
				'store_active'::text AS source,
				2 AS rank
			FROM store_price_lists spl
			JOIN price_lists pl ON pl.id = spl.price_list_id
			WHERE spl.store_id = $1
			  AND spl.is_active = true
			  AND COALESCE(pl.is_active, true) = true

			UNION ALL

			SELECT
				pl.id,
				pl.code,
				pl.name,
				pl.price_list_type,
				COALESCE(pl.currency_code, '') AS currency_code,
				pl.valid_from,
				pl.valid_to,
				true AS is_default,
				true AS is_active,
				COALESCE(pl.metadata, '{}'::jsonb) AS metadata,
				pl.created_at,
				pl.updated_at,
				'store_default'::text AS source,
				3 AS rank
			FROM stores s
			JOIN price_lists pl ON pl.id = s.default_price_list_id
			WHERE s.id = $1
			  AND COALESCE(pl.is_active, true) = true

			UNION ALL

			SELECT
				pl.id,
				pl.code,
				pl.name,
				pl.price_list_type,
				COALESCE(pl.currency_code, '') AS currency_code,
				pl.valid_from,
				pl.valid_to,
				true AS is_default,
				true AS is_active,
				COALESCE(pl.metadata, '{}'::jsonb) AS metadata,
				pl.created_at,
				pl.updated_at,
				'global_default'::text AS source,
				4 AS rank
			FROM price_lists pl
			WHERE COALESCE(pl.is_default, false) = true
			  AND COALESCE(pl.is_active, true) = true
		) effective
		ORDER BY rank ASC, is_default DESC, name ASC, id ASC
		LIMIT 1
	`, storeID).Scan(
		&rec.ID,
		&rec.Code,
		&rec.Name,
		&rec.PriceListType,
		&rec.CurrencyCode,
		&rec.ValidFrom,
		&rec.ValidTo,
		&rec.IsDefault,
		&rec.IsActive,
		&meta,
		&rec.CreatedAt,
		&rec.UpdatedAt,
		&source,
	)
	if err != nil {
		return StoreDefaultPriceListResult{}, err
	}
	if len(meta) == 0 {
		rec.Metadata = json.RawMessage(`{}`)
	} else {
		rec.Metadata = json.RawMessage(meta)
	}

	return StoreDefaultPriceListResult{
		PriceListID:  rec.ID,
		CurrencyCode: rec.CurrencyCode,
		Source:       source,
		PriceList:    rec,
	}, nil
}

// ReplaceStorePriceLists replaces the price lists assigned to a store and optionally sets a default.
func (q *Queries) ReplaceStorePriceLists(ctx context.Context, storeID int32, priceListIDs []int32, defaultPriceListID *int32) ([]StorePriceListRecord, error) {
	beginner, ok := q.db.(interface {
		Begin(context.Context) (pgx.Tx, error)
	})
	if !ok {
		return nil, fmt.Errorf("store price list update requires a database connection")
	}

	tx, err := beginner.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var exists bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM stores WHERE id = $1)`, storeID).Scan(&exists); err != nil {
		return nil, err
	}
	if !exists {
		return nil, ErrStoreNotFound
	}

	seen := make(map[int32]struct{}, len(priceListIDs)+1)
	deduped := make([]int32, 0, len(priceListIDs)+1)
	for _, id := range priceListIDs {
		if id <= 0 {
			continue
		}
		if _, ok := seen[id]; ok {
			continue
		}
		seen[id] = struct{}{}
		deduped = append(deduped, id)
	}
	if defaultPriceListID != nil && *defaultPriceListID > 0 {
		if _, ok := seen[*defaultPriceListID]; !ok {
			seen[*defaultPriceListID] = struct{}{}
			deduped = append(deduped, *defaultPriceListID)
		}
	}

	if len(deduped) > 0 {
		rows, err := tx.Query(ctx, `SELECT id FROM price_lists WHERE id = ANY($1)`, deduped)
		if err != nil {
			return nil, err
		}
		foundCount := 0
		for rows.Next() {
			var foundID int32
			if err := rows.Scan(&foundID); err != nil {
				rows.Close()
				return nil, err
			}
			foundCount++
		}
		if err := rows.Err(); err != nil {
			rows.Close()
			return nil, err
		}
		rows.Close()
		if foundCount != len(deduped) {
			return nil, ErrPriceListNotFound
		}
	}

	if len(deduped) == 0 {
		if _, err := tx.Exec(ctx, `DELETE FROM store_price_lists WHERE store_id = $1`, storeID); err != nil {
			return nil, err
		}
		if _, err := tx.Exec(ctx, `UPDATE stores SET default_price_list_id = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = $1`, storeID); err != nil {
			return nil, err
		}
	} else {
		if _, err := tx.Exec(ctx, `DELETE FROM store_price_lists WHERE store_id = $1 AND NOT (price_list_id = ANY($2))`, storeID, deduped); err != nil {
			return nil, err
		}
		if _, err := tx.Exec(ctx, `UPDATE store_price_lists SET is_default = false, updated_at = CURRENT_TIMESTAMP WHERE store_id = $1 AND is_default = true`, storeID); err != nil {
			return nil, err
		}
		for _, plID := range deduped {
			isDef := defaultPriceListID != nil && *defaultPriceListID == plID
			if _, err := tx.Exec(ctx, `
				INSERT INTO store_price_lists (store_id, price_list_id, is_default, is_active)
				VALUES ($1, $2, $3, true)
				ON CONFLICT (store_id, price_list_id)
				DO UPDATE SET
					is_default = EXCLUDED.is_default,
					is_active = true,
					updated_at = CURRENT_TIMESTAMP
			`, storeID, plID, isDef); err != nil {
				return nil, err
			}
		}
		var defaultVal any
		if defaultPriceListID != nil && *defaultPriceListID > 0 {
			defaultVal = *defaultPriceListID
		}
		if _, err := tx.Exec(ctx, `UPDATE stores SET default_price_list_id = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1`, storeID, defaultVal); err != nil {
			return nil, err
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return q.ListStorePriceLists(ctx, storeID)
}

// SetStoreDefaultPriceList assigns (if needed) and sets a store's default price list.
func (q *Queries) SetStoreDefaultPriceList(ctx context.Context, storeID int32, priceListID int32) (StoreDefaultPriceListResult, error) {
	beginner, ok := q.db.(interface {
		Begin(context.Context) (pgx.Tx, error)
	})
	if !ok {
		return StoreDefaultPriceListResult{}, fmt.Errorf("store default price list update requires a database connection")
	}

	tx, err := beginner.Begin(ctx)
	if err != nil {
		return StoreDefaultPriceListResult{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var storeExists bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM stores WHERE id = $1)`, storeID).Scan(&storeExists); err != nil {
		return StoreDefaultPriceListResult{}, err
	}
	if !storeExists {
		return StoreDefaultPriceListResult{}, ErrStoreNotFound
	}

	var isActive bool
	err = tx.QueryRow(ctx, `SELECT COALESCE(is_active, true) FROM price_lists WHERE id = $1`, priceListID).Scan(&isActive)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return StoreDefaultPriceListResult{}, ErrPriceListNotFound
		}
		return StoreDefaultPriceListResult{}, err
	}
	if !isActive {
		return StoreDefaultPriceListResult{}, ErrPriceListInactive
	}

	if _, err := tx.Exec(ctx, `UPDATE store_price_lists SET is_default = false, updated_at = CURRENT_TIMESTAMP WHERE store_id = $1 AND is_default = true`, storeID); err != nil {
		return StoreDefaultPriceListResult{}, err
	}

	if _, err := tx.Exec(ctx, `
		INSERT INTO store_price_lists (store_id, price_list_id, is_default, is_active)
		VALUES ($1, $2, true, true)
		ON CONFLICT (store_id, price_list_id)
		DO UPDATE SET
			is_default = true,
			is_active = true,
			updated_at = CURRENT_TIMESTAMP
	`, storeID, priceListID); err != nil {
		return StoreDefaultPriceListResult{}, err
	}

	if _, err := tx.Exec(ctx, `UPDATE stores SET default_price_list_id = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1`, storeID, priceListID); err != nil {
		return StoreDefaultPriceListResult{}, err
	}

	if err := tx.Commit(ctx); err != nil {
		return StoreDefaultPriceListResult{}, err
	}
	return q.ResolveStoreDefaultPriceList(ctx, storeID)
}
