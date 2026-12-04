package pipeline

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/NasTecSol/nembus-sap-agent/internal/nembus"
	"github.com/NasTecSol/nembus-sap-agent/internal/sap"
	"github.com/google/uuid"
)

type MasterSAPClient interface {
	CreateItem(ctx context.Context, req *sap.SAPItemUpsertRequest) (*sap.SAPItem, error)
	UpdateItem(ctx context.Context, itemCode string, req *sap.SAPItemUpsertRequest) error
	FetchBusinessPartners(ctx context.Context, cardType string, updatedSince *time.Time, top, skip int) ([]sap.SAPBusinessPartner, bool, error)
	CreateBusinessPartner(ctx context.Context, bp *sap.SAPBusinessPartner) (*sap.SAPBusinessPartner, error)
	UpdateBusinessPartner(ctx context.Context, cardCode string, bp *sap.SAPBusinessPartner) error
}

type MasterCloudClient interface {
	FetchDirtyProducts(ctx context.Context, provider string, limit int) ([]nembus.DirtyERPProduct, error)
	FetchDirtyCustomers(ctx context.Context, provider string, limit int) ([]nembus.DirtyERPCustomer, error)
	FetchCustomerForERPPush(ctx context.Context, provider, customerID string) (*nembus.DirtyERPCustomer, error)
	UpsertERPSyncState(ctx context.Context, provider string, state nembus.ERPSyncStateUpsert) error
	UpsertInboundCustomers(ctx context.Context, provider string, customers []nembus.InboundERPCustomer) (*nembus.InboundCustomersResponse, error)
}

type MasterSyncStats struct {
	ProductsPushed    int
	ProductsSkipped   int
	CustomersPushed   int
	CustomersSkipped  int
	CustomersPulled   int
	Errors            int
}

type MasterSync struct {
	provider    string
	sapClient   MasterSAPClient
	cloudClient MasterCloudClient
	dryRun      bool
	logFunc     func(domain, level, msg string)
}

func NewMasterSync(sapClient MasterSAPClient, cloudClient MasterCloudClient, dryRun bool) *MasterSync {
	return &MasterSync{
		provider:    "sap_b1",
		sapClient:   sapClient,
		cloudClient: cloudClient,
		dryRun:      dryRun,
	}
}

func (m *MasterSync) SetLogger(fn func(domain, level, msg string)) {
	m.logFunc = fn
}

func (m *MasterSync) emitLog(domain, level, msg string) {
	if m.logFunc != nil {
		m.logFunc(domain, level, msg)
	}
}

func ComputeProductPayloadHash(p nembus.DirtyERPProduct) string {
	canonical := fmt.Sprintf("%s|%s|%s|%s|%t|%t|%t|%t",
		strings.TrimSpace(p.SKU),
		strings.TrimSpace(p.Name),
		strings.TrimSpace(p.CategoryCode),
		strings.TrimSpace(p.TaxCategoryCode),
		p.IsActive,
		p.IsSellable,
		p.IsPurchasable,
		p.TrackInventory,
	)
	sum := sha256.Sum256([]byte(canonical))
	return hex.EncodeToString(sum[:])
}

func ComputeCustomerPayloadHash(code, name, email, phone, address string, creditLimit float64, isActive bool) string {
	canonical := fmt.Sprintf("%s|%s|%s|%s|%s|%.2f|%t",
		strings.TrimSpace(code),
		strings.TrimSpace(name),
		strings.ToLower(strings.TrimSpace(email)),
		strings.TrimSpace(phone),
		strings.TrimSpace(address),
		creditLimit,
		isActive,
	)
	sum := sha256.Sum256([]byte(canonical))
	return hex.EncodeToString(sum[:])
}

func boolToSAPYesNo(v bool) string {
	if v {
		return "tYES"
	}
	return "tNO"
}

