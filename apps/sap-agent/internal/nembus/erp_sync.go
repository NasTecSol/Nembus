package nembus

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"
)

type DirtyERPProduct struct {
	ID              int32   `json:"id"`
	OrganizationID  int32   `json:"organization_id"`
	SKU             string  `json:"sku"`
	Name            string  `json:"name"`
	Description     string  `json:"description,omitempty"`
	CategoryCode    string  `json:"category_code,omitempty"`
	BaseUoMCode     string  `json:"base_uom_code,omitempty"`
	TaxCategoryCode string  `json:"tax_category_code,omitempty"`
	IsActive        bool    `json:"is_active"`
	IsSellable      bool    `json:"is_sellable"`
	IsPurchasable   bool    `json:"is_purchasable"`
	TrackInventory  bool    `json:"track_inventory"`
	CostPrice       float64 `json:"cost_price"`
	ExternalID      string  `json:"external_id,omitempty"`
	SyncStatus      string  `json:"sync_status"`
	PayloadHash     string  `json:"payload_hash,omitempty"`
	RetryCount      int32   `json:"retry_count"`
}

type DirtyERPCustomer struct {
	ID             string         `json:"id"`
	OrganizationID int32          `json:"organization_id"`
	CustomerCode   string         `json:"customer_code"`
	Name           string         `json:"name"`
	Email          string         `json:"email,omitempty"`
	Phone          string         `json:"phone,omitempty"`
	Address        string         `json:"address,omitempty"`
	CustomerType   string         `json:"customer_type,omitempty"`
	CreditLimit    float64        `json:"credit_limit"`
	IsActive       bool           `json:"is_active"`
	Metadata       map[string]any `json:"metadata,omitempty"`
	ExternalID     string         `json:"external_id,omitempty"`
	SyncStatus     string         `json:"sync_status"`
	PayloadHash    string         `json:"payload_hash,omitempty"`
	RetryCount     int32          `json:"retry_count"`
}

type ERPSyncStateUpsert struct {
	EntityType      string     `json:"entity_type"`
	EntityID        string     `json:"entity_id"`
	ExternalID      string     `json:"external_id,omitempty"`
	SyncStatus      string     `json:"sync_status"`
	LastDirection   string     `json:"last_direction,omitempty"`
	PayloadHash     string     `json:"payload_hash,omitempty"`
	RetryCount      int32      `json:"retry_count"`
	QuarantineUntil *time.Time `json:"quarantine_until,omitempty"`
	LastError       string     `json:"last_error,omitempty"`
}

type InboundERPCustomer struct {
	ExternalID   string         `json:"external_id"`
	CustomerCode string         `json:"customer_code,omitempty"`
	Name         string         `json:"name"`
	Email        string         `json:"email,omitempty"`
	Phone        string         `json:"phone,omitempty"`
	Address      string         `json:"address,omitempty"`
	CustomerType string         `json:"customer_type,omitempty"`
	CreditLimit  float64        `json:"credit_limit"`
	IsActive     bool           `json:"is_active"`
	PayloadHash  string         `json:"payload_hash,omitempty"`
	Metadata     map[string]any `json:"metadata,omitempty"`
}

type InboundCustomersResponse struct {
	Upserted int `json:"upserted"`
	Skipped  int `json:"skipped"`
}

func (c *HTTPClient) doERPJSON(ctx context.Context, method, path string, body any, out any) error {
	token, err := c.resolveToken(ctx, false)
	if err != nil {
		return fmt.Errorf("erp sync auth failed: %w", err)
	}
	var reader io.Reader
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			return err
		}
		reader = bytes.NewReader(b)
	}
	fullURL := strings.TrimRight(c.baseURL(), "/") + path
	req, err := http.NewRequestWithContext(ctx, method, fullURL, reader)
	if err != nil {
		return err
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	if slug := c.tenantHeader(); slug != "" {
		req.Header.Set("X-Tenant-Slug", slug)
	}
	resp, err := c.httpClient.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(resp.Body)
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("cloud ERP %s %s returned HTTP %d: %s", method, path, resp.StatusCode, strings.TrimSpace(string(raw)))
	}
	if out != nil && len(raw) > 0 {
		var envelope struct {
			Data json.RawMessage `json:"data"`
		}
		if err := json.Unmarshal(raw, &envelope); err == nil && len(envelope.Data) > 0 && string(envelope.Data) != "null" {
			return json.Unmarshal(envelope.Data, out)
		}
		return json.Unmarshal(raw, out)
	}
	return nil
}

