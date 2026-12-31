package handler

import (
	"strings"
	"net/http"
	"strconv"
	"time"

	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/NasTecSol/nembus-core/repository"
	"github.com/NasTecSol/nembus-core/utils"
	"github.com/NasTecSol/nembus-core/usecase"
	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5/pgxpool"
)

type JournalEntriesHandler struct {
	useCase *usecase.JournalEntriesUseCase
}

func NewJournalEntriesHandler(uc *usecase.JournalEntriesUseCase) *JournalEntriesHandler {
	return &JournalEntriesHandler{useCase: uc}
}

func (h *JournalEntriesHandler) CreateJournalEntry(c *gin.Context) {
	var input usecase.CreateJournalEntryInput
	if err := c.ShouldBindJSON(&input); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "Invalid request body", nil))
		return
	}

	orgID, ok := parseOrgIDParam(c)
	if !ok {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "Invalid Organization ID", nil))
		return
	}
	input.OrganizationID = orgID
	pool := h.getPool(c)
	if pool == nil {
		return
	}
	repo := h.getRepo(c)
	if repo == nil {
		return
	}

	created, err := h.useCase.CreateJournalEntry(c.Request.Context(), pool, repo, input)
	if err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
		return
	}
	c.JSON(http.StatusCreated, utils.NewResponse(utils.CodeCreated, "Journal entry created", created))
}

func (h *JournalEntriesHandler) ListJournalEntries(c *gin.Context) {
	orgID, ok := parseOrgIDParam(c)
	if !ok {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "Invalid Organization ID", nil))
		return
	}
	refType := c.Query("reference_type")
	dfStr := c.Query("date_from")
	dtStr := c.Query("date_to")
	limitStr := c.DefaultQuery("limit", "50")
	offsetStr := c.DefaultQuery("offset", "0")

	limit, _ := strconv.Atoi(limitStr)
	offset, _ := strconv.Atoi(offsetStr)
	df := parseDateQuery(dfStr)
	dt := parseDateQuery(dtStr)

	repo := h.getRepo(c)
	if repo == nil {
		return
	}
	entries, err := h.useCase.ListJournalEntries(c.Request.Context(), repo, orgID, refType, df, dt, int32(limit), int32(offset))
	if err != nil {
		c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, err.Error(), nil))
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "Success", entries))
}

func (h *JournalEntriesHandler) GetJournalEntry(c *gin.Context) {
	orgID, ok := parseOrgIDParam(c)
	if !ok {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "Invalid Organization ID", nil))
		return
	}
	entryIDStr := c.Param("entryId")
	entryID, _ := strconv.ParseInt(entryIDStr, 10, 64)
	if entryID <= 0 {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "Invalid entry ID", nil))
		return
	}

	repo := h.getRepo(c)
	if repo == nil {
		return
	}
	entry, err := h.useCase.GetJournalEntry(c.Request.Context(), repo, orgID, entryID)
	if err != nil {
		c.JSON(http.StatusNotFound, utils.NewResponse(utils.CodeNotFound, err.Error(), nil))
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "Success", entry))
}

func (h *JournalEntriesHandler) GetTrialBalance(c *gin.Context) {
	orgID, ok := parseOrgIDParam(c)
	if !ok {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "Invalid Organization ID", nil))
		return
	}
	dfStr := c.Query("date_from")
	dtStr := c.Query("date_to")
	df := parseDateQuery(dfStr)
	dt := parseDateQuery(dtStr)

	repo := h.getRepo(c)
	if repo == nil {
		return
	}
	balance, err := h.useCase.GetTrialBalance(c.Request.Context(), repo, orgID, df, dt)
	if err != nil {
		c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, err.Error(), nil))
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "Success", balance))
}

// GetTrialBalanceReport is the report-namespace alias (C4-M6-TRIAL-BALANCE-NO-ENDPOINT).
// It resolves organization from tenant context/query (no :id path param) so it can be
// mounted under /api/v1/reports/trial-balance.
func (h *JournalEntriesHandler) GetTrialBalanceReport(c *gin.Context) {
	orgID := int32(0)
	if v, exists := c.Get(string(middleware.OrgIDKey)); exists {
		switch n := v.(type) {
		case int32:
			orgID = n
		case int:
			orgID = int32(n)
		case int64:
			orgID = int32(n)
		case float64:
			orgID = int32(n)
		}
	}
	if orgID <= 0 {
		if raw := strings.TrimSpace(c.Query("organization_id")); raw != "" {
			if parsed, err := strconv.ParseInt(raw, 10, 32); err == nil && parsed > 0 {
				orgID = int32(parsed)
			}
		}
	}
	if orgID <= 0 {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "organization context is required", nil))
		return
	}
	df := parseDateQuery(c.Query("date_from"))
	dt := parseDateQuery(c.Query("date_to"))
	repo := h.getRepo(c)
	if repo == nil {
		return
	}
	balance, err := h.useCase.GetTrialBalance(c.Request.Context(), repo, orgID, df, dt)
	if err != nil {
		c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, err.Error(), nil))
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "Success", balance))
}

func (h *JournalEntriesHandler) PostShiftCloseJournal(c *gin.Context) {
	var input usecase.ShiftCloseJournalInput
	if err := c.ShouldBindJSON(&input); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "Invalid request body", nil))
		return
	}

	orgID, ok := parseOrgIDParam(c)
	if !ok {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "Invalid Organization ID", nil))
		return
	}
	input.OrganizationID = orgID
	pool := h.getPool(c)
	if pool == nil {
		return
	}
	repo := h.getRepo(c)
	if repo == nil {
		return
	}

	entry, err := h.useCase.PostShiftCloseJournal(c.Request.Context(), pool, repo, input)
	if err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
		return
	}
	c.JSON(http.StatusCreated, utils.NewResponse(utils.CodeCreated, "Shift closed successfully", entry))
}

func (h *JournalEntriesHandler) getRepo(c *gin.Context) *repository.Queries {
	repo, ok := c.Request.Context().Value(middleware.RepoKey).(*repository.Queries)
	if !ok || repo == nil {
		c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, "repository not found in context", nil))
		c.Abort()
		return nil
	}
	return repo
}

func (h *JournalEntriesHandler) getPool(c *gin.Context) *pgxpool.Pool {
	pool, ok := c.Request.Context().Value(middleware.PoolKey).(*pgxpool.Pool)
	if !ok {
		c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, "Database pool not found", nil))
		return nil
	}
	return pool
}

func parseDateQuery(raw string) *time.Time {
	if raw == "" {
		return nil
	}
	t, err := time.Parse("2006-01-02", raw)
	if err != nil {
		return nil
	}
	return &t
}
