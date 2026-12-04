package router

import (
	"github.com/NasTecSol/nembus-core/handler"
	"github.com/gin-gonic/gin"
)

// RegisterERPIntegrationRoutes registers provider-agnostic Cloud ERP configuration endpoints.
func RegisterERPIntegrationRoutes(rg *gin.RouterGroup, h *handler.ERPIntegrationHandler) {
	erp := rg.Group("/erp/integrations/:provider")
	{
		erp.GET("/config", h.GetConfig)
		erp.PUT("", h.UpsertIntegration)
		erp.PUT("/stores/:store_id", h.UpsertStoreMapping)
		erp.PUT("/domains", h.UpsertDomainPolicies)
		erp.GET("/dirty/:entity_type", h.ListDirtyEntities)
		erp.GET("/customers/:customer_id", h.GetCustomerForPush)
		erp.POST("/sync-state", h.UpsertSyncState)
		erp.POST("/customers/inbound", h.UpsertInboundCustomers)
		erp.POST("/vendors/inbound", h.UpsertInboundVendors)
		erp.POST("/stock/inbound", h.UpsertInboundStoreStock)
		erp.POST("/purchase-orders/inbound", h.UpsertInboundPurchaseOrders)
		erp.POST("/goods-receipts/inbound", h.UpsertInboundGoodsReceipts)
	}
}
