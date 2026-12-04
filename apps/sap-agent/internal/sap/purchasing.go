package sap

import (
	"context"
	"fmt"
	"net/url"
	"time"
)

// SAPPurchaseDocumentLine represents a line on a SAP B1 PurchaseOrder (POR1) or PurchaseDeliveryNote/GRPO (PDN1).
type SAPPurchaseDocumentLine struct {
	LineNum       int     `json:"LineNum,omitempty"`
	ItemCode      string  `json:"ItemCode"`
	Quantity      float64 `json:"Quantity"`
	Price         float64 `json:"Price,omitempty"`
	WarehouseCode string  `json:"WarehouseCode,omitempty"`
	BaseType      *int    `json:"BaseType,omitempty"`  // 22 = PurchaseOrder (OPOR)
	BaseEntry     *int    `json:"BaseEntry,omitempty"` // SAP PO DocEntry
	BaseLine      *int    `json:"BaseLine,omitempty"`  // SAP PO LineNum
}

// SAPPurchaseDocument represents a SAP B1 PurchaseOrder (OPOR) or PurchaseDeliveryNote/GRPO (OPDN).
type SAPPurchaseDocument struct {
	DocEntry      int                       `json:"DocEntry,omitempty"`
	DocNum        int                       `json:"DocNum,omitempty"`
	CardCode      string                    `json:"CardCode"`
	CardName      string                    `json:"CardName,omitempty"`
	DocDate       string                    `json:"DocDate"`
	DocDueDate    string                    `json:"DocDueDate,omitempty"`
	NumAtCard     string                    `json:"NumAtCard,omitempty"`
	Comments      string                    `json:"Comments,omitempty"`
	DocTotal      float64                   `json:"DocTotal,omitempty"`
	DocumentStatus string                   `json:"DocumentStatus,omitempty"`
	BPLID         *int                      `json:"BPL_IDAssignedToInvoice,omitempty"`
	DocumentLines []SAPPurchaseDocumentLine `json:"DocumentLines"`
}

func (c *Client) FetchPurchaseOrders(ctx context.Context, updatedSince *time.Time, top, skip int) ([]SAPPurchaseDocument, bool, error) {
	return c.fetchPurchaseDocs(ctx, "PurchaseOrders", updatedSince, top, skip)
}

func (c *Client) FetchPurchaseDeliveryNotes(ctx context.Context, updatedSince *time.Time, top, skip int) ([]SAPPurchaseDocument, bool, error) {
	return c.fetchPurchaseDocs(ctx, "PurchaseDeliveryNotes", updatedSince, top, skip)
}

func (c *Client) fetchPurchaseDocs(ctx context.Context, resource string, updatedSince *time.Time, top, skip int) ([]SAPPurchaseDocument, bool, error) {
	if top <= 0 {
		top = 50
	}
	var resp ODataResponse[SAPPurchaseDocument]
	params := url.Values{}
	params.Set("$top", fmt.Sprintf("%d", top))
	params.Set("$skip", fmt.Sprintf("%d", skip))
	if updatedSince != nil && !updatedSince.IsZero() {
		dateStr := updatedSince.Format("2006-01-02")
		params.Set("$filter", fmt.Sprintf("UpdateDate ge '%s' or CreateDate ge '%s'", dateStr, dateStr))
	}
	endpoint := fmt.Sprintf("%s?%s", resource, params.Encode())
	if err := c.DoRequest(ctx, "GET", endpoint, nil, &resp); err != nil {
		return nil, false, fmt.Errorf("fetch SAP %s: %w", resource, err)
	}
	hasNext := resp.NextLink != "" || len(resp.Value) == top
	return resp.Value, hasNext, nil
}

func (c *Client) PostPurchaseOrder(ctx context.Context, doc *SAPPurchaseDocument) (*SAPPurchaseDocument, error) {
	if doc == nil || doc.CardCode == "" || len(doc.DocumentLines) == 0 {
		return nil, fmt.Errorf("CardCode and at least one DocumentLine are required to post SAP PurchaseOrder")
	}
	var created SAPPurchaseDocument
	if err := c.DoRequest(ctx, "POST", "PurchaseOrders", doc, &created); err != nil {
		return nil, fmt.Errorf("post SAP PurchaseOrder (%s): %w", doc.NumAtCard, err)
	}
	return &created, nil
}

func (c *Client) PostPurchaseDeliveryNote(ctx context.Context, doc *SAPPurchaseDocument) (*SAPPurchaseDocument, error) {
	if doc == nil || doc.CardCode == "" || len(doc.DocumentLines) == 0 {
		return nil, fmt.Errorf("CardCode and at least one DocumentLine are required to post SAP PurchaseDeliveryNote")
	}
	var created SAPPurchaseDocument
	if err := c.DoRequest(ctx, "POST", "PurchaseDeliveryNotes", doc, &created); err != nil {
		return nil, fmt.Errorf("post SAP PurchaseDeliveryNote (%s): %w", doc.NumAtCard, err)
	}
	return &created, nil
}
