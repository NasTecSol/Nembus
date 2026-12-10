package nembus

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"

	"github.com/google/uuid"
)

// CustomerProfile is the subset of a Nembus customer needed to provision a
// SAP Business Partner.
type CustomerProfile struct {
	ID          uuid.UUID
	Code        string // Nembus customer_code (may be a POS-generated CUST-* value, NOT a SAP CardCode)
	Name        string
	Email       string
	Phone       string
	Address     string
	SAPCardCode string
	TaxID       string
	Metadata    map[string]any
}

// customerTaxID extracts a tax / VAT number from customer metadata, if present.
func customerTaxID(meta map[string]any) string {
	for _, k := range []string{"tax_id", "vat_number", "vat_no", "vat", "tax_number"} {
		if v, ok := meta[k].(string); ok && strings.TrimSpace(v) != "" {
			return strings.TrimSpace(v)
		}
	}
	return ""
}

func profileFromMap(id uuid.UUID, data map[string]any) *CustomerProfile {
	str := func(k string) string {
		if v, ok := data[k].(string); ok {
			return strings.TrimSpace(v)
		}
		return ""
	}
	meta, _ := data["metadata"].(map[string]any)
	if meta == nil {
		meta = map[string]any{}
	}
	p := &CustomerProfile{
		ID:       id,
		Code:     str("customer_code"),
		Name:     str("name"),
		Email:    str("email"),
		Phone:    str("phone"),
		Address:  str("address"),
		Metadata: meta,
	}
	if v, ok := meta["sap_card_code"].(string); ok {
		p.SAPCardCode = strings.TrimSpace(v)
	}
	p.TaxID = customerTaxID(meta)
	return p
}

// ---- direct-DB client ----

// FetchCustomerProfile loads the customer fields required to create a SAP BP.
func (c *Client) FetchCustomerProfile(ctx context.Context, customerID uuid.UUID) (*CustomerProfile, error) {
	var code, name, email, phone, address string
	var metaBytes []byte
	err := c.pool.QueryRow(ctx, `
		SELECT COALESCE(customer_code, ''), COALESCE(name, ''), COALESCE(email, ''),
		       COALESCE(phone, ''), COALESCE(address, ''), COALESCE(metadata, '{}'::jsonb)
		FROM customers WHERE id = $1 LIMIT 1
	`, customerID).Scan(&code, &name, &email, &phone, &address, &metaBytes)
	if err != nil {
		return nil, fmt.Errorf("fetch customer %s: %w", customerID, err)
	}
	meta := map[string]any{}
	_ = json.Unmarshal(metaBytes, &meta)
	return profileFromMap(customerID, map[string]any{
		"customer_code": code, "name": name, "email": email, "phone": phone,
		"address": address, "metadata": meta,
	}), nil
}

// LinkCustomerSAPCard records the SAP CardCode on the Nembus customer so the
// change propagates to Cloud and POS and later documents use it.
func (c *Client) LinkCustomerSAPCard(ctx context.Context, customerID uuid.UUID, cardCode string) error {
	cardCode = strings.TrimSpace(cardCode)
	if cardCode == "" {
		return fmt.Errorf("empty SAP CardCode")
	}
	tag, err := c.pool.Exec(ctx, `
		UPDATE customers
		SET metadata = COALESCE(metadata, '{}'::jsonb) ||
		               jsonb_build_object('sap_card_code', $2::text, 'sap_bp_provisioned', true),
		    updated_at = NOW()
		WHERE id = $1
	`, customerID, cardCode)
	if err != nil {
		return fmt.Errorf("link customer %s to SAP %s: %w", customerID, cardCode, err)
	}
	if tag.RowsAffected() == 0 {
		return fmt.Errorf("customer %s not found", customerID)
	}
	return nil
}

// ---- HTTP client ----

// FetchCustomerProfile loads the customer via the Cloud API.
func (c *HTTPClient) FetchCustomerProfile(ctx context.Context, customerID uuid.UUID) (*CustomerProfile, error) {
	body, status, err := c.doJSON(ctx, http.MethodGet, fmt.Sprintf("/api/customers/%s", customerID), nil, false)
	if err != nil {
		return nil, fmt.Errorf("fetch customer %s: %w", customerID, err)
	}
	if status != http.StatusOK {
		return nil, fmt.Errorf("fetch customer %s: unexpected status %d", customerID, status)
	}
	var env struct {
		Data map[string]any `json:"data"`
	}
	if err := json.Unmarshal(body, &env); err != nil || env.Data == nil {
		return nil, fmt.Errorf("fetch customer %s: malformed response", customerID)
	}
	return profileFromMap(customerID, env.Data), nil
}

// LinkCustomerSAPCard merges sap_card_code into the customer's metadata via PUT /api/customers/:id.
func (c *HTTPClient) LinkCustomerSAPCard(ctx context.Context, customerID uuid.UUID, cardCode string) error {
	cardCode = strings.TrimSpace(cardCode)
	if cardCode == "" {
		return fmt.Errorf("empty SAP CardCode")
	}
	profile, err := c.FetchCustomerProfile(ctx, customerID)
	if err != nil {
		return err
	}
	meta := profile.Metadata
	meta["sap_card_code"] = cardCode
	meta["sap_bp_provisioned"] = true
	_, status, err := c.doJSON(ctx, http.MethodPut, fmt.Sprintf("/api/customers/%s", customerID),
		map[string]any{"metadata": meta}, false)
	if err != nil {
		return fmt.Errorf("link customer %s to SAP %s: %w", customerID, cardCode, err)
	}
	if status < 200 || status >= 300 {
		return fmt.Errorf("link customer %s to SAP %s: unexpected status %d", customerID, cardCode, status)
	}
	return nil
}
