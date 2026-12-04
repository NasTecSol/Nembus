package usecase

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"

	"github.com/NasTecSol/nembus-core/repository"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

// Valid ERP domains and directions matching the 92_erp_integrations.sql CHECK constraints.
var AllERPDomains = []string{
	"products",
	"price_lists",
	"customers",
	"vendors",
	"stock",
	"pos_invoices",
	"sales_orders",
	"sales_returns",
	"purchase_orders",
	"goods_receipts",
}

const (
	ERPDirectionDisabled      = "disabled"
	ERPDirectionERPToNembus   = "erp_to_nembus"
	ERPDirectionNembusToERP   = "nembus_to_erp"
	ERPDirectionBidirectional = "bidirectional"
)

type ERPStoreMappingDTO struct {
	ID                       int32             `json:"id"`
	StoreID                  int32             `json:"store_id"`
	StoreCode                string            `json:"store_code,omitempty"`
	StoreName                string            `json:"store_name,omitempty"`
	IsSyncEnabled            bool              `json:"is_sync_enabled"`
	ExternalWarehouseCode    string            `json:"external_warehouse_code"`
	ExternalBranchID         *int32            `json:"external_branch_id,omitempty"`
	DefaultCustomerCode      string            `json:"default_customer_code,omitempty"`
	DefaultSalesPriceListID  *int32            `json:"default_sales_price_list_id,omitempty"`
	DefaultSalesPriceListCode string           `json:"default_sales_price_list_code,omitempty"`
	InvoiceSeries            *int32            `json:"invoice_series,omitempty"`
	CreditMemoSeries         *int32            `json:"credit_memo_series,omitempty"`
	PaymentSeries            *int32            `json:"payment_series,omitempty"`
	CashAccount              string            `json:"cash_account,omitempty"`
	CardAccount              string            `json:"card_account,omitempty"`
	BankTransferAccount      string            `json:"bank_transfer_account,omitempty"`
	CreditCardCode           *int32            `json:"credit_card_code,omitempty"`
	PaymentMethodCode        *int32            `json:"payment_method_code,omitempty"`
	PaymentAccounts          map[string]string `json:"payment_accounts,omitempty"`
	Metadata                 map[string]any    `json:"metadata,omitempty"`
}

type ERPDomainPolicyDTO struct {
	Domain         string         `json:"domain"`
	Direction      string         `json:"direction"`
	ConflictPolicy string         `json:"conflict_policy"`
	Options        map[string]any `json:"options,omitempty"`
}

type ERPIntegrationConfigDTO struct {
	IntegrationID             int32                         `json:"integration_id"`
	OrganizationID            int32                         `json:"organization_id"`
	Provider                  string                        `json:"provider"`
	IsEnabled                 bool                          `json:"is_enabled"`
	ConfigVersion             int64                         `json:"config_version"`
	DownstreamIntervalSec     int32                         `json:"downstream_interval_sec"`
	UpstreamIntervalSec       int32                         `json:"upstream_interval_sec"`
	ReconciliationIntervalSec int32                         `json:"reconciliation_interval_sec"`
	DefaultSettings           map[string]any                `json:"default_settings,omitempty"`
	StoreMappings             []ERPStoreMappingDTO          `json:"store_mappings"`
	DomainPolicies            map[string]ERPDomainPolicyDTO `json:"domain_policies"`
}

type UpsertERPIntegrationInput struct {
	OrganizationID            int32          `json:"organization_id"`
	Provider                  string         `json:"provider"`
	IsEnabled                 bool           `json:"is_enabled"`
	DownstreamIntervalSec     int32          `json:"downstream_interval_sec"`
	UpstreamIntervalSec       int32          `json:"upstream_interval_sec"`
	ReconciliationIntervalSec int32          `json:"reconciliation_interval_sec"`
	DefaultSettings           map[string]any `json:"default_settings,omitempty"`
}

type ERPIntegrationUseCase struct{}

func NewERPIntegrationUseCase() *ERPIntegrationUseCase {
	return &ERPIntegrationUseCase{}
}

