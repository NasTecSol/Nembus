package handler

import (
	"net/http"
	"strconv"
	"strings"

	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/NasTecSol/nembus-core/usecase"
	"github.com/NasTecSol/nembus-core/utils"
	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type SAPControlPlaneHandler struct {
	defaultPool *pgxpool.Pool
}

func NewSAPControlPlaneHandler(pool *pgxpool.Pool) *SAPControlPlaneHandler {
	return &SAPControlPlaneHandler{defaultPool: pool}
}

func (h *SAPControlPlaneHandler) getPool(c *gin.Context) *pgxpool.Pool {
	if p, ok := c.Request.Context().Value(middleware.PoolKey).(*pgxpool.Pool); ok && p != nil {
		return p
	}
	return h.defaultPool
}

func (h *SAPControlPlaneHandler) uc(c *gin.Context) *usecase.SAPControlPlaneUseCase {
	return usecase.NewSAPControlPlaneUseCase(h.getPool(c))
}

func (h *SAPControlPlaneHandler) orgID(c *gin.Context) int32 {
	// Tenant DB is single-tenant in most deployments; org_id=1 fallback is safe.
	// If claims carry organization_id, prefer it.
	if v, exists := c.Get(string(middleware.OrgIDKey)); exists {
		switch n := v.(type) {
		case int32:
			if n > 0 { return n }
		case int:
			if n > 0 { return int32(n) }
		case int64:
			if n > 0 { return int32(n) }
		case float64:
			if n > 0 { return int32(n) }
		}
	}
	if claimsVal, exists := c.Get(string(middleware.ClaimsKey)); exists {
		if m, ok := claimsVal.(map[string]any); ok {
			if v, ok := m["organization_id"]; ok {
				switch n := v.(type) {
				case float64:
					if n > 0 { return int32(n) }
				case int64:
					if n > 0 { return int32(n) }
				case int:
					if n > 0 { return int32(n) }
				}
			}
		}
	}
	return 1
}

func (h *SAPControlPlaneHandler) ListSyncScope(c *gin.Context) {
	rows, err := h.uc(c).ListSyncScope(c.Request.Context(), h.orgID(c))
	if err != nil {
		c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, err.Error(), nil))
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "ok", rows))
}

func (h *SAPControlPlaneHandler) UpdateSyncScope(c *gin.Context) {
	domain := strings.TrimSpace(c.Param("domain"))
	var req usecase.SAPSyncScopeUpdate
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
		return
	}
	row, err := h.uc(c).UpdateSyncScope(c.Request.Context(), h.orgID(c), domain, req)
	if err != nil {
		if err == pgx.ErrNoRows {
			c.JSON(http.StatusNotFound, utils.NewResponse(utils.CodeNotFound, "sync scope not found", nil))
			return
		}
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "ok", row))
}

func (h *SAPControlPlaneHandler) ListApprovals(c *gin.Context) {
	rows, err := h.uc(c).ListApprovals(c.Request.Context(), h.orgID(c))
	if err != nil {
		c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, err.Error(), nil))
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "ok", rows))
}

func (h *SAPControlPlaneHandler) UpdateApproval(c *gin.Context) {
	domain := strings.TrimSpace(c.Param("domain"))
	action := strings.TrimSpace(c.Param("action"))
	var req usecase.SAPApprovalUpdate
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
		return
	}
	row, err := h.uc(c).UpdateApproval(c.Request.Context(), h.orgID(c), domain, action, req)
	if err != nil {
		if err == pgx.ErrNoRows {
			c.JSON(http.StatusNotFound, utils.NewResponse(utils.CodeNotFound, "approval policy not found", nil))
			return
		}
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "ok", row))
}

func (h *SAPControlPlaneHandler) ListAgentHealth(c *gin.Context) {
	rows, err := h.uc(c).ListAgentHealth(c.Request.Context(), h.orgID(c))
	if err != nil {
		c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, err.Error(), nil))
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "ok", rows))
}

func (h *SAPControlPlaneHandler) RecordHeartbeat(c *gin.Context) {
	var req usecase.SAPHeartbeatInput
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
		return
	}
	if err := h.uc(c).RecordHeartbeat(c.Request.Context(), h.orgID(c), req); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "ok", nil))
}

func (h *SAPControlPlaneHandler) ListQuarantine(c *gin.Context) {
	status := strings.TrimSpace(c.Query("status"))
	domain := strings.TrimSpace(c.Query("domain"))
	limit, _ := strconv.ParseInt(c.DefaultQuery("limit", "50"), 10, 32)
	offset, _ := strconv.ParseInt(c.DefaultQuery("offset", "0"), 10, 32)
	rows, err := h.uc(c).ListQuarantine(c.Request.Context(), h.orgID(c), status, domain, int32(limit), int32(offset))
	if err != nil {
		c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, err.Error(), nil))
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "ok", rows))
}

func (h *SAPControlPlaneHandler) ResolveQuarantine(c *gin.Context) {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil || id <= 0 {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid id", nil))
		return
	}
	var req struct {
		Status         string `json:"status"`
		ResolutionNote string `json:"resolution_note"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
		return
	}
	var resolvedBy *int32
	if v, exists := c.Get("user_id"); exists {
		switch n := v.(type) {
		case int32:
			resolvedBy = &n
		case int:
			x := int32(n); resolvedBy = &x
		case float64:
			x := int32(n); resolvedBy = &x
		}
	}
	row, err := h.uc(c).ResolveQuarantine(c.Request.Context(), h.orgID(c), id, req.Status, req.ResolutionNote, resolvedBy)
	if err != nil {
		if err == pgx.ErrNoRows {
			c.JSON(http.StatusNotFound, utils.NewResponse(utils.CodeNotFound, "quarantine event not found", nil))
			return
		}
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "ok", row))
}

func (h *SAPControlPlaneHandler) ReconciliationSummary(c *gin.Context) {
	row, err := h.uc(c).ReconciliationSummary(c.Request.Context(), h.orgID(c))
	if err != nil {
		c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, err.Error(), nil))
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "ok", row))
}

// GetAgentSyncManifest returns the effective sync-scope manifest for sap-agent.
// Mounted under agent-auth + TenantMiddleware + RequireSAPEntitlement groups.
func (h *SAPControlPlaneHandler) GetAgentSyncManifest(c *gin.Context) {
	manifest, err := h.uc(c).GetAgentSyncManifest(c.Request.Context(), h.orgID(c))
	if err != nil {
		c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, err.Error(), nil))
		return
	}
	// Best-effort: mark pairing as seen when agent identity headers are present.
	agentID := strings.TrimSpace(c.GetHeader("X-SAP-Agent-ID"))
	if agentID == "" {
		agentID = strings.TrimSpace(c.GetHeader("X-Agent-ID"))
	}
	if agentID != "" {
		pool := h.getPool(c)
		_, _ = pool.Exec(c.Request.Context(),
			`UPDATE sap_agent_pairings SET last_seen_at=CURRENT_TIMESTAMP, last_manifest_at=CURRENT_TIMESTAMP, updated_at=CURRENT_TIMESTAMP WHERE organization_id=$1 AND agent_id=$2`,
			h.orgID(c), agentID)
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "ok", manifest))
}
