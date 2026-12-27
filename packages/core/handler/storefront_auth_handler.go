package handler

import (
	"net/http"
	"strconv"

	"github.com/gin-gonic/gin"
	"github.com/NasTecSol/nembus-core/usecase"
	"github.com/NasTecSol/nembus-core/utils"
)

// StorefrontAuthHandler handles /api/storefront/v1/auth/* endpoints.
type StorefrontAuthHandler struct {
	useCase *usecase.StorefrontAuthUsecase
}

// NewStorefrontAuthHandler creates a new storefront auth handler.
func NewStorefrontAuthHandler(uc *usecase.StorefrontAuthUsecase) *StorefrontAuthHandler {
	return &StorefrontAuthHandler{useCase: uc}
}

// UseCase exposes the underlying usecase so auxiliary route handlers can share it.
func (h *StorefrontAuthHandler) UseCase() *usecase.StorefrontAuthUsecase {
	return h.useCase
}

// RegisterStorefrontAuthRoutes registers the storefront auth routes.
func RegisterStorefrontAuthRoutes(r *gin.RouterGroup, uc *usecase.StorefrontAuthUsecase) {
	h := NewStorefrontAuthHandler(uc)
	auth := r.Group("/auth")
	{
		auth.POST("/otp/request", h.OTPRequest)
		auth.POST("/otp/verify", h.OTPVerify)
		auth.POST("/refresh", h.RefreshSession)
		auth.POST("/logout", h.Logout)
		auth.GET("/me", h.Me)
	}
}

// OTPRequest handles POST /api/storefront/v1/auth/otp/request
// @Summary      Request WhatsApp OTP
// @Description  Send a WhatsApp OTP challenge synchronously via Meta AUTHENTICATION template.
// @Tags         storefront auth
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        organization_id query int true "Organization ID"
// @Param        phone_e164 query string true "Customer phone in E.164 format"
// @Param        ip_address query string false "Client IP address"
// @Success      200 {object} handler.AuthResponse
// @Failure      400 {object} handler.ErrorResponse
// @Failure      401 {object} handler.ErrorResponse
// @Failure      429 {object} handler.ErrorResponse
// @Router       /api/storefront/v1/auth/otp/request [post]
func (h *StorefrontAuthHandler) OTPRequest(c *gin.Context) {
	orgIDStr := c.Query("organization_id")
	if orgIDStr == "" {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "organization_id is required", nil))
		return
	}
	orgID, err := strconv.ParseInt(orgIDStr, 10, 32)
	if err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid organization_id", nil))
		return
	}

	phone := c.Query("phone_e164")
	if phone == "" {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "phone_e164 is required", nil))
		return
	}

	ipAddress := c.ClientIP()
	if ipAddress == "" {
		ipAddress = c.GetHeader("X-Forwarded-For")
	}

	resp := h.useCase.SendOTPRequest(c.Request.Context(), int32(orgID), c.GetString("customer_id"), phone, ipAddress)
	c.JSON(resp.StatusCode, utils.NewResponse(resp.StatusCode, resp.Message, resp.Data))
}

// OTPVerify handles POST /api/storefront/v1/auth/otp/verify
// @Summary      Verify WhatsApp OTP
// @Description  Verify the OTP challenge code received via WhatsApp.
// @Tags         storefront auth
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        organization_id query int true "Organization ID"
// @Param        challenge_code body string true "6-digit OTP code"
// @Success      200 {object} handler.AuthResponse
// @Failure      400 {object} handler.ErrorResponse
// @Failure      404 {object} handler.ErrorResponse
// @Failure      400 {object} handler.ErrorResponse "max attempts exceeded"
// @Router       /api/storefront/v1/auth/otp/verify [post]
func (h *StorefrontAuthHandler) OTPVerify(c *gin.Context) {
	orgIDStr := c.Query("organization_id")
	if orgIDStr == "" {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "organization_id is required", nil))
		return
	}
	orgID, err := strconv.ParseInt(orgIDStr, 10, 32)
	if err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid organization_id", nil))
		return
	}

	challengeCode := c.Query("challenge_code")
	if challengeCode == "" {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "challenge_code is required", nil))
		return
	}

	resp := h.useCase.VerifyOTPChallenge(c.Request.Context(), int32(orgID), c.GetString("customer_id"), challengeCode)
	c.JSON(resp.StatusCode, utils.NewResponse(resp.StatusCode, resp.Message, resp.Data))
}