func defaultDomainPolicies() map[string]ERPDomainPolicyDTO {
	defaults := map[string]string{
		"products":        ERPDirectionBidirectional,
		"price_lists":     ERPDirectionERPToNembus,
		"customers":       ERPDirectionBidirectional,
		"vendors":         ERPDirectionERPToNembus,
		"stock":           ERPDirectionERPToNembus,
		"pos_invoices":    ERPDirectionNembusToERP,
		"sales_orders":    ERPDirectionNembusToERP,
		"sales_returns":   ERPDirectionNembusToERP,
		"purchase_orders": ERPDirectionBidirectional,
		"goods_receipts":  ERPDirectionBidirectional,
	}
	out := make(map[string]ERPDomainPolicyDTO, len(defaults))
	for d, dir := range defaults {
		out[d] = ERPDomainPolicyDTO{
			Domain:         d,
			Direction:      dir,
			ConflictPolicy: "erp_wins",
		}
	}
	return out
}

func normalizeProvider(provider string) string {
	p := strings.ToLower(strings.TrimSpace(provider))
	if p == "" {
		return "sap_b1"
	}
	return p
}

func (uc *ERPIntegrationUseCase) GetEffectiveConfig(ctx context.Context, repo *repository.Queries, orgID int32, provider string) (*ERPIntegrationConfigDTO, error) {
	if orgID <= 0 {
		orgID = 1
	}
	provider = normalizeProvider(provider)

	integ, err := repo.GetERPIntegration(ctx, repository.GetERPIntegrationParams{
		OrganizationID: orgID,
		Provider:       provider,
	})
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return &ERPIntegrationConfigDTO{
				OrganizationID:            orgID,
				Provider:                  provider,
				IsEnabled:                 false,
				ConfigVersion:             0,
				DownstreamIntervalSec:     300,
				UpstreamIntervalSec:       60,
				ReconciliationIntervalSec: 3600,
				DefaultSettings:           map[string]any{},
				StoreMappings:             []ERPStoreMappingDTO{},
				DomainPolicies:            defaultDomainPolicies(),
			}, nil
		}
		return nil, fmt.Errorf("load erp integration: %w", err)
	}

	var defSettings map[string]any
	if len(integ.DefaultSettings) > 0 {
		_ = json.Unmarshal(integ.DefaultSettings, &defSettings)
	}
	if defSettings == nil {
		defSettings = map[string]any{}
	}

	storeRows, err := repo.ListERPStoreMappings(ctx, integ.ID)
	if err != nil {
		return nil, fmt.Errorf("list erp store mappings: %w", err)
	}
	stores := make([]ERPStoreMappingDTO, 0, len(storeRows))
	for _, r := range storeRows {
		dto := ERPStoreMappingDTO{
			ID:                        r.ID,
			StoreID:                   r.StoreID,
			StoreCode:                 r.StoreCode,
			StoreName:                 r.StoreName,
			IsSyncEnabled:             r.IsSyncEnabled,
			ExternalWarehouseCode:     r.ExternalWarehouseCode,
			DefaultCustomerCode:       r.DefaultCustomerCode.String,
			DefaultSalesPriceListCode: r.DefaultSalesPriceListCode,
			CashAccount:               r.CashAccount.String,
			CardAccount:               r.CardAccount.String,
			BankTransferAccount:       r.BankTransferAccount.String,
		}
		if r.ExternalBranchID.Valid {
			v := r.ExternalBranchID.Int32
			dto.ExternalBranchID = &v
		}
		if r.DefaultSalesPriceListID.Valid {
			v := r.DefaultSalesPriceListID.Int32
			dto.DefaultSalesPriceListID = &v
		}
		if r.InvoiceSeries.Valid {
			v := r.InvoiceSeries.Int32
			dto.InvoiceSeries = &v
		}
		if r.CreditMemoSeries.Valid {
			v := r.CreditMemoSeries.Int32
			dto.CreditMemoSeries = &v
		}
		if r.PaymentSeries.Valid {
			v := r.PaymentSeries.Int32
			dto.PaymentSeries = &v
		}
		if r.CreditCardCode.Valid {
			v := r.CreditCardCode.Int32
			dto.CreditCardCode = &v
		}
		if r.PaymentMethodCode.Valid {
			v := r.PaymentMethodCode.Int32
			dto.PaymentMethodCode = &v
		}
		if len(r.PaymentAccounts) > 0 {
			_ = json.Unmarshal(r.PaymentAccounts, &dto.PaymentAccounts)
		}
		if len(r.Metadata) > 0 {
			_ = json.Unmarshal(r.Metadata, &dto.Metadata)
		}
		stores = append(stores, dto)
	}

	policies := defaultDomainPolicies()
	policyRows, err := repo.ListERPDomainPolicies(ctx, integ.ID)
	if err != nil {
		return nil, fmt.Errorf("list erp domain policies: %w", err)
	}
	for _, p := range policyRows {
		var opts map[string]any
		if len(p.Options) > 0 {
			_ = json.Unmarshal(p.Options, &opts)
		}
		policies[p.Domain] = ERPDomainPolicyDTO{
			Domain:         p.Domain,
			Direction:      p.Direction,
			ConflictPolicy: p.ConflictPolicy,
			Options:        opts,
		}
	}

	return &ERPIntegrationConfigDTO{
		IntegrationID:             integ.ID,
		OrganizationID:            integ.OrganizationID,
		Provider:                  integ.Provider,
		IsEnabled:                 integ.IsEnabled,
		ConfigVersion:             integ.ConfigVersion,
		DownstreamIntervalSec:     integ.DownstreamIntervalSec,
		UpstreamIntervalSec:       integ.UpstreamIntervalSec,
		ReconciliationIntervalSec: integ.ReconciliationIntervalSec,
		DefaultSettings:           defSettings,
		StoreMappings:             stores,
		DomainPolicies:            policies,
	}, nil
}