func buildSAPItemRequest(p nembus.DirtyERPProduct) *sap.SAPItemUpsertRequest {
	req := &sap.SAPItemUpsertRequest{
		ItemCode:      strings.TrimSpace(p.SKU),
		ItemName:      strings.TrimSpace(p.Name),
		SalesVATGroup: strings.TrimSpace(p.TaxCategoryCode),
		InventoryItem: boolToSAPYesNo(p.TrackInventory),
		SalesItem:     boolToSAPYesNo(p.IsSellable),
		PurchaseItem:  boolToSAPYesNo(p.IsPurchasable),
		Valid:         boolToSAPYesNo(p.IsActive),
		Frozen:        boolToSAPYesNo(!p.IsActive),
	}
	if p.CategoryCode != "" {
		if grp, err := strconv.Atoi(strings.TrimSpace(p.CategoryCode)); err == nil && grp > 0 {
			req.ItemsGroupCode = &grp
		}
	}
	return req
}

func buildSAPCustomerRequest(c nembus.DirtyERPCustomer, existingCardCode string) *sap.SAPBusinessPartner {
	cardCode := strings.TrimSpace(existingCardCode)
	if cardCode == "" {
		cardCode = strings.TrimSpace(c.CustomerCode)
	}
	return &sap.SAPBusinessPartner{
		CardCode:     cardCode,
		CardName:     strings.TrimSpace(c.Name),
		CardType:     "cCustomer",
		Phone1:       strings.TrimSpace(c.Phone),
		EmailAddress: strings.TrimSpace(c.Email),
		Address:      strings.TrimSpace(c.Address),
		CreditLimit:  c.CreditLimit,
		Valid:        boolToSAPYesNo(c.IsActive),
		Frozen:       boolToSAPYesNo(!c.IsActive),
	}
}

func (m *MasterSync) SyncMasterUpstream(ctx context.Context, cloudCfg *nembus.CloudERPConfig) (*MasterSyncStats, error) {
	stats := &MasterSyncStats{}
	if cloudCfg == nil || !cloudCfg.IsEnabled {
		return stats, nil
	}
	if cloudCfg.AllowsUpstream("products") {
		if err := m.pushDirtyProducts(ctx, stats); err != nil {
			stats.Errors++
			m.emitLog("products", "ERROR", fmt.Sprintf("[MasterUpstream] products sync error: %v", err))
		}
	}
	if cloudCfg.AllowsUpstream("customers") {
		if err := m.pushDirtyCustomers(ctx, stats); err != nil {
			stats.Errors++
			m.emitLog("customers", "ERROR", fmt.Sprintf("[MasterUpstream] customers sync error: %v", err))
		}
	}
	return stats, nil
}

