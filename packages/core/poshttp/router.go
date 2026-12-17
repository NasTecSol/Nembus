package poshttp

import (
	"strings"

	"github.com/NasTecSol/nembus-core/handler"
	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/NasTecSol/nembus-core/middleware/manager"
	"github.com/NasTecSol/nembus-core/repository"
	router "github.com/NasTecSol/nembus-core/routing"
	"github.com/NasTecSol/nembus-core/usecase"
	zatcaclient "github.com/NasTecSol/nembus-core/zatca/client"

	"github.com/gin-gonic/gin"
)

// Config controls optional environment and host hooks for the shared POS HTTP
// engine used by both desktop (apps/pos-client) and mobile (apps/mobile-engine).
type Config struct {
	Env                 string
	ServiceName         string
	CloudURL            string
	ZatcaEnv            string
	ZatcaBaseURL        string
	ZatcaOrgVATID       string
	ZatcaRecoverFunc    zatcaclient.RecoverDeviceFunc
	EnableBiometrics    bool
	EnablePublicTenants bool
	DisableOTel         bool
	CORSHandler         gin.HandlerFunc
	ExtraMiddleware     []gin.HandlerFunc
}

func defaultCORSHandler() gin.HandlerFunc {
	return func(c *gin.Context) {
		origin := c.Request.Header.Get("Origin")
		if origin != "" {
			c.Writer.Header().Set("Access-Control-Allow-Origin", origin)
		} else {
			c.Writer.Header().Set("Access-Control-Allow-Origin", "*")
		}
		c.Writer.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
		c.Writer.Header().Set("Access-Control-Allow-Headers", "Origin, Content-Type, Authorization, x-tenant-id, x-m2m-key, x-authorization-token, X-Authorization-Token, ngrok-skip-browser-warning, Accept, X-Requested-With, Cache-Control, Pragma, Access-Control-Request-Headers, Access-Control-Request-Method, traceparent, tracestate")
		if strings.EqualFold(c.GetHeader("Access-Control-Request-Private-Network"), "true") {
			c.Writer.Header().Set("Access-Control-Allow-Private-Network", "true")
		}
		c.Writer.Header().Set("Access-Control-Expose-Headers", "Content-Length, X-Trace-ID")
		c.Writer.Header().Set("Access-Control-Allow-Credentials", "true")

		if c.Request.Method == "OPTIONS" {
			c.AbortWithStatus(204)
			return
		}
		c.Next()
	}
}

func healthCheck(c *gin.Context) {
	c.JSON(200, gin.H{"status": "OK"})
}