func (uc *ERPIntegrationUseCase) UpsertIntegration(ctx context.Context, repo *repository.Queries, in UpsertERPIntegrationInput) (*ERPIntegrationConfigDTO, error) {
	if in.OrganizationID <= 0 {
		in.OrganizationID = 1
	}
	in.Provider = normalizeProvider(in.Provider)
	if in.DownstreamIntervalSec <= 0 {
		in.DownstreamIntervalSec = 300
	}
	if in.UpstreamIntervalSec <= 0 {
		in.UpstreamIntervalSec = 60
	}
	if in.ReconciliationIntervalSec <= 0 {
		in.ReconciliationIntervalSec = 3600
	}
	settingsBytes := []byte("{}")
	if in.DefaultSettings != nil {
		if b, err := json.Marshal(in.DefaultSettings); err == nil {
			settingsBytes = b
		}
	}

	_, err := repo.UpsertERPIntegration(ctx, repository.UpsertERPIntegrationParams{
		OrganizationID:            in.OrganizationID,
		Provider:                  in.Provider,
		IsEnabled:                 in.IsEnabled,
		DownstreamIntervalSec:     in.DownstreamIntervalSec,
		UpstreamIntervalSec:       in.UpstreamIntervalSec,
		ReconciliationIntervalSec: in.ReconciliationIntervalSec,
		DefaultSettings:           settingsBytes,
	})
	if err != nil {
		return nil, fmt.Errorf("upsert erp integration: %w", err)
	}
	return uc.GetEffectiveConfig(ctx, repo, in.OrganizationID, in.Provider)
}

func (uc *ERPIntegrationUseCase) ensureIntegration(ctx context.Context, repo *repository.Queries, orgID int32, provider string) (repository.ErpIntegration, error) {
	if orgID <= 0 {
		orgID = 1
	}
	provider = normalizeProvider(provider)
	integ, err := repo.GetERPIntegration(ctx, repository.GetERPIntegrationParams{
		OrganizationID: orgID,
		Provider:       provider,
	})
	if err == nil {
		return integ, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return repository.ErpIntegration{}, err
	}
	return repo.UpsertERPIntegration(ctx, repository.UpsertERPIntegrationParams{
		OrganizationID:            orgID,
		Provider:                  provider,
		IsEnabled:                 true,
		DownstreamIntervalSec:     300,
		UpstreamIntervalSec:       60,
		ReconciliationIntervalSec: 3600,
		DefaultSettings:           []byte("{}"),
	})
}

