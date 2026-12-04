package nembus

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
)

type CloudERPStoreMapping struct {
	ID                        int32             `json:"id"`
	StoreID                   int32             `json:"store_id"`
	StoreCode                 string            `json:"store_code,omitempty"`
	StoreName                 string            `json:"store_name,omitempty"`
	IsSyncEnabled             bool              `json:"is_sync_enabled"`
	ExternalWarehouseCode     string            `json:"external_warehouse_code"`
	ExternalBranchID          *int32            `json:"external_branch_id,omitempty"`
	DefaultCustomerCode       string            `json:"default_customer_code,omitempty"`
	DefaultSalesPriceListID   *int32            `json:"default_sales_price_list_id,omitempty"`
	DefaultSalesPriceListCode string            `json:"default_sales_price_list_code,omitempty"`
	InvoiceSeries             *int32            `json:"invoice_series,omitempty"`
	CreditMemoSeries          *int32            `json:"credit_memo_series,omitempty"`
	PaymentSeries             *int32            `json:"payment_series,omitempty"`
	CashAccount               string            `json:"cash_account,omitempty"`
	CardAccount               string            `json:"card_account,omitempty"`
	BankTransferAccount       string            `json:"bank_transfer_account,omitempty"`
	CreditCardCode            *int32            `json:"credit_card_code,omitempty"`
	PaymentMethodCode         *int32            `json:"payment_method_code,omitempty"`
	PaymentAccounts           map[string]string `json:"payment_accounts,omitempty"`
	Metadata                  map[string]any    `json:"metadata,omitempty"`
}

type CloudERPDomainPolicy struct {
	Domain         string         `json:"domain"`
	Direction      string         `json:"direction"`
	ConflictPolicy string         `json:"conflict_policy"`
	Options        map[string]any `json:"options,omitempty"`
}

type CloudERPConfig struct {
	IntegrationID             int32                           `json:"integration_id"`
	OrganizationID            int32                           `json:"organization_id"`
	Provider                  string                          `json:"provider"`
	IsEnabled                 bool                            `json:"is_enabled"`
	ConfigVersion             int64                           `json:"config_version"`
	DownstreamIntervalSec     int32                           `json:"downstream_interval_sec"`
	UpstreamIntervalSec       int32                           `json:"upstream_interval_sec"`
	ReconciliationIntervalSec int32                           `json:"reconciliation_interval_sec"`
	DefaultSettings           map[string]any                  `json:"default_settings,omitempty"`
	StoreMappings             []CloudERPStoreMapping          `json:"store_mappings"`
	DomainPolicies            map[string]CloudERPDomainPolicy `json:"domain_policies"`
}

func (c *CloudERPConfig) AllowsDownstream(domain string) bool {
	if c == nil || !c.IsEnabled {
		return true // Legacy fallback when Cloud ERP config is not configured yet
	}
	p, ok := c.DomainPolicies[strings.ToLower(strings.TrimSpace(domain))]
	if !ok {
		return true
	}
	return p.Direction == "erp_to_nembus" || p.Direction == "bidirectional"
}

func (c *CloudERPConfig) AllowsUpstream(domain string) bool {
	if c == nil || !c.IsEnabled {
		return true
	}
	p, ok := c.DomainPolicies[strings.ToLower(strings.TrimSpace(domain))]
	if !ok {
		return true
	}
	return p.Direction == "nembus_to_erp" || p.Direction == "bidirectional"
}

func (c *CloudERPConfig) EnabledStores() []CloudERPStoreMapping {
	if c == nil {
		return nil
	}
	var out []CloudERPStoreMapping
	for _, s := range c.StoreMappings {
		if s.IsSyncEnabled && s.StoreID > 0 {
			out = append(out, s)
		}
	}
	return out
}

// ParseSAPPriceListNum extracts the numeric SAP OPLN.ListNum from a Nembus price list code like "PL-2".
func ParseSAPPriceListNum(code string) int32 {
	code = strings.TrimSpace(code)
	if strings.HasPrefix(strings.ToUpper(code), "PL-") {
		if n, err := strconv.Atoi(strings.TrimSpace(code[3:])); err == nil && n > 0 {
			return int32(n)
		}
	}
	return 0
}

// FetchCloudERPConfig polls GET /api/erp/integrations/:provider/config with ETag (If-None-Match).
// On 200 OK it updates the local SQLite cache; on 304 Not Modified or transient network failure
// it serves the cached CloudERPConfig from SQLite for offline resilience.
func (c *HTTPClient) FetchCloudERPConfig(ctx context.Context, provider string) (*CloudERPConfig, bool, error) {
	provider = strings.ToLower(strings.TrimSpace(provider))
	if provider == "" {
		provider = "sap_b1"
	}

	var cachedVer int64
	var cachedCfg *CloudERPConfig
	if c.sqlite != nil {
		if ver, raw, err := c.sqlite.LoadCachedCloudERPConfig(ctx, provider); err == nil && raw != "" {
			var parsed CloudERPConfig
			if json.Unmarshal([]byte(raw), &parsed) == nil {
				cachedVer = ver
				cachedCfg = &parsed
			}
		} else if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return nil, false, err
		}
	}

	token, err := c.resolveToken(ctx, false)
	if err != nil {
		if cachedCfg != nil {
			return cachedCfg, true, nil
		}
		return nil, false, err
	}

	reqURL := fmt.Sprintf("%s/api/erp/integrations/%s/config?organization_id=%d",
		strings.TrimRight(c.baseURL(), "/"), provider, c.organizationID())
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, reqURL, nil)
	if err != nil {
		return cachedCfg, cachedCfg != nil, err
	}
	req.Header.Set("Accept", "application/json")
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	if tenant := c.tenantHeader(); tenant != "" {
		req.Header.Set("X-Tenant-ID", tenant)
	}
	if cachedVer > 0 {
		req.Header.Set("If-None-Match", fmt.Sprintf(`"%d"`, cachedVer))
	}

	resp, err := c.httpClient.Do(req)
	if err != nil {
		if cachedCfg != nil {
			return cachedCfg, true, nil
		}
		return nil, false, err
	}
	defer resp.Body.Close()

	if resp.StatusCode == http.StatusNotModified && cachedCfg != nil {
		return cachedCfg, true, nil
	}
	if resp.StatusCode != http.StatusOK {
		if cachedCfg != nil {
			return cachedCfg, true, nil
		}
		return nil, false, fmt.Errorf("fetch cloud erp config failed with HTTP %d", resp.StatusCode)
	}

	body, err := io.ReadAll(resp.Body)
	if err != nil {
		if cachedCfg != nil {
			return cachedCfg, true, nil
		}
		return nil, false, err
	}

	var env struct {
		Data CloudERPConfig `json:"data"`
	}
	if err := json.Unmarshal(body, &env); err != nil {
		return cachedCfg, cachedCfg != nil, err
	}

	if c.sqlite != nil && env.Data.ConfigVersion > 0 {
		if raw, mErr := json.Marshal(env.Data); mErr == nil {
			_ = c.sqlite.SaveCachedCloudERPConfig(ctx, provider, env.Data.ConfigVersion, string(raw))
		}
	}
	return &env.Data, false, nil
}