func (c *HTTPClient) FetchDirtyProducts(ctx context.Context, provider string, limit int) ([]DirtyERPProduct, error) {
	if provider == "" {
		provider = "sap_b1"
	}
	if limit <= 0 {
		limit = 100
	}
	path := fmt.Sprintf("/api/erp/integrations/%s/dirty/products?organization_id=%d&limit=%d", provider, c.organizationID(), limit)
	var items []DirtyERPProduct
	if err := c.doERPJSON(ctx, http.MethodGet, path, nil, &items); err != nil {
		return nil, err
	}
	return items, nil
}

func (c *HTTPClient) FetchDirtyCustomers(ctx context.Context, provider string, limit int) ([]DirtyERPCustomer, error) {
	if provider == "" {
		provider = "sap_b1"
	}
	if limit <= 0 {
		limit = 100
	}
	path := fmt.Sprintf("/api/erp/integrations/%s/dirty/customers?organization_id=%d&limit=%d", provider, c.organizationID(), limit)
	var items []DirtyERPCustomer
	if err := c.doERPJSON(ctx, http.MethodGet, path, nil, &items); err != nil {
		return nil, err
	}
	return items, nil
}

func (c *HTTPClient) FetchCustomerForERPPush(ctx context.Context, provider, customerID string) (*DirtyERPCustomer, error) {
	if provider == "" {
		provider = "sap_b1"
	}
	path := fmt.Sprintf("/api/erp/integrations/%s/customers/%s?organization_id=%d", provider, customerID, c.organizationID())
	var item DirtyERPCustomer
	if err := c.doERPJSON(ctx, http.MethodGet, path, nil, &item); err != nil {
		return nil, err
	}
	return &item, nil
}

func (c *HTTPClient) UpsertERPSyncState(ctx context.Context, provider string, state ERPSyncStateUpsert) error {
	if provider == "" {
		provider = "sap_b1"
	}
	path := fmt.Sprintf("/api/erp/integrations/%s/sync-state?organization_id=%d", provider, c.organizationID())
	return c.doERPJSON(ctx, http.MethodPost, path, state, nil)
}

func (c *HTTPClient) UpsertInboundCustomers(ctx context.Context, provider string, customers []InboundERPCustomer) (*InboundCustomersResponse, error) {
	if provider == "" {
		provider = "sap_b1"
	}
	path := fmt.Sprintf("/api/erp/integrations/%s/customers/inbound?organization_id=%d", provider, c.organizationID())
	payload := map[string]any{
		"organization_id": c.organizationID(),
		"customers":       customers,
	}
	var res InboundCustomersResponse
	if err := c.doERPJSON(ctx, http.MethodPost, path, payload, &res); err != nil {
		return nil, err
	}
	return &res, nil
}

type InboundERPVendor struct {
	ExternalID   string         `json:"external_id"`
	Code         string         `json:"code,omitempty"`
	Name         string         `json:"name"`
	TaxID        string         `json:"tax_id,omitempty"`
	CurrencyCode string         `json:"currency_code,omitempty"`
	CreditLimit  float64        `json:"credit_limit"`
	IsActive     bool           `json:"is_active"`
	PayloadHash  string         `json:"payload_hash,omitempty"`
	Metadata     map[string]any `json:"metadata,omitempty"`
}

type InboundERPStockItem struct {
	SKU               string  `json:"sku"`
	QuantityOnHand    float64 `json:"quantity_on_hand"`
	QuantityAllocated float64 `json:"quantity_allocated"`
	QuantityOnOrder   float64 `json:"quantity_on_order"`
}

