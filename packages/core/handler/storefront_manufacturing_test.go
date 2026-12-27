package handler

import (
	"context"
	"encoding/json"
	"strings"
	"testing"

	"github.com/NasTecSol/nembus-core/repository"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
)

// storefrontProductStub implements pgx.Row for repository.Product scans.
type storefrontProductStub struct {
	product repository.Product
	err     error
}

func (r *storefrontProductStub) Scan(dest ...any) error {
	if r.err != nil {
		return r.err
	}
	p := r.product
	*(dest[0].(*int32)) = p.ID
	*(dest[1].(*int32)) = p.OrganizationID
	*(dest[2].(*string)) = p.Sku
	*(dest[3].(*string)) = p.Name
	*(dest[4].(*pgtype.Text)) = p.Description
	*(dest[5].(*pgtype.Int4)) = p.CategoryID
	*(dest[6].(*pgtype.Int4)) = p.BrandID
	*(dest[7].(*pgtype.Int4)) = p.BaseUomID
	*(dest[8].(*pgtype.Text)) = p.ProductType
	*(dest[9].(*pgtype.Int4)) = p.TaxCategoryID
	*(dest[10].(*pgtype.Bool)) = p.IsSerialized
	*(dest[11].(*pgtype.Bool)) = p.IsBatchManaged
	*(dest[12].(*pgtype.Bool)) = p.IsActive
	*(dest[13].(*pgtype.Bool)) = p.IsSellable
	*(dest[14].(*pgtype.Bool)) = p.IsPurchasable
	*(dest[15].(*pgtype.Bool)) = p.AllowDecimalQuantity
	*(dest[16].(*pgtype.Bool)) = p.TrackInventory
	*(dest[17].(*pgtype.Numeric)) = p.CostPrice
	*(dest[18].(*json.RawMessage)) = p.Metadata
	*(dest[19].(*pgtype.Timestamp)) = p.CreatedAt
	*(dest[20].(*pgtype.Timestamp)) = p.UpdatedAt
	return nil
}

type storefrontNoRows struct{}

func (r *storefrontNoRows) Close()                        {}
func (r *storefrontNoRows) Err() error                    { return nil }
func (r *storefrontNoRows) CommandTag() pgconn.CommandTag { return pgconn.CommandTag{} }
func (r *storefrontNoRows) FieldDescriptions() []pgconn.FieldDescription {
	return nil
}
func (r *storefrontNoRows) RawValues() [][]byte    { return nil }
func (r *storefrontNoRows) Conn() *pgx.Conn        { return nil }
func (r *storefrontNoRows) Values() ([]any, error) { return nil, nil }
func (r *storefrontNoRows) Next() bool             { return false }
func (r *storefrontNoRows) Scan(dest ...any) error { return nil }

// storefrontProductLookupStub resolves products by ID and SKU so
// resolveStorefrontProduct can be tested without a database.
type storefrontProductLookupStub struct {
	byID  map[int32]repository.Product
	bySKU map[string]repository.Product
}

func (db *storefrontProductLookupStub) Exec(_ context.Context, _ string, _ ...any) (pgconn.CommandTag, error) {
	return pgconn.CommandTag{}, nil
}

func (db *storefrontProductLookupStub) Query(_ context.Context, sql string, _ ...any) (pgx.Rows, error) {
	if strings.Contains(sql, "ListProducts") {
		return &storefrontNoRows{}, nil
	}
	return nil, pgx.ErrNoRows
}

func (db *storefrontProductLookupStub) QueryRow(_ context.Context, sql string, args ...any) pgx.Row {
	switch {
	case strings.Contains(sql, "-- name: GetProduct :one"):
		id, _ := args[0].(int32)
		if p, ok := db.byID[id]; ok {
			return &storefrontProductStub{product: p}
		}
		return &storefrontProductStub{err: pgx.ErrNoRows}
	case strings.Contains(sql, "-- name: GetProductBySKU :one"):
		sku, _ := args[1].(string)
		if p, ok := db.bySKU[sku]; ok {
			return &storefrontProductStub{product: p}
		}
		return &storefrontProductStub{err: pgx.ErrNoRows}
	default:
		return &storefrontProductStub{err: pgx.ErrNoRows}
	}
}

func (db *storefrontProductLookupStub) CopyFrom(_ context.Context, _ pgx.Identifier, _ []string, _ pgx.CopyFromSource) (int64, error) {
	return 0, nil
}

func storefrontTestProduct(id int32, orgID int32, sku, name string) repository.Product {
	return repository.Product{
		ID:             id,
		OrganizationID: orgID,
		Sku:            sku,
		Name:           name,
		IsActive:       pgtype.Bool{Bool: true, Valid: true},
	}
}

func TestResolveStorefrontProduct_NumericIDAndSlugSuffix(t *testing.T) {
	ctx := context.Background()
	product := storefrontTestProduct(42, 9, "ATLIER-WS-001", "Women's Tailored Suit")
	db := &storefrontProductLookupStub{
		byID:  map[int32]repository.Product{42: product},
		bySKU: map[string]repository.Product{"ATLIER-WS-001": product},
	}
	repo := repository.New(db)

	t.Run("numeric product_id resolves", func(t *testing.T) {
		p, ok := resolveStorefrontProduct(ctx, repo, 9, "42")
		if !ok || p.ID != 42 {
			t.Fatalf("expected product 42, got ok=%v id=%d", ok, p.ID)
		}
	})

	t.Run("slug with trailing product_id resolves", func(t *testing.T) {
		p, ok := resolveStorefrontProduct(ctx, repo, 9, "women-s-tailored-suit-42")
		if !ok || p.ID != 42 {
			t.Fatalf("expected product 42 from slug suffix, got ok=%v id=%d", ok, p.ID)
		}
	})

	t.Run("slug suffix with mismatched name prefix does not resolve by id", func(t *testing.T) {
		if _, ok := resolveStorefrontProduct(ctx, repo, 9, "completely-different-42"); ok {
			t.Fatalf("expected mismatched slug prefix not to resolve")
		}
	})

	t.Run("wrong tenant numeric id does not resolve", func(t *testing.T) {
		other := storefrontTestProduct(77, 3, "OTHER-SKU", "Other Tenant Product")
		db.byID[77] = other
		if _, ok := resolveStorefrontProduct(ctx, repo, 9, "77"); ok {
			t.Fatalf("cross-tenant product resolution must be rejected")
		}
	})

	t.Run("SKU still resolves", func(t *testing.T) {
		p, ok := resolveStorefrontProduct(ctx, repo, 9, "ATLIER-WS-001")
		if !ok || p.ID != 42 {
			t.Fatalf("expected SKU resolution, got ok=%v id=%d", ok, p.ID)
		}
	})

	t.Run("empty slug does not resolve", func(t *testing.T) {
		if _, ok := resolveStorefrontProduct(ctx, repo, 9, "   "); ok {
			t.Fatalf("empty slug must not resolve")
		}
	})
}
