package tenantcatalog

func modReports() GoldenModule {
	return GoldenModule{
		Code: "reports", Name: "Reports", Description: "Sales, inventory and supplier analytics", Icon: "bar-chart", Order: 17,
		Surface: SurfaceBoth,
		Menus: []GoldenMenu{
			{Code: "reports", Name: "Sales & summary", RoutePath: "/reports/summary", Icon: "bar-chart", Order: 1, Surface: "both",
				Submenus: []GoldenSubmenu{
					{Code: "daily_sales", Name: "Daily sales", RoutePath: "/reports/daily", Icon: "bar-chart", Order: 1, Surface: "both"},
					{Code: "weekly_sales", Name: "Weekly sales", RoutePath: "/reports/weekly", Icon: "bar-chart", Order: 2, Surface: "both"},
					{Code: "monthly_sales", Name: "Monthly sales", RoutePath: "/reports/monthly", Icon: "bar-chart", Order: 3, Surface: "both"},
					{Code: "yearly_sales", Name: "Yearly sales", RoutePath: "/reports/yearly", Icon: "bar-chart", Order: 4, Surface: "both"},
					{Code: "profit_loss", Name: "Profit & loss", RoutePath: "/reports/pl", Icon: "scale", Order: 5, Surface: "both"},
					{Code: "z_report", Name: "Z-report", RoutePath: "/reports/z-report", Icon: "receipt", Order: 6, Surface: "both"},
					{Code: "discounts", Name: "Discount analysis", RoutePath: "/reports/discounts", Icon: "percent", Order: 7, Surface: "both"},
					{Code: "compliance_reports", Name: "Compliance reports", RoutePath: "/reports/compliance", Icon: "shield", Order: 8, Surface: "both"},
				},
			},
			{Code: "report_inventory", Name: "Inventory reports", RoutePath: "/reports/valuation", Icon: "package", Order: 2, Surface: "both",
				Submenus: []GoldenSubmenu{
					{Code: "turnover", Name: "Inventory turnover", RoutePath: "/reports/turnover", Icon: "refresh-cw", Order: 1, Surface: "both"},
					{Code: "valuation", Name: "Stock valuation", RoutePath: "/reports/valuation", Icon: "dollar-sign", Order: 2, Surface: "both"},
					{Code: "product_performance", Name: "Product performance", RoutePath: "/reports/products", Icon: "box", Order: 3, Surface: "both"},
				},
			},
			{Code: "report_suppliers", Name: "Supplier reports", RoutePath: "/reports/suppliers", Icon: "truck", Order: 3, Surface: "both"},
		},
	}
}
