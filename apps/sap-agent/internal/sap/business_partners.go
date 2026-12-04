package sap

import (
	"context"
	"fmt"
	"net/url"
	"strings"
	"time"
)

// SAPBusinessPartner represents a SAP B1 Business Partner (OCRD) for Customers ('cCustomer') or Vendors ('cSupplier').
type SAPBusinessPartner struct {
	CardCode     string  `json:"CardCode,omitempty"`
	CardName     string  `json:"CardName"`
	CardType     string  `json:"CardType,omitempty"` // cCustomer, cSupplier, cLid
	GroupCode    *int    `json:"GroupCode,omitempty"`
	Phone1       string  `json:"Phone1,omitempty"`
	Cellular     string  `json:"Cellular,omitempty"`
	EmailAddress string  `json:"EmailAddress,omitempty"`
	Address      string  `json:"Address,omitempty"`
	CreditLimit  float64 `json:"CreditLimit,omitempty"`
	Currency     string  `json:"Currency,omitempty"`
	Valid        string  `json:"Valid,omitempty"`
	Frozen       string  `json:"Frozen,omitempty"`
	Series       *int    `json:"Series,omitempty"`
	UpdateDate   *string `json:"UpdateDate,omitempty"`
	CreateDate   *string `json:"CreateDate,omitempty"`
}

// FetchBusinessPartners pulls SAP B1 BusinessPartners filtered by CardType (e.g., "cCustomer" or "cSupplier")
// and optional incremental updatedSince date.
func (c *Client) FetchBusinessPartners(ctx context.Context, cardType string, updatedSince *time.Time, top, skip int) ([]SAPBusinessPartner, bool, error) {
	if top <= 0 {
		top = 100
	}
	var resp ODataResponse[SAPBusinessPartner]
	params := url.Values{}
	params.Set("$top", fmt.Sprintf("%d", top))
	params.Set("$skip", fmt.Sprintf("%d", skip))
	params.Set("$select", "CardCode,CardName,CardType,GroupCode,Phone1,Cellular,EmailAddress,Address,CreditLimit,Currency,Valid,Frozen,UpdateDate,CreateDate")

	var filters []string
	if ct := strings.TrimSpace(cardType); ct != "" {
		filters = append(filters, fmt.Sprintf("CardType eq '%s'", ct))
	}
	if updatedSince != nil && !updatedSince.IsZero() {
		dateStr := updatedSince.Format("2006-01-02")
		filters = append(filters, fmt.Sprintf("(UpdateDate ge '%s' or CreateDate ge '%s')", dateStr, dateStr))
	}
	if len(filters) > 0 {
		params.Set("$filter", strings.Join(filters, " and "))
	}

	endpoint := fmt.Sprintf("BusinessPartners?%s", params.Encode())
	if err := c.DoRequest(ctx, "GET", endpoint, nil, &resp); err != nil {
		return nil, false, fmt.Errorf("fetch SAP BusinessPartners (%s): %w", cardType, err)
	}
	hasNext := resp.NextLink != "" || len(resp.Value) == top
	return resp.Value, hasNext, nil
}

// CreateBusinessPartner creates a new Business Partner in SAP B1 via POST /BusinessPartners.
func (c *Client) CreateBusinessPartner(ctx context.Context, bp *SAPBusinessPartner) (*SAPBusinessPartner, error) {
	if bp == nil || strings.TrimSpace(bp.CardName) == "" {
		return nil, fmt.Errorf("CardName is required to create SAP BusinessPartner")
	}
	if strings.TrimSpace(bp.CardType) == "" {
		bp.CardType = "cCustomer"
	}
	var created SAPBusinessPartner
	if err := c.DoRequest(ctx, "POST", "BusinessPartners", bp, &created); err != nil {
		return nil, fmt.Errorf("create SAP BusinessPartner %s: %w", bp.CardCode, err)
	}
	if created.CardCode == "" {
		created.CardCode = bp.CardCode
	}
	return &created, nil
}

// UpdateBusinessPartner updates an existing Business Partner in SAP B1 via PATCH /BusinessPartners('CardCode').
func (c *Client) UpdateBusinessPartner(ctx context.Context, cardCode string, bp *SAPBusinessPartner) error {
	code := strings.TrimSpace(cardCode)
	if code == "" {
		return fmt.Errorf("CardCode is required to update SAP BusinessPartner")
	}
	endpoint := fmt.Sprintf("BusinessPartners('%s')", url.PathEscape(code))
	if err := c.DoRequest(ctx, "PATCH", endpoint, bp, nil); err != nil {
		return fmt.Errorf("update SAP BusinessPartner %s: %w", code, err)
	}
	return nil
}
