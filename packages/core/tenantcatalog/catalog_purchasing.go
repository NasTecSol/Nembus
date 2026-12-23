package tenantcatalog

func modPurchasing() GoldenModule {
	return GoldenModule{
		Code: "purchasing", Name: "Purchasing", Description: "Procurement, purchase orders and goods receipts", Icon: "file-text", Order: 12,
		Surface: "both",
		Menus: []GoldenMenu{
			{Code: "purchasing", Name: "Purchasing", RoutePath: "/purchasing", Icon: "file-text", Order: 1, Surface: "both",
				Submenus: []GoldenSubmenu{
					{Code: "create_purchase", Name: "Create purchase", RoutePath: "/purchasing/create", Icon: "plus", Order: 1, Surface: "both"},
					{Code: "supplier_products", Name: "Supplier products", RoutePath: "/purchasing/supplier-products", Icon: "box", Order: 2, Surface: "both"},
				},
			},
			{Code: "purchase_orders", Name: "Purchase orders", RoutePath: "/purchase-orders/list", Icon: "file-text", Order: 2, Surface: "both",
				Submenus: []GoldenSubmenu{
					{Code: "new_po", Name: "New purchase order", RoutePath: "/purchase-orders/new", Icon: "plus", Order: 1, Surface: "both"},
					{Code: "approve_po", Name: "Approve purchase order", RoutePath: "/purchase-orders/approve", Icon: "check-circle", Order: 2, Surface: "both"},
					{Code: "po_detail", Name: "Purchase order detail", RoutePath: "/purchase-orders/:id", Icon: "file-text", Order: 3, Surface: "both", HiddenInNav: true},
					{Code: "procurement_dashboard", Name: "Procurement dashboard", RoutePath: "/purchase-orders/procurement", Icon: "layout-dashboard", Order: 4, Surface: "both"},
					{Code: "quotations", Name: "Quotations", RoutePath: "/purchase-orders/quotation", Icon: "file-text", Order: 5, Surface: "both"},
					{Code: "public_quotation", Name: "Public quotation", RoutePath: "/public/quotation/:id", Icon: "link", Order: 6, Surface: "both", HiddenInNav: true},
				},
			},
			{Code: "goods_receipts", Name: "Goods receipts", RoutePath: "/goods-receipts/list", Icon: "truck", Order: 3, Surface: "both",
				Submenus: []GoldenSubmenu{
					{Code: "new_grn", Name: "Add goods receipt", RoutePath: "/goods-receipts/new", Icon: "plus", Order: 1, Surface: "both"},
				},
			},
		},
	}
}