// RefreshSession handles POST /api/storefront/v1/auth/refresh
// @Summary      Refresh session
// @Description  Refresh the customer session token.
// @Tags         storefront auth
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        organization_id query int true "Organization ID"
// @Success      200 {object} handler.AuthResponse
// @Failure      400 {object} handler.ErrorResponse
// @Failure      401 {object} handler.ErrorResponse
// @Router       /api/storefront/v1/auth/refresh [post]
func (h *StorefrontAuthHandler) RefreshSession(c *gin.Context) {
	orgIDStr := c.Query("organization_id")
	if orgIDStr == "" {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "organization_id is required", nil))
		return
	}
	orgID, err := strconv.ParseInt(orgIDStr, 10, 32)
	if err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid organization_id", nil))
		return
	}

	resp := h.useCase.RefreshOTPChallenge(c.Request.Context(), int32(orgID), c.GetString("customer_id"))
	c.JSON(resp.StatusCode, utils.NewResponse(resp.StatusCode, resp.Message, resp.Data))
}

// Logout handles POST /api/storefront/v1/auth/logout
// @Summary      Customer logout
// @Description  Invalidate the current customer session.
// @Tags         storefront auth
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        organization_id query int true "Organization ID"
// @Success      200 {object} handler.AuthResponse
// @Failure      400 {object} handler.ErrorResponse
// @Failure      401 {object} handler.ErrorResponse
// @Router       /api/storefront/v1/auth/logout [post]
func (h *StorefrontAuthHandler) Logout(c *gin.Context) {
	orgIDStr := c.Query("organization_id")
	if orgIDStr == "" {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "organization_id is required", nil))
		return
	}
	orgID, err := strconv.ParseInt(orgIDStr, 10, 32)
	if err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid organization_id", nil))
		return
	}

	h.useCase.InvalidateOTPChallenges(c.Request.Context(), int32(orgID), c.GetString("customer_id"))

	c.JSON(http.StatusOK, utils.NewResponse(http.StatusOK, "session invalidated successfully", nil))
}

// Me handles GET /api/storefront/v1/auth/me
// @Summary      Get current customer profile
// @Description  Return the authenticated customer's profile details.
// @Tags         storefront auth
// @Produce      json
// @Security     BearerAuth
// @Param        organization_id query int true "Organization ID"
// @Success      200 {object} handler.CustomerOutput
// @Failure      400 {object} handler.ErrorResponse
// @Failure      401 {object} handler.ErrorResponse
// @Router       /api/storefront/v1/auth/me [get]
func (h *StorefrontAuthHandler) Me(c *gin.Context) {
	orgIDStr := c.Query("organization_id")
	if orgIDStr == "" {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "organization_id is required", nil))
		return
	}
	_, err := strconv.ParseInt(orgIDStr, 10, 32)
	if err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid organization_id", nil))
		return
	}

	customerID := c.GetString("customer_id")
	if customerID == "" {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "customer_id is required", nil))
		return
	}

	customer, err := h.useCase.GetCustomerByID(c.Request.Context(), customerID)
	if err != nil {
		c.JSON(http.StatusNotFound, utils.NewResponse(utils.CodeNotFound, "customer not found", nil))
		return
	}

	c.JSON(http.StatusOK, utils.NewResponse(http.StatusOK, "customer fetched successfully", customer))
}