package handler

import (
	"net/http"
	"strconv"

	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/NasTecSol/nembus-core/repository"
	"github.com/NasTecSol/nembus-core/usecase"
	"github.com/NasTecSol/nembus-core/utils"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

type SalesReturnHandler struct {
	useCase *usecase.SalesReturnUseCase
}

func NewSalesReturnHandler(uc *usecase.SalesReturnUseCase) *SalesReturnHandler {
	return &SalesReturnHandler{useCase: uc}
}

func (h *SalesReturnHandler) getRepositoryFromContext(c *gin.Context) *repository.Queries {
	repo, ok := c.Request.Context().Value(middleware.RepoKey).(*repository.Queries)
	if !ok {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "repository not found in context"})
		c.Abort()
		return nil
	}
	return repo
}

// ProcessReturn handles POST /api/pos/returns
// @Summary      Process a sales return
// @Description  Creates a return record, decrements drawer expected_balance by refund amount, and optionally returns stock
// @Tags         sales-returns
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        x-tenant-id   header    string  true   "Tenant identifier"
// @Param        Authorization header    string  true   "Bearer token"
// @Param        body          body      ProcessReturnRequest true "Return payload"
// @Success      201           {object}  SuccessResponse
// @Failure      400           {object}  ErrorResponse
// @Failure      401           {object}  ErrorResponse
// @Failure      500           {object}  ErrorResponse
// @Router       /api/pos/returns [post]
func (h *SalesReturnHandler) ProcessReturn(c *gin.Context) {
	repo := h.getRepositoryFromContext(c)
	if repo == nil {
		return
	}
	h.useCase.SetRepository(repo)

	var req ProcessReturnRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
		return
	}

	lines := make([]usecase.ProcessReturnLineInput, len(req.Lines))
	for i, l := range req.Lines {
		lines[i] = usecase.ProcessReturnLineInput{
			ProductID:        l.ProductID,
			ProductVariantID: l.ProductVariantID,
			OriginalLineID:   l.OriginalLineID,
			Quantity:         l.Quantity,
			UnitPrice:        l.UnitPrice,
			RefundAmount:     l.RefundAmount,
			ReturnToStock:    l.ReturnToStock,
			SerialNumber:     l.SerialNumber,
			BatchNumber:      l.BatchNumber,
			Condition:        l.Condition,
		}
	}
	in := usecase.ProcessReturnInput{
		StoreID:               req.StoreID,
		PosTerminalID:         req.PosTerminalID,
		TerminalCode:          req.TerminalCode,
		CashierID:             req.CashierID,
		SessionID:             req.SessionID,
		OriginalTransactionID: req.OriginalTransactionID,
		CustomerID:            req.CustomerID,
		ReturnReason:          req.ReturnReason,
		Subtotal:              req.Subtotal,
		TaxAmount:             req.TaxAmount,
		TotalRefundAmount:     req.TotalRefundAmount,
		RefundMethod:          req.RefundMethod,
		RefundReference:       req.RefundReference,
		Lines:                 lines,
	}
	if userID, ok := middleware.GetUserIDFromContext(c); ok {
		if parsed, err := strconv.ParseInt(userID, 10, 32); err == nil && parsed > 0 {
			in.RequestedByUserID = int32(parsed)
		}
	}

	// If a supervisor authorized this return, record their ID for audit
	if authUserID, exists := c.Get("authorized_by_user_id"); exists {
		if id, ok := authUserID.(int32); ok {
			in.AuthorizedByUserID = &id
		}
	}

	resp := h.useCase.ProcessSalesReturn(c.Request.Context(), in)
	c.JSON(resp.StatusCode, resp)
}

// ListUnpostedSalesReturnsForSAP handles GET /api/pos/returns/unposted
func (h *SalesReturnHandler) ListUnpostedSalesReturnsForSAP(c *gin.Context) {
	repo := h.getRepositoryFromContext(c)
	if repo == nil {
		return
	}
	h.useCase.SetRepository(repo)

	storeID := int64(1)
	if storeIDStr := c.Query("store_id"); storeIDStr != "" {
		parsed, err := strconv.ParseInt(storeIDStr, 10, 32)
		if err != nil || parsed <= 0 {
			c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid store_id", nil))
			return
		}
		storeID = parsed
	}
	limit, _ := strconv.ParseInt(c.DefaultQuery("limit", "50"), 10, 32)
	resp := h.useCase.ListUnpostedSalesReturnsForSAP(c.Request.Context(), int32(storeID), int32(limit))
	c.JSON(resp.StatusCode, resp)
}

// ListSalesReturnLinesForSAP handles GET /api/pos/returns/:id/lines
func (h *SalesReturnHandler) ListSalesReturnLinesForSAP(c *gin.Context) {
	repo := h.getRepositoryFromContext(c)
	if repo == nil {
		return
	}
	h.useCase.SetRepository(repo)

	returnID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid return id", nil))
		return
	}
	resp := h.useCase.ListSalesReturnLinesDetailedForSAP(c.Request.Context(), returnID)
	c.JSON(resp.StatusCode, resp)
}

// MarkSalesReturnSAPSynced handles POST /api/pos/returns/:id/sap-sync
func (h *SalesReturnHandler) MarkSalesReturnSAPSynced(c *gin.Context) {
	repo := h.getRepositoryFromContext(c)
	if repo == nil {
		return
	}
	h.useCase.SetRepository(repo)

	returnID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid return id", nil))
		return
	}
	var req struct {
		SAPDocEntry int `json:"sap_doc_entry"`
		SAPDocNum   int `json:"sap_doc_num"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
		return
	}
	resp := h.useCase.MarkSalesReturnSAPSynced(c.Request.Context(), returnID, req.SAPDocEntry, req.SAPDocNum)
	c.JSON(resp.StatusCode, resp)
}