type DirtyERPPurchaseOrderLine struct {
	ID          int32   `json:"id"`
	ProductID   int32   `json:"product_id"`
	ProductSKU  string  `json:"product_sku"`
	ProductName string  `json:"product_name"`
	Quantity    float64 `json:"quantity"`
	UnitPrice   float64 `json:"unit_price"`
	LineNumber  int32   `json:"line_number"`
}

type DirtyERPPurchaseOrder struct {
	ID                    int32                       `json:"id"`
	OrganizationID        int32                       `json:"organization_id"`
	PONumber              string                      `json:"po_number"`
	StoreID               int32                       `json:"store_id"`
	PODate                string                      `json:"po_date"`
	ExpectedDeliveryDate  string                      `json:"expected_delivery_date,omitempty"`
	Status                string                      `json:"status"`
	TotalAmount           float64                     `json:"total_amount"`
	VendorCode            string                      `json:"vendor_code"`
	VendorName            string                      `json:"vendor_name"`
	ExternalWarehouseCode string                      `json:"external_warehouse_code,omitempty"`
	ExternalBranchID      *int32                      `json:"external_branch_id,omitempty"`
	ExternalID            string                      `json:"external_id,omitempty"`
	SyncStatus            string                      `json:"sync_status"`
	PayloadHash           string                      `json:"payload_hash,omitempty"`
	RetryCount            int32                       `json:"retry_count"`
	Lines                 []DirtyERPPurchaseOrderLine `json:"lines"`
}

type DirtyERPGoodsReceiptItem struct {
	ID                  int32   `json:"id"`
	PurchaseOrderLineID *int32  `json:"purchase_order_line_id,omitempty"`
	ProductID           int32   `json:"product_id"`
	ProductSKU          string  `json:"product_sku"`
	ProductName         string  `json:"product_name"`
	QuantityReceived    float64 `json:"quantity_received"`
	UnitCost            float64 `json:"unit_cost"`
	POLineNumber        int32   `json:"po_line_number"`
}

type DirtyERPGoodsReceipt struct {
	ID                    int32                      `json:"id"`
	OrganizationID        int32                      `json:"organization_id"`
	GRNNumber             string                     `json:"grn_number"`
	PurchaseOrderID       *int32                     `json:"purchase_order_id,omitempty"`
	StoreID               int32                      `json:"store_id"`
	ReceiptDate           string                     `json:"receipt_date"`
	DeliveryNoteNumber    string                     `json:"delivery_note_number,omitempty"`
	Status                string                     `json:"status"`
	VendorCode            string                     `json:"vendor_code"`
	VendorName            string                     `json:"vendor_name"`
	ExternalWarehouseCode string                     `json:"external_warehouse_code,omitempty"`
	ExternalBranchID      *int32                     `json:"external_branch_id,omitempty"`
	ParentPOExternalID    string                     `json:"parent_po_external_id,omitempty"`
	ExternalID            string                     `json:"external_id,omitempty"`
	SyncStatus            string                     `json:"sync_status"`
	PayloadHash           string                     `json:"payload_hash,omitempty"`
	RetryCount            int32                      `json:"retry_count"`
	Items                 []DirtyERPGoodsReceiptItem `json:"items"`
}

type InboundERPPurchaseLine struct {
	SKU        string  `json:"sku"`
	Quantity   float64 `json:"quantity"`
	UnitPrice  float64 `json:"unit_price"`
	LineNumber int32   `json:"line_number"`
}

type InboundERPPurchaseOrder struct {
	ExternalID           string                   `json:"external_id"`
	PONumber             string                   `json:"po_number"`
	VendorCode           string                   `json:"vendor_code"`
	StoreID              int32                    `json:"store_id"`
	PODate               string                   `json:"po_date"`
	ExpectedDeliveryDate string                   `json:"expected_delivery_date,omitempty"`
	Status               string                   `json:"status"`
	TotalAmount          float64                  `json:"total_amount"`
	PayloadHash          string                   `json:"payload_hash,omitempty"`
	Lines                []InboundERPPurchaseLine `json:"lines"`
}

