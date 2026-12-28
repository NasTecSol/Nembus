package tenantcatalog

// LocalePacks returns the canonical locale pack definitions. M3 provides
// complete declarative SA (ZATCA) and PK (FBR) bundles. M7 adds AE (UAE)
// as Country #3 for multi-country expansion playbook.
func LocalePacks() map[string]LocalePack {
	return map[string]LocalePack{
		"SA": localePackSA(),
		"PK": localePackPK(),
		"AE": localePackAE(),
	}
}

func LocalePackByCode(code string) (LocalePack, bool) {
	p, ok := LocalePacks()[code]
	return p, ok
}

func localePackSA() LocalePack {
	return LocalePack{
		Code: "SA", CountryCode: "SA", Name: "Saudi Arabia (ZATCA)",
		Currency: "SAR", Timezone: "Asia/Riyadh", FiscalYearStartMonth: 1, FiscalRegime: "zatca",
		FiscalConfig: map[string]any{
			"regime":            "zatca",
			"e_invoicing":       "phase2",
			"b2b_clearance":     true,
			"b2c_reporting":     true,
			"currency_code":     "SAR",
			"default_tax_code":  "S",
			"country_code":      "SA",
		},
		ChartOfAccounts: []LocaleChartOfAccount{
			{Key: "sa.coa.1000", Code: "1000", Name: "Assets", Labels: map[string]string{"en": "Assets", "ar": "الأصول"}, Type: "asset"},
			{Key: "sa.coa.1010", Code: "1010", Name: "Cash on Hand", Labels: map[string]string{"en": "Cash on Hand", "ar": "النقد في الصندوق"}, Type: "asset", ParentCode: "1000", SystemRoleKey: "cash"},
			{Key: "sa.coa.1020", Code: "1020", Name: "Bank / Card Clearing", Labels: map[string]string{"en": "Bank / Card Clearing", "ar": "البنك / تسوية البطاقات"}, Type: "asset", ParentCode: "1000", SystemRoleKey: "bank_clearing"},
			{Key: "sa.coa.1100", Code: "1100", Name: "Accounts Receivable", Labels: map[string]string{"en": "Accounts Receivable", "ar": "الذمم المدينة"}, Type: "asset", ParentCode: "1000", SystemRoleKey: "accounts_receivable"},
			{Key: "sa.coa.1200", Code: "1200", Name: "Inventory", Labels: map[string]string{"en": "Inventory", "ar": "المخزون"}, Type: "asset", ParentCode: "1000", SystemRoleKey: "inventory"},
			{Key: "sa.coa.2000", Code: "2000", Name: "Liabilities", Labels: map[string]string{"en": "Liabilities", "ar": "الالتزامات"}, Type: "liability"},
			{Key: "sa.coa.2010", Code: "2010", Name: "Accounts Payable", Labels: map[string]string{"en": "Accounts Payable", "ar": "الذمم الدائنة"}, Type: "liability", ParentCode: "2000", SystemRoleKey: "accounts_payable"},
			{Key: "sa.coa.2100", Code: "2100", Name: "VAT Payable (15%)", Labels: map[string]string{"en": "VAT Payable (15%)", "ar": "ضريبة القيمة المضافة المستحقة (15%)"}, Type: "liability", ParentCode: "2000", SystemRoleKey: "tax_payable"},
			{Key: "sa.coa.2110", Code: "2110", Name: "Zakat Payable", Labels: map[string]string{"en": "Zakat Payable", "ar": "الزكاة المستحقة"}, Type: "liability", ParentCode: "2000", SystemRoleKey: "zakat_payable"},
			{Key: "sa.coa.2200", Code: "2200", Name: "GOSI Payable", Labels: map[string]string{"en": "GOSI Payable", "ar": "مستحقات التأمينات الاجتماعية"}, Type: "liability", ParentCode: "2000", SystemRoleKey: "gosi_payable"},
			{Key: "sa.coa.2210", Code: "2210", Name: "End of Service Benefits", Labels: map[string]string{"en": "End of Service Benefits", "ar": "مستحقات نهاية الخدمة"}, Type: "liability", ParentCode: "2000", SystemRoleKey: "eosb_payable"},
			{Key: "sa.coa.3000", Code: "3000", Name: "Owner Equity", Labels: map[string]string{"en": "Owner Equity", "ar": "حقوق الملكية"}, Type: "equity", SystemRoleKey: "equity"},
			{Key: "sa.coa.4000", Code: "4000", Name: "Sales Revenue", Labels: map[string]string{"en": "Sales Revenue", "ar": "إيرادات المبيعات"}, Type: "revenue", SystemRoleKey: "sales_revenue"},
			{Key: "sa.coa.5000", Code: "5000", Name: "Cost of Goods Sold", Labels: map[string]string{"en": "Cost of Goods Sold", "ar": "تكلفة البضاعة المباعة"}, Type: "expense", SystemRoleKey: "cogs"},
			{Key: "sa.coa.6000", Code: "6000", Name: "Operating Expenses", Labels: map[string]string{"en": "Operating Expenses", "ar": "المصاريف التشغيلية"}, Type: "expense", SystemRoleKey: "operating_expense"},
		},
		TaxCategories: []LocaleTaxCategory{
			{Key: "sa.tax.s", Code: "S", Name: "Standard VAT 15%", TaxRate: 15.00, IsInclusive: false, GLRoleKey: "tax_payable", ComplianceCode: "S"},
			{Key: "sa.tax.s_incl", Code: "S_INCL", Name: "Standard VAT 15% (Inclusive)", TaxRate: 15.00, IsInclusive: true, GLRoleKey: "tax_payable", ComplianceCode: "S"},
			{Key: "sa.tax.z", Code: "Z", Name: "Zero Rated 0%", TaxRate: 0.00, IsInclusive: false, GLRoleKey: "tax_payable", ComplianceCode: "Z", ExemptionReason: "VATEX-SA-35"},
			{Key: "sa.tax.e", Code: "E", Name: "Exempt", TaxRate: 0.00, IsInclusive: false, GLRoleKey: "tax_payable", ComplianceCode: "E", ExemptionReason: "VATEX-SA-32"},
			{Key: "sa.tax.o", Code: "O", Name: "Out of Scope", TaxRate: 0.00, IsInclusive: false, GLRoleKey: "tax_payable", ComplianceCode: "O", ExemptionReason: "VATEX-SA-OOS"},
		},
		PaymentMethods: []LocalePaymentMethod{
			{Key: "sa.pm.cash", Code: "CASH", Name: "Cash", MethodKind: "instrument", InstrumentType: "cash", Provider: "cash", ClearingGLRoleKey: "cash", IsEnabledByDefault: true},
			{Key: "sa.pm.card", Code: "CARD", Name: "Card (Mada/Visa/Master)", MethodKind: "instrument", InstrumentType: "card", Provider: "geidea", ClearingGLRoleKey: "bank_clearing", IsEnabledByDefault: true},
			{Key: "sa.pm.mada", Code: "MADA", Name: "Mada", MethodKind: "gateway", InstrumentType: "card", Provider: "mada", ClearingGLRoleKey: "bank_clearing", GatewayDisabledByDefault: true},
			{Key: "sa.pm.stcpay", Code: "STCPAY", Name: "STC Pay", MethodKind: "gateway", InstrumentType: "wallet", Provider: "stcpay", ClearingGLRoleKey: "bank_clearing", GatewayDisabledByDefault: true},
			{Key: "sa.pm.sarie", Code: "SARIE", Name: "SARIE Bank Transfer", MethodKind: "gateway", InstrumentType: "bank_transfer", Provider: "sarie", ClearingGLRoleKey: "bank_clearing", GatewayDisabledByDefault: true},
			{Key: "sa.pm.tabby", Code: "TABBY", Name: "Tabby (BNPL)", MethodKind: "gateway", InstrumentType: "bnpl", Provider: "tabby", ClearingGLRoleKey: "bank_clearing", GatewayDisabledByDefault: true},
			{Key: "sa.pm.tamara", Code: "TAMARA", Name: "Tamara (BNPL)", MethodKind: "gateway", InstrumentType: "bnpl", Provider: "tamara", ClearingGLRoleKey: "bank_clearing", GatewayDisabledByDefault: true},
		},
	}
}