func (m *MasterSync) pushDirtyProducts(ctx context.Context, stats *MasterSyncStats) error {
	items, err := m.cloudClient.FetchDirtyProducts(ctx, m.provider, 100)
	if err != nil {
		return err
	}
	for _, p := range items {
		hash := ComputeProductPayloadHash(p)
		// Echo-loop guard: skip if payload hash is unchanged and already synced.
		if p.ExternalID != "" && p.PayloadHash == hash && p.SyncStatus == "synced" {
			stats.ProductsSkipped++
			continue
		}
		if m.dryRun {
			stats.ProductsSkipped++
			continue
		}

		req := buildSAPItemRequest(p)
		extID := strings.TrimSpace(p.ExternalID)
		var sapErr error
		if extID == "" {
			created, err := m.sapClient.CreateItem(ctx, req)
			if err != nil {
				sapErr = err
			} else if created != nil && created.ItemCode != "" {
				extID = created.ItemCode
			} else {
				extID = req.ItemCode
			}
		} else {
			req.ItemCode = ""
			sapErr = m.sapClient.UpdateItem(ctx, extID, req)
		}

		entityID := strconv.Itoa(int(p.ID))
		if sapErr != nil {
			stats.Errors++
			retry := p.RetryCount + 1
			var quarantine *time.Time
			status := "failed"
			if sap.IsPermanentBusinessError(sapErr) && retry >= maxPermanentRetryAttempts {
				status = "quarantined"
				q := time.Now().UTC().Add(permanentQuarantineDelay)
				quarantine = &q
			}
			_ = m.cloudClient.UpsertERPSyncState(ctx, m.provider, nembus.ERPSyncStateUpsert{
				EntityType:      "product",
				EntityID:        entityID,
				ExternalID:      extID,
				SyncStatus:      status,
				LastDirection:   "nembus_to_erp",
				RetryCount:      retry,
				QuarantineUntil: quarantine,
				LastError:       sapErr.Error(),
			})
			m.emitLog("products", "ERROR", fmt.Sprintf("[MasterUpstream] failed product SKU=%s: %v", p.SKU, sapErr))
			continue
		}

		_ = m.cloudClient.UpsertERPSyncState(ctx, m.provider, nembus.ERPSyncStateUpsert{
			EntityType:    "product",
			EntityID:      entityID,
			ExternalID:    extID,
			SyncStatus:    "synced",
			LastDirection: "nembus_to_erp",
			PayloadHash:   hash,
			RetryCount:    0,
		})
		stats.ProductsPushed++
	}
	return nil
}

func (m *MasterSync) pushDirtyCustomers(ctx context.Context, stats *MasterSyncStats) error {
	customers, err := m.cloudClient.FetchDirtyCustomers(ctx, m.provider, 100)
	if err != nil {
		return err
	}
	for _, c := range customers {
		_, pushed, err := m.pushSingleCustomer(ctx, c)
		if err != nil {
			stats.Errors++
			m.emitLog("customers", "ERROR", fmt.Sprintf("[MasterUpstream] failed customer %s (%s): %v", c.CustomerCode, c.ID, err))
			continue
		}
		if pushed {
			stats.CustomersPushed++
		} else {
			stats.CustomersSkipped++
		}
	}
	return nil
}

func (m *MasterSync) pushSingleCustomer(ctx context.Context, c nembus.DirtyERPCustomer) (string, bool, error) {
	hash := ComputeCustomerPayloadHash(c.CustomerCode, c.Name, c.Email, c.Phone, c.Address, c.CreditLimit, c.IsActive)
	if c.ExternalID != "" && c.PayloadHash == hash && c.SyncStatus == "synced" {
		return c.ExternalID, false, nil
	}
	if m.dryRun {
		return c.ExternalID, false, nil
	}

	extID := strings.TrimSpace(c.ExternalID)
	var sapErr error
	if extID == "" {
		bp := buildSAPCustomerRequest(c, "")
		created, err := m.sapClient.CreateBusinessPartner(ctx, bp)
		if err != nil {
			sapErr = err
		} else if created != nil && strings.TrimSpace(created.CardCode) != "" {
			extID = strings.TrimSpace(created.CardCode)
		} else {
			extID = bp.CardCode
		}
	} else {
		bp := buildSAPCustomerRequest(c, extID)
		bp.CardCode = ""
		bp.CardType = ""
		sapErr = m.sapClient.UpdateBusinessPartner(ctx, extID, bp)
	}

	if sapErr != nil {
		retry := c.RetryCount + 1
		var quarantine *time.Time
		status := "failed"
		if sap.IsPermanentBusinessError(sapErr) && retry >= maxPermanentRetryAttempts {
			status = "quarantined"
			q := time.Now().UTC().Add(permanentQuarantineDelay)
			quarantine = &q
		}
		_ = m.cloudClient.UpsertERPSyncState(ctx, m.provider, nembus.ERPSyncStateUpsert{
			EntityType:      "customer",
			EntityID:        c.ID,
			ExternalID:      extID,
			SyncStatus:      status,
			LastDirection:   "nembus_to_erp",
			RetryCount:      retry,
			QuarantineUntil: quarantine,
			LastError:       sapErr.Error(),
		})
		return "", false, sapErr
	}

	_ = m.cloudClient.UpsertERPSyncState(ctx, m.provider, nembus.ERPSyncStateUpsert{
		EntityType:    "customer",
		EntityID:      c.ID,
		ExternalID:    extID,
		SyncStatus:    "synced",
		LastDirection: "nembus_to_erp",
		PayloadHash:   hash,
		RetryCount:    0,
	})
	return extID, true, nil
}

