package handler

import (
	"net/http"

	"github.com/NasTecSol/nembus-core/fiscal"
	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5/pgxpool"
)

type FiscalDispatchHandler struct {
	router *fiscal.Router
}

func NewFiscalDispatchHandler(router *fiscal.Router) *FiscalDispatchHandler {
	if router == nil {
		router = fiscal.NewRouter()
	}
	return &FiscalDispatchHandler{router: router}
}

type fiscalSubmitRequest struct {
	SubmissionID string                 `json:"submission_id"`
	Invoice      *fiscal.InvoiceContext `json:"invoice"`
}

func resolveFiscalOrgID(c *gin.Context) int32 {
	if v, exists := c.Get(string(middleware.OrgIDKey)); exists {
		switch n := v.(type) {
		case int32:
			if n > 0 {
				return n
			}
		case int:
			if n > 0 {
				return int32(n)
			}
		case int64:
			if n > 0 {
				return int32(n)
			}
		case float64:
			if n > 0 {
				return int32(n)
			}
		}
	}
	if orgID, ok := c.Request.Context().Value(middleware.OrgIDKey).(int32); ok && orgID > 0 {
		return orgID
	}
	return 0
}

func (h *FiscalDispatchHandler) ValidateConfig(c *gin.Context) {
	orgID := resolveFiscalOrgID(c)
	if orgID <= 0 {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "organization context required"})
		return
	}
	pool, ok := c.Request.Context().Value(middleware.PoolKey).(*pgxpool.Pool)
	if !ok || pool == nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "tenant pool unavailable"})
		return
	}
	regime, err := h.router.DispatchValidateConfig(c.Request.Context(), fiscal.PoolConfigRepository{Pool: pool}, orgID)
	if err != nil {
		status := http.StatusBadRequest
		switch err {
		case fiscal.ErrNotConfigured:
			status = http.StatusNotFound
		}
		c.JSON(status, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"organization_id": orgID, "fiscal_regime": regime, "valid": true})
}

func (h *FiscalDispatchHandler) CheckStatus(c *gin.Context) {
	orgID := resolveFiscalOrgID(c)
	if orgID <= 0 {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "organization context required"})
		return
	}
	pool, ok := c.Request.Context().Value(middleware.PoolKey).(*pgxpool.Pool)
	if !ok || pool == nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "tenant pool unavailable"})
		return
	}
	submissionID := c.Param("submissionId")
	resp, err := h.router.DispatchCheckStatus(c.Request.Context(), fiscal.PoolConfigRepository{Pool: pool}, orgID, submissionID)
	if err != nil {
		status := http.StatusBadRequest
		if err == fiscal.ErrNotConfigured {
			status = http.StatusNotFound
		}
		c.JSON(status, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, resp)
}