func localePackPK() LocalePack {
	return LocalePack{
		Code: "PK", CountryCode: "PK", Name: "Pakistan (FBR)",
		Currency: "PKR", Timezone: "Asia/Karachi", FiscalYearStartMonth: 7, FiscalRegime: "fbr",
		FiscalConfig: map[string]any{
			"regime":           "fbr",
			"e_invoicing":      "fbr_digital",
			"provincial_tax":   true,
			"currency_code":    "PKR",
			"default_tax_code": "ST18",
			"country_code":     "PK",
		},
		ChartOfAccounts: []LocaleChartOfAccount{
			{Key: "pk.coa.1000", Code: "1000", Name: "Assets", Labels: map[string]string{"en": "Assets", "ur": "اثاثے"}, Type: "asset"},
			{Key: "pk.coa.1010", Code: "1010", Name: "Cash on Hand", Labels: map[string]string{"en": "Cash on Hand", "ur": "نقد"}, Type: "asset", ParentCode: "1000", SystemRoleKey: "cash"},
			{Key: "pk.coa.1020", Code: "1020", Name: "Bank Clearing", Labels: map[string]string{"en": "Bank Clearing", "ur": "بینک کلیئرنگ"}, Type: "asset", ParentCode: "1000", SystemRoleKey: "bank_clearing"},
			{Key: "pk.coa.1100", Code: "1100", Name: "Accounts Receivable", Labels: map[string]string{"en": "Accounts Receivable", "ur": "قابل وصول"}, Type: "asset", ParentCode: "1000", SystemRoleKey: "accounts_receivable"},
			{Key: "pk.coa.1200", Code: "1200", Name: "Inventory", Labels: map[string]string{"en": "Inventory", "ur": "انوینٹری"}, Type: "asset", ParentCode: "1000", SystemRoleKey: "inventory"},
			{Key: "pk.coa.2000", Code: "2000", Name: "Liabilities", Labels: map[string]string{"en": "Liabilities", "ur": "واجبات"}, Type: "liability"},
			{Key: "pk.coa.2010", Code: "2010", Name: "Accounts Payable", Labels: map[string]string{"en": "Accounts Payable", "ur": "قابل ادائیگی"}, Type: "liability", ParentCode: "2000", SystemRoleKey: "accounts_payable"},
			{Key: "pk.coa.2100", Code: "2100", Name: "Sales Tax Payable (FBR)", Labels: map[string]string{"en": "Sales Tax Payable (FBR)", "ur": "سیلز ٹیکس واجب الادا (ایف بی آر)"}, Type: "liability", ParentCode: "2000", SystemRoleKey: "tax_payable"},
			{Key: "pk.coa.2110", Code: "2110", Name: "Further Tax Payable", Labels: map[string]string{"en": "Further Tax Payable", "ur": "اضافی ٹیکس واجب الادا"}, Type: "liability", ParentCode: "2000", SystemRoleKey: "further_tax_payable"},
			{Key: "pk.coa.2120", Code: "2120", Name: "Withholding Tax Payable", Labels: map[string]string{"en": "Withholding Tax Payable", "ur": "ودھولڈنگ ٹیکس واجب الادا"}, Type: "liability", ParentCode: "2000", SystemRoleKey: "wht_payable"},
			{Key: "pk.coa.2130", Code: "2130", Name: "Provincial Sales Tax Payable", Labels: map[string]string{"en": "Provincial Sales Tax Payable", "ur": "صوبائی سیلز ٹیکس واجب الادا"}, Type: "liability", ParentCode: "2000", SystemRoleKey: "provincial_sales_tax_payable"},
			{Key: "pk.coa.2200", Code: "2200", Name: "EOBI Payable", Labels: map[string]string{"en": "EOBI Payable", "ur": "ای او بی آئی واجب الادا"}, Type: "liability", ParentCode: "2000", SystemRoleKey: "eobi_payable"},
			{Key: "pk.coa.2210", Code: "2210", Name: "SESSI/PESSI Payable", Labels: map[string]string{"en": "SESSI/PESSI Payable", "ur": "سیسی/پیسیسی واجب الادا"}, Type: "liability", ParentCode: "2000", SystemRoleKey: "sessi_pessi_payable"},
			{Key: "pk.coa.3000", Code: "3000", Name: "Owner Equity", Labels: map[string]string{"en": "Owner Equity", "ur": "مالک کی ایکویٹی"}, Type: "equity", SystemRoleKey: "equity"},
			{Key: "pk.coa.4000", Code: "4000", Name: "Sales Revenue", Labels: map[string]string{"en": "Sales Revenue", "ur": "سیلز ریونیو"}, Type: "revenue", SystemRoleKey: "sales_revenue"},
			{Key: "pk.coa.5000", Code: "5000", Name: "Cost of Goods Sold", Labels: map[string]string{"en": "Cost of Goods Sold", "ur": "لاگتِ فروخت"}, Type: "expense", SystemRoleKey: "cogs"},
			{Key: "pk.coa.6000", Code: "6000", Name: "Operating Expenses", Labels: map[string]string{"en": "Operating Expenses", "ur": "آپریٹنگ اخراجات"}, Type: "expense", SystemRoleKey: "operating_expense"},
		},
		TaxCategories: []LocaleTaxCategory{
			{Key: "pk.tax.st18", Code: "ST18", Name: "Sales Tax 18%", TaxRate: 18.00, IsInclusive: false, GLRoleKey: "tax_payable", ComplianceCode: "ST"},
			{Key: "pk.tax.st18_incl", Code: "ST18_INCL", Name: "Sales Tax 18% (Inclusive)", TaxRate: 18.00, IsInclusive: true, GLRoleKey: "tax_payable", ComplianceCode: "ST"},
			{Key: "pk.tax.zero", Code: "ZERO", Name: "Zero Rated 0%", TaxRate: 0.00, IsInclusive: false, GLRoleKey: "tax_payable", ComplianceCode: "ZR"},
			{Key: "pk.tax.exempt", Code: "EXEMPT", Name: "Exempt", TaxRate: 0.00, IsInclusive: false, GLRoleKey: "tax_payable", ComplianceCode: "EXEMPT", ExemptionReason: "FBR-EXEMPT"},
			// Parallel stacked: ST 18% + Further Tax 4% (both on net base)
			{Key: "pk.tax.st18_ft4", Code: "ST18_FT4", Name: "Sales Tax 18% + Further Tax 4%", TaxRate: 22.00, IsInclusive: false, ComplianceCode: "ST+FT", Components: []LocaleTaxComponent{
				{Key: "pk.taxc.st18", Code: "ST18", Name: "Sales Tax 18%", Rate: 18.00, GLRoleKey: "tax_payable", ComplianceCode: "ST"},
				{Key: "pk.taxc.ft4", Code: "FT4", Name: "Further Tax 4%", Rate: 4.00, GLRoleKey: "further_tax_payable", ComplianceCode: "FT"},
			}},
			// Parallel stacked: ST 18% + WHT 4% (both on net base; WHT additive posting)
			{Key: "pk.tax.st18_wht4", Code: "ST18_WHT4", Name: "Sales Tax 18% + WHT 4%", TaxRate: 22.00, IsInclusive: false, ComplianceCode: "ST+WHT", Components: []LocaleTaxComponent{
				{Key: "pk.taxc.st18b", Code: "ST18", Name: "Sales Tax 18%", Rate: 18.00, GLRoleKey: "tax_payable", ComplianceCode: "ST"},
				{Key: "pk.taxc.wht4", Code: "WHT4", Name: "Withholding Tax 4%", Rate: 4.00, GLRoleKey: "wht_payable", ComplianceCode: "WHT"},
			}},
		},
		PaymentMethods: []LocalePaymentMethod{
			{Key: "pk.pm.cash", Code: "CASH", Name: "Cash", MethodKind: "instrument", InstrumentType: "cash", Provider: "cash", ClearingGLRoleKey: "cash", IsEnabledByDefault: true},
			{Key: "pk.pm.card", Code: "CARD", Name: "Card", MethodKind: "instrument", InstrumentType: "card", Provider: "card", ClearingGLRoleKey: "bank_clearing", IsEnabledByDefault: true},
			{Key: "pk.pm.raast", Code: "RAAST", Name: "Raast", MethodKind: "gateway", InstrumentType: "bank_transfer", Provider: "raast", ClearingGLRoleKey: "bank_clearing", GatewayDisabledByDefault: true},
			{Key: "pk.pm.ibft", Code: "IBFT", Name: "IBFT Bank Transfer", MethodKind: "gateway", InstrumentType: "bank_transfer", Provider: "ibft", ClearingGLRoleKey: "bank_clearing", GatewayDisabledByDefault: true},
			{Key: "pk.pm.jazzcash", Code: "JAZZCASH", Name: "JazzCash", MethodKind: "gateway", InstrumentType: "wallet", Provider: "jazzcash", ClearingGLRoleKey: "bank_clearing", GatewayDisabledByDefault: true},
			{Key: "pk.pm.easypaisa", Code: "EASYPAISA", Name: "Easypaisa", MethodKind: "gateway", InstrumentType: "wallet", Provider: "easypaisa", ClearingGLRoleKey: "bank_clearing", GatewayDisabledByDefault: true},
		},
	}
}


