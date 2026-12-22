package tenantcatalog

func modZatca() GoldenModule {
	return GoldenModule{
		Code: "zatca", Name: "ZATCA e-invoicing", Description: "ZATCA submission dashboard and history", Icon: "file-invoice", Order: 15,
		Surface: "both",
		Menus: []GoldenMenu{
			{Code: "zatca", Name: "ZATCA dashboard", RoutePath: "/zatca/dashboard", Icon: "file-invoice", Order: 1, Surface: "both",
				Submenus: []GoldenSubmenu{
					{Code: "failed_pending", Name: "Failed & pending", RoutePath: "/zatca/failed-pending", Icon: "alert-triangle", Order: 1, Surface: "both"},
					{Code: "submission_history", Name: "Submission history", RoutePath: "/zatca/submission-history", Icon: "history", Order: 2, Surface: "both"},
				},
			},
		},
	}
}
