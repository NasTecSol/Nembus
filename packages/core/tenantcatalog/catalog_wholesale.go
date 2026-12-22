package tenantcatalog

func modWholesale() GoldenModule {
	return GoldenModule{
		Code: "wholesale", Name: "Wholesale", Description: "Wholesale pricing and bulk sales", Icon: "truck", Order: 13,
		Surface: "both",
		Menus: []GoldenMenu{
			{Code: "wholesale", Name: "Wholesale", RoutePath: "/wholesale", Icon: "truck", Order: 1, Surface: "both"},
		},
	}
}
