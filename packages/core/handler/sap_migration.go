package handler

import (
	"compress/gzip"
	"encoding/json"
	"io"
	"log"
	"net/http"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/NasTecSol/nembus-core/middleware/manager"
	"github.com/NasTecSol/nembus-core/usecase"
	"github.com/NasTecSol/nembus-sap/contracts"
)

type SAPMigrationHandler struct {
	defaultUC     *usecase.SAPMigrationUseCase
	tenantManager *manager.Manager
	masterPool    *pgxpool.Pool
}

func NewSAPMigrationHandler(uc *usecase.SAPMigrationUseCase, tm *manager.Manager, defaultPool *pgxpool.Pool) *SAPMigrationHandler {
	return &SAPMigrationHandler{
		defaultUC:     uc,
		tenantManager: tm,
		masterPool:    defaultPool,
	}
}

func (h *SAPMigrationHandler) StockConfirmationTargets(c *gin.Context) {
	org, err := strconv.Atoi(c.GetHeader("x-organization-id"))
	if err != nil || org <= 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "organization id required"})
		return
	}
	pool := h.masterPool
	if slug := strings.TrimSpace(c.GetHeader("x-tenant-slug")); slug != "" && h.tenantManager != nil {
		pool, err = h.tenantManager.GetPool(c.Request.Context(), slug)
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "tenant unavailable"})
			return
		}
	}
	if pool == nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "database unavailable"})
		return
	}
	rows, err := pool.Query(c.Request.Context(), `
		WITH targets AS (
		SELECT e.source_type,e.source_id::text source_id,d.doc_entry,COALESCE(v.variant_sku,p.sku) sku,s.code,
			sum(e.deducted_quantity+e.settled_quantity)::float8 quantity
		FROM stock_sale_effects e
		JOIN stores s ON s.id=e.store_id JOIN products p ON p.id=e.product_id AND p.organization_id=s.organization_id
		LEFT JOIN product_variants v ON v.id=e.product_variant_id AND v.product_id=p.id
		JOIN LATERAL (
			SELECT t.metadata->>'sap_doc_entry' doc_entry FROM pos_transactions t
			WHERE e.source_type='pos_transaction' AND t.id=e.source_id AND t.store_id=s.id AND t.metadata->>'sap_sync_state'='synced'
			UNION ALL
			SELECT o.metadata->>'sap_doc_entry' FROM sales_orders_v2 o
			WHERE e.source_type='sales_order_v2' AND o.id=e.source_id AND o.store_id=s.id
			AND o.organization_id=s.organization_id AND o.metadata->>'sap_sync_state'='synced'
		) d ON d.doc_entry ~ '^[0-9]+$'
		WHERE s.organization_id=$1
		GROUP BY e.source_type,e.source_id,d.doc_entry,COALESCE(v.variant_sku,p.sku),s.code
		HAVING sum(e.deducted_quantity+e.settled_quantity)>sum(e.sap_confirmed_quantity)
		   AND bool_and(e.quantity=e.deducted_quantity+e.settled_quantity+e.cancelled_quantity)
		UNION ALL
		SELECT 'sales_return',h.id::text,h.metadata->>'sap_doc_entry',COALESCE(v.variant_sku,p.sku),s.code,
			sum(r.restored_quantity)::float8
		FROM stock_return_effects r JOIN sales_return_lines l ON l.id=r.return_line_id
		JOIN sales_returns h ON h.id=l.return_id JOIN stock_sale_effects e ON e.id=r.sale_effect_id
		JOIN stores s ON s.id=e.store_id AND s.id=h.store_id
		JOIN products p ON p.id=e.product_id AND p.organization_id=s.organization_id
		LEFT JOIN product_variants v ON v.id=e.product_variant_id AND v.product_id=p.id
		WHERE s.organization_id=$1 AND h.metadata->>'sap_sync_state'='synced'
			AND h.metadata->>'sap_doc_entry' ~ '^[0-9]+$'
		GROUP BY h.id,COALESCE(v.variant_sku,p.sku),s.code
		HAVING sum(r.restored_quantity)>sum(r.sap_confirmed_quantity)
		) SELECT * FROM targets ORDER BY source_id,sku`, org)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	defer rows.Close()
	targets := make([]contracts.SAPStockConfirmationTarget, 0)
	for rows.Next() {
		var t contracts.SAPStockConfirmationTarget
		if err := rows.Scan(&t.SourceType, &t.SourceID, &t.DocEntry, &t.ProductSKU, &t.StoreCode, &t.Quantity); err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
			return
		}
		targets = append(targets, t)
	}
	if err := rows.Err(); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, targets)
}

func (h *SAPMigrationHandler) IngestBatch(c *gin.Context) {
	var reader io.Reader = c.Request.Body

	// Handle Gzip Content-Encoding if sent by agent
	if c.GetHeader("Content-Encoding") == "gzip" {
		gz, err := gzip.NewReader(c.Request.Body)
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid gzip payload: " + err.Error()})
			return
		}
		defer gz.Close()
		reader = gz
	}

	bodyBytes, err := io.ReadAll(reader)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "failed to read payload: " + err.Error()})
		return
	}

	var payload contracts.MigrationBatchPayload
	if err := json.Unmarshal(bodyBytes, &payload); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "failed to parse batch JSON: " + err.Error()})
		return
	}

	// 1. Resolve Tenant Slug from headers or query
	slug := strings.TrimSpace(c.GetHeader("x-tenant-slug"))
	if slug == "" {
		slug = strings.TrimSpace(c.GetHeader("X-Tenant-Slug"))
	}
	if slug == "" {
		slug = strings.TrimSpace(c.Query("tenant"))
	}
	if slug == "" {
		headerTenant := strings.TrimSpace(c.GetHeader("x-tenant-id"))
		if headerTenant != "" {
			if _, err := strconv.Atoi(headerTenant); err != nil {
				slug = headerTenant
			}
		}
	}

	// 2. Select appropriate UseCase (tenant pool if slug resolved, otherwise default)
	targetUC := h.defaultUC
	if slug != "" && h.tenantManager != nil {
		pool, err := h.tenantManager.GetPool(c.Request.Context(), slug)
		if err == nil && pool != nil {
			targetUC = usecase.NewSAPMigrationUseCase(pool)
		} else {
			log.Printf("[SAPMigrationHandler] Warning: failed to resolve pool for tenant '%s': %v. Falling back to default pool.", slug, err)
		}
	}

	// 3. Extract Organization ID
	orgID := 1
	if headerOrg := c.GetHeader("x-organization-id"); headerOrg != "" {
		if id, err := strconv.Atoi(headerOrg); err == nil && id > 0 {
			orgID = id
		}
	} else if headerTenant := c.GetHeader("x-tenant-id"); headerTenant != "" {
		if id, err := strconv.Atoi(headerTenant); err == nil && id > 0 {
			orgID = id
		}
	}
	if payload.OrganizationID > 0 {
		orgID = payload.OrganizationID
	}

	resp, err := targetUC.IngestBatch(c.Request.Context(), orgID, &payload)
	if err != nil {
		log.Printf("[SAPMigrationHandler] IngestBatch ERROR: domain=%s batch_id=%s err=%v", payload.Domain, payload.BatchID, err)
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}

	c.JSON(http.StatusOK, resp)
}