// EnsureCustomerSyncedToSAP is the invoice pre-flight dependency hook: when an
// A/R Invoice references a Nembus customer that does not yet have a confirmed
// SAP CardCode, push the customer on-demand before posting the invoice.
func (m *MasterSync) EnsureCustomerSyncedToSAP(ctx context.Context, customerID uuid.UUID) (string, error) {
	if customerID == uuid.Nil {
		return "", fmt.Errorf("customerID is empty")
	}
	cust, err := m.cloudClient.FetchCustomerForERPPush(ctx, m.provider, customerID.String())
	if err != nil {
		return "", err
	}
	if strings.TrimSpace(cust.ExternalID) != "" && cust.SyncStatus == "synced" {
		return strings.TrimSpace(cust.ExternalID), nil
	}
	cardCode, _, err := m.pushSingleCustomer(ctx, *cust)
	if err != nil {
		return "", err
	}
	return cardCode, nil
}

// SyncCustomersDownstream pulls SAP B1 Customers (cCustomer) incrementally and
// upserts them into Nembus Cloud with payload hashes so they never echo back.
func (m *MasterSync) SyncCustomersDownstream(ctx context.Context, cloudCfg *nembus.CloudERPConfig, updatedSince *time.Time) (*MasterSyncStats, error) {
	stats := &MasterSyncStats{}
	if cloudCfg == nil || !cloudCfg.IsEnabled || !cloudCfg.AllowsDownstream("customers") {
		return stats, nil
	}
	const pageSize = 100
	skip := 0
	for {
		bps, hasNext, err := m.sapClient.FetchBusinessPartners(ctx, "cCustomer", updatedSince, pageSize, skip)
		if err != nil {
			stats.Errors++
			return stats, err
		}
		if len(bps) == 0 {
			break
		}
		batch := make([]nembus.InboundERPCustomer, 0, len(bps))
		for _, bp := range bps {
			code := strings.TrimSpace(bp.CardCode)
			name := strings.TrimSpace(bp.CardName)
			if code == "" || name == "" {
				continue
			}
			phone := strings.TrimSpace(bp.Phone1)
			if phone == "" {
				phone = strings.TrimSpace(bp.Cellular)
			}
			isActive := strings.ToUpper(bp.Frozen) != "TYES" && strings.ToUpper(bp.Valid) != "TNO"
			hash := ComputeCustomerPayloadHash(code, name, bp.EmailAddress, phone, bp.Address, bp.CreditLimit, isActive)
			batch = append(batch, nembus.InboundERPCustomer{
				ExternalID:   code,
				CustomerCode: code,
				Name:         name,
				Email:        strings.TrimSpace(bp.EmailAddress),
				Phone:        phone,
				Address:      strings.TrimSpace(bp.Address),
				CreditLimit:  bp.CreditLimit,
				IsActive:     isActive,
				PayloadHash:  hash,
			})
		}
		if len(batch) > 0 && !m.dryRun {
			res, err := m.cloudClient.UpsertInboundCustomers(ctx, m.provider, batch)
			if err != nil {
				stats.Errors++
				return stats, err
			}
			if res != nil {
				stats.CustomersPulled += res.Upserted
				stats.CustomersSkipped += res.Skipped
			}
		}
		if !hasNext {
			break
		}
		skip += len(bps)
	}
	return stats, nil
}