// NewEngine constructs the shared POS Gin engine with all core use cases,
// handlers, middleware, and route registrations. Both desktop (apps/pos-client)
// and mobile (apps/mobile-engine) mount this engine without duplicating any
// cart, checkout, pricing, session, or ZATCA logic.
func NewEngine(tenantManager *manager.Manager, masterRepo *repository.Queries, cfg Config) *gin.Engine {
	if cfg.Env == "production" || cfg.Env == "prod" {
		gin.SetMode(gin.ReleaseMode)
	}

	serviceName := cfg.ServiceName
	if serviceName == "" {
		serviceName = "nembus-pos-client"
	}

	r := gin.Default()

	if cfg.CORSHandler != nil {
		r.Use(cfg.CORSHandler)
	} else {
		r.Use(defaultCORSHandler())
	}

	for _, mw := range cfg.ExtraMiddleware {
		if mw != nil {
			r.Use(mw)
		}
	}

	if !cfg.DisableOTel {
		r.Use(middleware.OTelGinMiddleware(serviceName))
	}

	r.GET("/health", healthCheck)
	r.GET("/api/customer-display/state", handler.GetCustomerDisplayState)

	if cfg.Env == "development" || cfg.Env == "dev" {
		devHandler := handler.NewDevHandler()
		r.GET("/dev/token", devHandler.GetDevToken)
	}

	// Initialize Use Cases
	userUC := usecase.NewUserUseCase()
	orgUC := usecase.NewOrganizationUseCase()
	authUC := usecase.NewAuthUseCase()
	moduleUC := usecase.NewModuleUseCase()
	imageUC := usecase.NewImageUseCase()
	navigationUC := usecase.NewNavigationUseCase()
	permissionUC := usecase.NewPermissionUseCase()
	roleUC := usecase.NewRoleUseCase()
	menuUC := usecase.NewMenuUseCase()
	submenuUC := usecase.NewSubmenuUseCase()
	posUC := usecase.NewPosUseCase()
	posPaymentUC := usecase.NewPosPaymentUseCase()
	salesReturnUC := usecase.NewSalesReturnUseCase()
	posTerminalsUC := usecase.NewPosTerminalsUseCase()
	storageLocationsUC := usecase.NewStorageLocationsUseCase()
	tenantUC := usecase.NewTenantUseCase()
	storesUC := usecase.NewStoreUseCase()
	cartUC := usecase.NewCartUseCase()
	orderUC := usecase.NewOrderUseCase()
	invoiceUC := usecase.NewInvoiceUseCase()
	restaurantUC := usecase.NewRestaurantUseCase()
	customerUC := usecase.NewCustomerUseCase()
	uomUC := usecase.NewUOMUseCase()
	priceListsUC := usecase.NewPriceListsUseCase()
	taxCategoriesUC := usecase.NewTaxCategoriesUseCase()
	cashierSessionUC := usecase.NewCashierSessionUseCase()
	brandUC := usecase.NewBrandUseCase()
	cashierUC := usecase.NewCashierUseCase()
	productBarcodeUC := usecase.NewProductBarcodeUseCase()
	productPricingUC := usecase.NewProductPricingUseCase()
	inventoryStockUC := usecase.NewInventoryStockUseCase()
	productVariantUC := usecase.NewProductVariantUseCase()
	promotionUC := usecase.NewPromotionUseCase()
	loyaltyUC := usecase.NewLoyaltyUseCase()
	productCatalogUC := usecase.NewProductCatalogUseCase()
	printUC := usecase.NewPrintUseCase()
	businessPartnerUC := usecase.NewBusinessPartnerUseCase()
	bpPriceContractUC := usecase.NewBPPriceContractUseCase()
	paymentTermsUC := usecase.NewPaymentTermsUseCase()
	purchaseOrdersUC := usecase.NewPurchaseOrdersUseCase()

	auth := r.Group("/api/auth")
	auth.Use(middleware.TenantMiddleware(tenantManager))
	{
		authHandler := handler.NewAuthHandler(authUC)
		auth.POST("/login", authHandler.Login)
		auth.POST("/login/biometric", authHandler.LoginWithBiometric)
		auth.POST("/authorize-action", authHandler.AuthorizeAction)
		auth.POST("/authorize-action/biometric", authHandler.AuthorizeActionWithBiometric)
	}

	if cfg.EnablePublicTenants && masterRepo != nil {
		publicTenants := r.Group("/api/tenants")
		publicTenants.Use(middleware.MasterRepositoryMiddleware(masterRepo))
		{
			tenantHandler := handler.NewTenantHandler(tenantUC)
			publicTenants.GET("/:slug", tenantHandler.GetTenantBySlug)
			publicTenants.GET("/active", tenantHandler.ListActiveTenants)
		}
	}

	// Local onboarding bootstraps a locally signed JWT using the shared M2M key.
	router.RegisterM2MRoutes(r.Group("/api"), handler.NewM2MHandler())
	kitchenHandler := handler.NewKitchenHandler()
	r.POST("/api/kitchen/pair/exchange", kitchenHandler.ExchangePairCode)

	api := r.Group("/api")
	api.Use(middleware.JWTAuthMiddleware())
	api.Use(middleware.TenantMiddleware(tenantManager))
	{
		userHandler := handler.NewUserHandler(userUC)
		router.RegisterUserRoutes(api, userHandler)
		if cfg.EnableBiometrics {
			biometricHandler := handler.NewBiometricHandler(usecase.NewBiometricUseCase())
			router.RegisterBiometricRoutes(api, biometricHandler)
		}
		moduleHandler := handler.NewModuleHandler(moduleUC)
		router.RegisterModuleRoutes(api, moduleHandler)
		imageHandler := handler.NewImageHandler(imageUC)
		router.RegisterImageRoutes(api, imageHandler)
		organizationHandler := handler.NewOrganizationHandler(orgUC)
		router.RegisterOrganizationRoutes(api, organizationHandler)
		navigationHandler := handler.NewNavigationHandler(navigationUC, roleUC, userUC)
		router.RegisterNavigationRoutes(api, navigationHandler)
		permissionHandler := handler.NewPermissionHandler(permissionUC)
		router.RegisterPermissionRoutes(api, permissionHandler)
		roleHandler := handler.NewRoleHandler(roleUC)
		router.RegisterRoleRoutes(api, roleHandler)
		menuHandler := handler.NewMenuHandler(menuUC)
		router.RegisterMenuRoutes(api, menuHandler)
		submenuHandler := handler.NewSubmenuHandler(submenuUC)
		router.RegisterSubmenuRoutes(api, submenuHandler)
		posHandler := handler.NewPosHandler(posUC, posPaymentUC)
		router.RegisterPosRoutes(api, posHandler)
		salesReturnHandler := handler.NewSalesReturnHandler(salesReturnUC)
		router.RegisterSalesReturnRoutes(api, salesReturnHandler)

		approvalsUC := usecase.NewApprovalsUseCase()
		approvalsUC.RegisterAccommodator("pos_return", usecase.NewSalesReturnApprovalAccommodator())
		router.RegisterApprovalsRoutes(api, handler.NewApprovalsHandler(approvalsUC))
		posTerminalsHandler := handler.NewPosTerminalsHandler(posTerminalsUC)
		router.RegisterPosTerminalsRoutes(api, posTerminalsHandler)
		storageLocationsHandler := handler.NewStorageLocationsHandler(storageLocationsUC)
		router.RegisterStorageLocationsRoutes(api, storageLocationsHandler)
		tenantHandler := handler.NewTenantHandler(tenantUC)
		router.RegisterTenantRoutes(api, tenantHandler)
		storeHandler := handler.NewStoreHandler(storesUC)
		router.RegisterStoreRoutes(api, storeHandler)
		priceListsHandler := handler.NewPriceListsHandler(priceListsUC)
		router.RegisterPriceListRoutes(api, priceListsHandler)
		taxCategoriesHandler := handler.NewTaxCategoriesHandler(taxCategoriesUC)
		router.RegisterTaxCategoryRoutes(api, taxCategoriesHandler)
		uomHandler := handler.NewUOMHandler(uomUC)
		router.RegisterUOMRoutes(api, uomHandler)
		uomPackagingTemplateUC := usecase.NewUomPackagingTemplateUseCase()
		uomPackagingTemplateHandler := handler.NewUomPackagingTemplateHandler(uomPackagingTemplateUC)
		router.RegisterUomPackagingTemplateRoutes(api, uomPackagingTemplateHandler)
		restaurantHandler := handler.NewRestaurantHandler(restaurantUC)
		router.RegisterRestaurantRoutes(api, restaurantHandler)
		router.RegisterKitchenRoutes(api, kitchenHandler)
		customerHandler := handler.NewCustomerHandler(customerUC)
		customerHandler.EnableLocalCreationSync()
		router.RegisterCustomerRoutes(api, customerHandler)
		api.POST("/customer-display/state", handler.PublishCustomerDisplayState)
		businessPartnerHandler := handler.NewBusinessPartnerHandler(businessPartnerUC)
		router.RegisterBusinessPartnerRoutes(api, businessPartnerHandler)
		bpPriceContractHandler := handler.NewBPPriceContractHandler(bpPriceContractUC)
		router.RegisterBPPriceContractRoutes(api, bpPriceContractHandler)
		paymentTermsHandler := handler.NewPaymentTermsHandler(paymentTermsUC)
		router.RegisterPaymentTermRoutes(api, paymentTermsHandler)

		cartHandler := handler.NewCartHandler(cartUC)
		router.RegisterCartRoutes(api, cartHandler)
		orderHandler := handler.NewOrderHandler(orderUC)
		router.RegisterOrderRoutes(api, orderHandler)
		invoiceHandler := handler.NewInvoiceHandler(invoiceUC)
		router.RegisterInvoiceRoutes(api, invoiceHandler)

		cashierSessionHandler := handler.NewCashierSessionHandler(cashierSessionUC)
		router.RegisterCashierSessionRoutes(api, cashierSessionHandler)

		productBarcodeHandler := handler.NewProductBarcodeHandler(productBarcodeUC)
		router.RegisterProductBarcodeRoutes(api, productBarcodeHandler)
		brandHandler := handler.NewBrandHandler(brandUC)
		router.RegisterBrandRoutes(api, brandHandler)
		cashierHandler := handler.NewCashierHandler(cashierUC)
		router.RegisterCashierRoutes(api, cashierHandler)
		productPricingHandler := handler.NewProductPricingHandler(productPricingUC)
		router.RegisterProductPricingRoutes(api, productPricingHandler)
		inventoryStockHandler := handler.NewInventoryStockHandler(inventoryStockUC)
		router.RegisterInventoryStockRoutes(api, inventoryStockHandler)
		productVariantHandler := handler.NewProductVariantHandler(productVariantUC)
		router.RegisterProductVariantRoutes(api, productVariantHandler)
		productVariantAxesHandler := handler.NewProductVariantAxesHandler(usecase.NewProductVariantAxesUseCase())
		router.RegisterProductVariantAxesRoutes(api, productVariantAxesHandler)

		promotionHandler := handler.NewPromotionHandler(promotionUC)
		router.RegisterPromotionRoutes(api, promotionHandler)
		loyaltyHandler := handler.NewLoyaltyHandler(loyaltyUC)
		router.RegisterLoyaltyRoutes(api, loyaltyHandler)
		productCatalogHandler := handler.NewProductCatalogHandler(productCatalogUC)
		router.RegisterProductCatalogRoutes(api, productCatalogHandler)

		printHandler := handler.NewPrintHandler(printUC)
		router.RegisterPrintRoutes(api, printHandler)
		router.RegisterReceiptTemplateRoutes(api, handler.NewReceiptTemplateHandler())

		purchaseOrdersHandler := handler.NewPurchaseOrdersHandler(purchaseOrdersUC)
		router.RegisterPurchaseOrderRoutes(api, purchaseOrdersHandler)

		// ZATCA Phase 2 + Sync Routes
		zatcaCfg := &usecase.ZatcaConfig{
			LocalPOS: true,
			Env:      cfg.ZatcaEnv,
			BaseURL:  cfg.ZatcaBaseURL,
			OrgVATID: cfg.ZatcaOrgVATID,
		}
		zatcaUC := usecase.NewZatcaUseCase(zatcaCfg)
		posHandler.SetZatcaConfig(zatcaCfg)
		cartHandler.SetZatcaConfig(zatcaCfg)
		orderHandler.SetZatcaConfig(zatcaCfg)
		if masterRepo != nil {
			zatcaUC.SetRepository(masterRepo)
		}
		zatcaHandler := handler.NewZatcaHandler(zatcaUC)
		zatcaHandler.SetOnboarder(zatcaclient.NewOnboarder(zatcaCfg, cfg.CloudURL, cfg.ZatcaRecoverFunc))
		zatcaReporter := zatcaclient.NewReporter(zatcaCfg)
		posHandler.SetZatcaReporter(zatcaReporter)
		cartHandler.SetZatcaReporter(zatcaReporter)
		orderHandler.SetZatcaReporter(zatcaReporter)
		zatcaHandler.SetOrderReporter(zatcaReporter)
		router.RegisterZatcaRoutes(api, zatcaHandler)
		router.RegisterZatcaSyncStatusRoute(api, zatcaHandler)

		// Notification Center Routes
		notifUC := usecase.NewNotificationUseCase(masterRepo)
		notifHandler := handler.NewNotificationHandler(notifUC)
		router.RegisterNotificationRoutes(api, notifHandler)
	}

	return r
}