func localePackAE() LocalePack {
	return LocalePack{
		Code: "AE", CountryCode: "AE", Name: "United Arab Emirates (UAE VAT)",
		Currency: "AED", Timezone: "Asia/Dubai", FiscalYearStartMonth: 1, FiscalRegime: "zatca",
		FiscalConfig: map[string]any{
			"regime":           "zatca",
			"e_invoicing":      "phase2",
			"b2b_clearance":    true,
			"b2c_reporting":    true,
			"currency_code":    "AED",
			"default_tax_code": "S",
			"country_code":     "AE",
		},
		ChartOfAccounts: []LocaleChartOfAccount{
			{Key: "ae.coa.1000", Code: "1000", Name: "Assets", Labels: map[string]string{"en": "Assets", "ar": "الأصول"}, Type: "asset"},
			{Key: "ae.coa.1010", Code: "1010", Name: "Cash on Hand", Labels: map[string]string{"en": "Cash on Hand", "ar": "النقد في الصندوق"}, Type: "asset", ParentCode: "1000", SystemRoleKey: "cash"},
			{Key: "ae.coa.1020", Code: "1020", Name: "Bank / Card Clearing", Labels: map[string]string{"en": "Bank / Card Clearing", "ar": "البنك / تسوية البطاقات"}, Type: "asset", ParentCode: "1000", SystemRoleKey: "bank_clearing"},
			{Key: "ae.coa.1100", Code: "1100", Name: "Accounts Receivable", Labels: map[string]string{"en": "Accounts Receivable", "ar": "الذمم المدينة"}, Type: "asset", ParentCode: "1000", SystemRoleKey: "accounts_receivable"},
			{Key: "ae.coa.1200", Code: "1200", Name: "Inventory", Labels: map[string]string{"en": "Inventory", "ar": "المخزون"}, Type: "asset", ParentCode: "1000", SystemRoleKey: "inventory"},
			{Key: "ae.coa.2000", Code: "2000", Name: "Liabilities", Labels: map[string]string{"en": "Liabilities", "ar": "الالتزامات"}, Type: "liability"},
			{Key: "ae.coa.2010", Code: "2010", Name: "Accounts Payable", Labels: map[string]string{"en": "Accounts Payable", "ar": "الذمم الدائنة"}, Type: "liability", ParentCode: "2000", SystemRoleKey: "accounts_payable"},
			{Key: "ae.coa.2100", Code: "2100", Name: "VAT Payable (5%)", Labels: map[string]string{"en": "VAT Payable (5%)", "ar": "ضريبة القيمة المضافة المستحقة (5%)"}, Type: "liability", ParentCode: "2000", SystemRoleKey: "tax_payable"},
			{Key: "ae.coa.3000", Code: "3000", Name: "Owner Equity", Labels: map[string]string{"en": "Owner Equity", "ar": "حقوق الملكية"}, Type: "equity", SystemRoleKey: "equity"},
			{Key: "ae.coa.4000", Code: "4000", Name: "Sales Revenue", Labels: map[string]string{"en": "Sales Revenue", "ar": "إيرادات المبيعات"}, Type: "revenue", SystemRoleKey: "sales_revenue"},
			{Key: "ae.coa.5000", Code: "5000", Name: "Cost of Goods Sold", Labels: map[string]string{"en": "Cost of Goods Sold", "ar": "تكلفة البضاعة المباعة"}, Type: "expense", SystemRoleKey: "cogs"},
			{Key: "ae.coa.6000", Code: "6000", Name: "Operating Expenses", Labels: map[string]string{"en": "Operating Expenses", "ar": "المصاريف التشغيلية"}, Type: "expense", SystemRoleKey: "operating_expense"},
		},
		TaxCategories: []LocaleTaxCategory{
			{Key: "ae.tax.s", Code: "S", Name: "Standard VAT 5%", TaxRate: 5.00, IsInclusive: false, GLRoleKey: "tax_payable", ComplianceCode: "S"},
			{Key: "ae.tax.z", Code: "Z", Name: "Zero Rated 0%", TaxRate: 0.00, IsInclusive: false, GLRoleKey: "tax_payable", ComplianceCode: "Z", ExemptionReason: "VATEX-AE-01"},
			{Key: "ae.tax.e", Code: "E", Name: "Exempt", TaxRate: 0.00, IsInclusive: false, GLRoleKey: "tax_payable", ComplianceCode: "E", ExemptionReason: "VATEX-AE-02"},
			{Key: "ae.tax.o", Code: "O", Name: "Out of Scope", TaxRate: 0.00, IsInclusive: false, GLRoleKey: "tax_payable", ComplianceCode: "O", ExemptionReason: "VATEX-AE-OOS"},
		},
		PaymentMethods: []LocalePaymentMethod{
			{Key: "ae.pm.cash", Code: "CASH", Name: "Cash", MethodKind: "instrument", InstrumentType: "cash", Provider: "cash", ClearingGLRoleKey: "cash", IsEnabledByDefault: true},
			{Key: "ae.pm.card", Code: "CARD", Name: "Card (CDO/Apple Pay)", MethodKind: "instrument", InstrumentType: "card", Provider: "geidea", ClearingGLRoleKey: "bank_clearing", IsEnabledByDefault: true},
			{Key: "ae.pm.payit", Code: "PAYIT", Name: "Payit (BNPL)", MethodKind: "gateway", InstrumentType: "bnpl", Provider: "payit", ClearingGLRoleKey: "bank_clearing", GatewayDisabledByDefault: true},
			{Key: "ae.pm.tabby", Code: "TABBY", Name: "Tabby (BNPL)", MethodKind: "gateway", InstrumentType: "bnpl", Provider: "tabby", ClearingGLRoleKey: "bank_clearing", GatewayDisabledByDefault: true},
			{Key: "ae.pm.tamara", Code: "TAMARA", Name: "Tamara (BNPL)", MethodKind: "gateway", InstrumentType: "bnpl", Provider: "tamara", ClearingGLRoleKey: "bank_clearing", GatewayDisabledByDefault: true},
		},
	}
}

