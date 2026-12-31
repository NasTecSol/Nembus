package handler

import (
	"net/http"

	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/NasTecSol/nembus-core/usecase"
	"github.com/NasTecSol/nembus-core/utils"
	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5/pgxpool"
)

type TenantPaymentMethodsHandler struct {
	defaultPool *pgxpool.Pool
}

func NewTenantPaymentMethodsHandler(pool *pgxpool.Pool) *TenantPaymentMethodsHandler {
	return &TenantPaymentMethodsHandler{defaultPool: pool}
}

func (h *TenantPaymentMethodsHandler) getPool(c *gin.Context) *pgxpool.Pool {
	if p, ok := c.Request.Context().Value(middleware.PoolKey).(*pgxpool.Pool); ok && p != nil {
		return p
	}
	return h.defaultPool
}

func (h *TenantPaymentMethodsHandler) orgID(c *gin.Context) int32 {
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
	return 1
}

func (h *TenantPaymentMethodsHandler) List(c *gin.Context) {
	uc := usecase.NewTenantPaymentMethodUseCase(h.getPool(c))
	rows, err := uc.List(c.Request.Context(), h.orgID(c))
	if err != nil {
		c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, err.Error(), nil))
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "ok", rows))
}

func (h *TenantPaymentMethodsHandler) GetByCode(c *gin.Context) {
	uc := usecase.NewTenantPaymentMethodUseCase(h.getPool(c))
	row, err := uc.GetByCode(c.Request.Context(), h.orgID(c), c.Param("code"))
	if err != nil {
		c.JSON(http.StatusNotFound, utils.NewResponse(utils.CodeNotFound, err.Error(), nil))
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "ok", row))
}

func (h *TenantPaymentMethodsHandler) Update(c *gin.Context) {
	var req usecase.TenantPaymentMethodUpdate
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
		return
	}
	uc := usecase.NewTenantPaymentMethodUseCase(h.getPool(c))
	row, err := uc.Update(c.Request.Context(), h.orgID(c), c.Param("code"), req)
	if err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "ok", row))
}
