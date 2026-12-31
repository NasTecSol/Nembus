package tenantcatalog

// modFBR is the isolated FBR (Pakistan Federal Board of Revenue) Integration
// module. It is owned exclusively by the FBR IntegrationPack and MUST NOT be
// added to non-FBR profiles or provisioned for non-entitled tenants.
func modFBR() GoldenModule {
	return GoldenModule{
		Code:        "fbr",
		Name:        "FBR E-Invoicing",
		Description: "FBR digital invoicing and statutory compliance reporting",
		Icon:        "receipt",
		Order:       25,
		Surface:     SurfaceBoth,
		Menus: []GoldenMenu{
			{
				Code:      "fbr_compliance",
				Name:      "FBR Compliance",
				RoutePath: "/reports/compliance",
				Icon:      "shield-check",
				Order:     1,
				Surface:   SurfaceBoth,
			},
		},
	}
}
