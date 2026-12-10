package sap

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strings"
)

// BusinessPartnerRequest is the Service Layer payload for POST BusinessPartners.
// Leave CardCode empty and set Series to let SAP assign the next CardCode.
type BusinessPartnerRequest struct {
	CardCode        string  `json:"CardCode,omitempty"`
	CardName        string  `json:"CardName"`
	CardType        string  `json:"CardType"` // cCustomer
	GroupCode       int     `json:"GroupCode,omitempty"`
	Series          int     `json:"Series,omitempty"`
	Currency        string  `json:"Currency,omitempty"`
	Phone1          string  `json:"Phone1,omitempty"`
	EmailAddress    string  `json:"EmailAddress,omitempty"`
	FederalTaxID    string  `json:"FederalTaxID,omitempty"`
	AdditionalID    string  `json:"AdditionalID,omitempty"` // Nembus customer UUID, used for idempotent lookup
	PayTermsGrpCode int     `json:"PayTermsGrpCode,omitempty"`
	CreditLimit     float64 `json:"CreditLimit,omitempty"`
	VatGroup        string  `json:"VatGroup,omitempty"`
}

type businessPartnerKey struct {
	CardCode string `json:"CardCode"`
}

// odataQuote escapes a string literal for use inside an OData single-quoted value.
func odataQuote(s string) string { return strings.ReplaceAll(s, "'", "''") }

// BusinessPartnerExists reports whether a BP with the given CardCode exists in SAP.
func (c *Client) BusinessPartnerExists(ctx context.Context, cardCode string) (bool, error) {
	cardCode = strings.TrimSpace(cardCode)
	if cardCode == "" {
		return false, nil
	}
	endpoint := fmt.Sprintf("BusinessPartners('%s')?$select=CardCode", url.PathEscape(odataQuote(cardCode)))
	var out businessPartnerKey
	if err := c.DoRequest(ctx, http.MethodGet, endpoint, nil, &out); err != nil {
		var apiErr *APIError
		if errors.As(err, &apiErr) && apiErr.StatusCode == http.StatusNotFound {
			return false, nil
		}
		return false, fmt.Errorf("check SAP BP %s: %w", cardCode, err)
	}
	return true, nil
}

// FindBusinessPartnerByAdditionalID returns the CardCode of a BP whose Additional ID
// equals the given value, or "" when none exists. Used to avoid duplicate BPs when a
// previous create succeeded in SAP but the Nembus link-back failed.
func (c *Client) FindBusinessPartnerByAdditionalID(ctx context.Context, additionalID string) (string, error) {
	additionalID = strings.TrimSpace(additionalID)
	if additionalID == "" {
		return "", nil
	}
	filter := url.QueryEscape(fmt.Sprintf("AdditionalID eq '%s'", odataQuote(additionalID)))
	endpoint := fmt.Sprintf("BusinessPartners?$select=CardCode&$filter=%s&$top=1", filter)
	var out struct {
		Value []businessPartnerKey `json:"value"`
	}
	if err := c.DoRequest(ctx, http.MethodGet, endpoint, nil, &out); err != nil {
		return "", fmt.Errorf("lookup SAP BP by AdditionalID: %w", err)
	}
	if len(out.Value) == 0 {
		return "", nil
	}
	return strings.TrimSpace(out.Value[0].CardCode), nil
}

// CreateBusinessPartner creates a customer BP and returns the CardCode assigned by SAP.
func (c *Client) CreateBusinessPartner(ctx context.Context, req *BusinessPartnerRequest) (string, error) {
	if req == nil || strings.TrimSpace(req.CardName) == "" {
		return "", fmt.Errorf("business partner name is required")
	}
	if req.CardType == "" {
		req.CardType = "cCustomer"
	}
	var out businessPartnerKey
	if err := c.DoRequest(ctx, http.MethodPost, "BusinessPartners", req, &out); err != nil {
		return "", fmt.Errorf("failed to create SAP business partner: %w", err)
	}
	code := strings.TrimSpace(out.CardCode)
	if code == "" {
		return "", fmt.Errorf("SAP created the business partner but returned no CardCode")
	}
	return code, nil
}
