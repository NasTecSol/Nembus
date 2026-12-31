package tenantcatalog

func modAccounting() GoldenModule {
	return GoldenModule{
		Code: "accounting", Name: "Accounting", Description: "Chart of Accounts, Journal Entries, Trial Balance, and GL Mappings", Icon: "book", Order: 16,
		Surface: "back_office",
		Menus: []GoldenMenu{
			{Code: "chart_of_accounts", Name: "Chart of Accounts", RoutePath: "/accounting/chart-of-accounts", Icon: "list", Order: 1, Surface: "both"},
			{Code: "journal_entries", Name: "Journal Entries", RoutePath: "/accounting/journal-entries", Icon: "file-text", Order: 2, Surface: "both"},
			{Code: "trial_balance", Name: "Trial Balance", RoutePath: "/accounting/trial-balance", Icon: "scale", Order: 3, Surface: "both"},
			{Code: "gl_mappings", Name: "GL Mappings", RoutePath: "/accounting/gl-mappings", Icon: "git-merge", Order: 4, Surface: "both"},
			{Code: "tax_categories", Name: "Tax Categories", RoutePath: "/accounting/tax-categories", Icon: "percent", Order: 5, Surface: "both"},
			{Code: "payment_methods", Name: "Payment Methods", RoutePath: "/accounting/payment-methods", Icon: "credit-card", Order: 6, Surface: "both"},
		},
	}
}
