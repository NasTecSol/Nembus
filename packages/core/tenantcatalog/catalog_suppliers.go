package tenantcatalog

func modSuppliers() GoldenModule {
	return GoldenModule{
		Code: "suppliers", Name: "Suppliers", Description: "Suppliers, payment terms and price contracts", Icon: "truck", Order: 11,
		Surface: "both",
		Menus: []GoldenMenu{
			{Code: "suppliers", Name: "Suppliers", RoutePath: "/suppliers/list", Icon: "truck", Order: 1, Surface: "both",
				Submenus: []GoldenSubmenu{
					{Code: "add_supplier", Name: "Add supplier", RoutePath: "/suppliers/new", Icon: "plus", Order: 1, Surface: "both"},
					{Code: "update_supplier", Name: "Update supplier", RoutePath: "/suppliers/update-supplier/:id", Icon: "edit", Order: 2, Surface: "both", HiddenInNav: true},
				},
			},
			{Code: "supplier_terms", Name: "Payment terms", RoutePath: "/suppliers/paymentTermList", Icon: "credit-card", Order: 2, Surface: "both",
				Submenus: []GoldenSubmenu{
					{Code: "add_payment_term", Name: "Add payment term", RoutePath: "/suppliers/newPaymentTerm", Icon: "plus", Order: 1, Surface: "both"},
				},
			},
			{Code: "price_contracts", Name: "Price contracts", RoutePath: "/suppliers/priceContract", Icon: "file-text", Order: 3, Surface: "both",
				Submenus: []GoldenSubmenu{
					{Code: "add_price_contract", Name: "Add price contract", RoutePath: "/suppliers/priceContract/new", Icon: "plus", Order: 1, Surface: "both"},
				},
			},
		},
	}
}