func (uc *ERPIntegrationUseCase) UpsertStoreMapping(ctx context.Context, repo *repository.Queries, orgID int32, provider string, storeID int32, in ERPStoreMappingDTO) (*ERPIntegrationConfigDTO, error) {
	if storeID <= 0 {
		return nil, fmt.Errorf("store_id must be positive")
	}
	if strings.TrimSpace(in.ExternalWarehouseCode) == "" {
		return nil, fmt.Errorf("external_warehouse_code is required")
	}
	integ, err := uc.ensureIntegration(ctx, repo, orgID, provider)
	if err != nil {
		return nil, err
	}

	payAcctBytes := []byte("{}")
	if in.PaymentAccounts != nil {
		if b, err := json.Marshal(in.PaymentAccounts); err == nil {
			payAcctBytes = b
		}
	}
	metaBytes := []byte("{}")
	if in.Metadata != nil {
		if b, err := json.Marshal(in.Metadata); err == nil {
			metaBytes = b
		}
	}

	_, err = repo.UpsertERPStoreMapping(ctx, repository.UpsertERPStoreMappingParams{
		ErpIntegrationID:      integ.ID,
		StoreID:               storeID,
		IsSyncEnabled:         in.IsSyncEnabled,
		ExternalWarehouseCode: strings.TrimSpace(in.ExternalWarehouseCode),
		ExternalBranchID:      optInt32(in.ExternalBranchID),
		DefaultCustomerCode:   optText(in.DefaultCustomerCode),
		InvoiceSeries:         optInt32(in.InvoiceSeries),
		CreditMemoSeries:      optInt32(in.CreditMemoSeries),
		PaymentSeries:         optInt32(in.PaymentSeries),
		CashAccount:           optText(in.CashAccount),
		CardAccount:           optText(in.CardAccount),
		BankTransferAccount:   optText(in.BankTransferAccount),
		CreditCardCode:        optInt32(in.CreditCardCode),
		PaymentMethodCode:     optInt32(in.PaymentMethodCode),
		PaymentAccounts:       payAcctBytes,
		Metadata:              metaBytes,
	})
	if err != nil {
		return nil, fmt.Errorf("upsert erp store mapping: %w", err)
	}
	_, _ = repo.BumpERPIntegrationVersion(ctx, integ.ID)
	return uc.GetEffectiveConfig(ctx, repo, integ.OrganizationID, integ.Provider)
}

func (uc *ERPIntegrationUseCase) UpsertDomainPolicies(ctx context.Context, repo *repository.Queries, orgID int32, provider string, policies []ERPDomainPolicyDTO) (*ERPIntegrationConfigDTO, error) {
	integ, err := uc.ensureIntegration(ctx, repo, orgID, provider)
	if err != nil {
		return nil, err
	}
	for _, p := range policies {
		domain := strings.ToLower(strings.TrimSpace(p.Domain))
		direction := strings.ToLower(strings.TrimSpace(p.Direction))
		conflict := strings.ToLower(strings.TrimSpace(p.ConflictPolicy))
		if conflict == "" {
			conflict = "erp_wins"
		}
		optsBytes := []byte("{}")
		if p.Options != nil {
			if b, err := json.Marshal(p.Options); err == nil {
				optsBytes = b
			}
		}
		if _, err := repo.UpsertERPDomainPolicy(ctx, repository.UpsertERPDomainPolicyParams{
			ErpIntegrationID: integ.ID,
			Domain:           domain,
			Direction:        direction,
			ConflictPolicy:   conflict,
			Options:          optsBytes,
		}); err != nil {
			return nil, fmt.Errorf("upsert erp domain policy %q: %w", domain, err)
		}
	}
	_, _ = repo.BumpERPIntegrationVersion(ctx, integ.ID)
	return uc.GetEffectiveConfig(ctx, repo, integ.OrganizationID, integ.Provider)
}

func optInt32(v *int32) pgtype.Int4 {
	if v == nil {
		return pgtype.Int4{}
	}
	return pgtype.Int4{Int32: *v, Valid: true}
}

func optText(v string) pgtype.Text {
	trimmed := strings.TrimSpace(v)
	if trimmed == "" {
		return pgtype.Text{}
	}
	return pgtype.Text{String: trimmed, Valid: true}
}