type InboundERPGoodsReceipt struct {
	ExternalID         string                   `json:"external_id"`
	GRNNumber          string                   `json:"grn_number"`
	ParentPOExternalID string                   `json:"parent_po_external_id,omitempty"`
	VendorCode         string                   `json:"vendor_code"`
	StoreID            int32                    `json:"store_id"`
	ReceiptDate        string                   `json:"receipt_date"`
	DeliveryNoteNumber string                   `json:"delivery_note_number,omitempty"`
	Status             string                   `json:"status"`
	PayloadHash        string                   `json:"payload_hash,omitempty"`
	Items              []InboundERPPurchaseLine `json:"items"`
}

type InboundBatchResponse struct {
	Upserted int `json:"upserted"`
	Skipped  int `json:"skipped"`
}

func (c *HTTPClient) UpsertInboundVendors(ctx context.Context, provider string, vendors []InboundERPVendor) (*InboundBatchResponse, error) {
	if provider == "" {
		provider = "sap_b1"
	}
	path := fmt.Sprintf("/api/erp/integrations/%s/vendors/inbound?organization_id=%d", provider, c.organizationID())
	var res InboundBatchResponse
	err := c.doERPJSON(ctx, http.MethodPost, path, map[string]any{
		"organization_id": c.organizationID(),
		"vendors":         vendors,
	}, &res)
	return &res, err
}

func (c *HTTPClient) UpsertInboundStoreStock(ctx context.Context, provider string, storeID int32, items []InboundERPStockItem) (*InboundBatchResponse, error) {
	if provider == "" {
		provider = "sap_b1"
	}
	path := fmt.Sprintf("/api/erp/integrations/%s/stock/inbound?organization_id=%d", provider, c.organizationID())
	var res InboundBatchResponse
	err := c.doERPJSON(ctx, http.MethodPost, path, map[string]any{
		"organization_id": c.organizationID(),
		"store_id":        storeID,
		"items":           items,
	}, &res)
	return &res, err
}

func (c *HTTPClient) FetchDirtyPurchaseOrders(ctx context.Context, provider string, limit int) ([]DirtyERPPurchaseOrder, error) {
	if provider == "" {
		provider = "sap_b1"
	}
	if limit <= 0 {
		limit = 50
	}
	path := fmt.Sprintf("/api/erp/integrations/%s/dirty/purchase_orders?organization_id=%d&limit=%d", provider, c.organizationID(), limit)
	var items []DirtyERPPurchaseOrder
	err := c.doERPJSON(ctx, http.MethodGet, path, nil, &items)
	return items, err
}

func (c *HTTPClient) FetchDirtyGoodsReceipts(ctx context.Context, provider string, limit int) ([]DirtyERPGoodsReceipt, error) {
	if provider == "" {
		provider = "sap_b1"
	}
	if limit <= 0 {
		limit = 50
	}
	path := fmt.Sprintf("/api/erp/integrations/%s/dirty/goods_receipts?organization_id=%d&limit=%d", provider, c.organizationID(), limit)
	var items []DirtyERPGoodsReceipt
	err := c.doERPJSON(ctx, http.MethodGet, path, nil, &items)
	return items, err
}

func (c *HTTPClient) UpsertInboundPurchaseOrders(ctx context.Context, provider string, docs []InboundERPPurchaseOrder) (*InboundBatchResponse, error) {
	if provider == "" {
		provider = "sap_b1"
	}
	path := fmt.Sprintf("/api/erp/integrations/%s/purchase-orders/inbound?organization_id=%d", provider, c.organizationID())
	var res InboundBatchResponse
	err := c.doERPJSON(ctx, http.MethodPost, path, map[string]any{
		"organization_id": c.organizationID(),
		"purchase_orders": docs,
	}, &res)
	return &res, err
}

func (c *HTTPClient) UpsertInboundGoodsReceipts(ctx context.Context, provider string, docs []InboundERPGoodsReceipt) (*InboundBatchResponse, error) {
	if provider == "" {
		provider = "sap_b1"
	}
	path := fmt.Sprintf("/api/erp/integrations/%s/goods-receipts/inbound?organization_id=%d", provider, c.organizationID())
	var res InboundBatchResponse
	err := c.doERPJSON(ctx, http.MethodPost, path, map[string]any{
		"organization_id": c.organizationID(),
		"goods_receipts":  docs,
	}, &res)
	return &res, err
}
