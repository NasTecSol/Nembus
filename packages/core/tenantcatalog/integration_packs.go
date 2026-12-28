package tenantcatalog

import "strings"

const IntegrationPackSAP = "sap"

// IntegrationPacks returns canonical opt-in integration packs. SAP is isolated:
// no SAP module/permission/policy/rule may be seeded for non-SAP tenants (M7
// enforces runtime; M1 establishes the contract).
func IntegrationPacks() map[string]IntegrationPack {
	return map[string]IntegrationPack{
		IntegrationPackSAP: {
			Code:        IntegrationPackSAP,
			Name:        "SAP Business One",
			Description: "SAP B1 staging/sync integration and control plane (opt-in only)",
			ModuleCodes: []string{"sap"},
		},
	}
}

func IntegrationPackByCode(code string) (IntegrationPack, bool) {
	p, ok := IntegrationPacks()[code]
	return p, ok
}

// SAPModuleCodes returns module codes owned exclusively by the SAP integration pack.
func SAPModuleCodes() []string {
	p, ok := IntegrationPacks()[IntegrationPackSAP]
	if !ok {
		return nil
	}
	out := make([]string, len(p.ModuleCodes))
	copy(out, p.ModuleCodes)
	return out
}

// IsSAPModule reports whether a module code is owned by the SAP integration pack.
func IsSAPModule(code string) bool {
	for _, c := range SAPModuleCodes() {
		if c == code {
			return true
		}
	}
	return false
}

// IsSAPPermissionCode reports whether a permission code belongs to the SAP
// integration pack (module access or CRUD). Non-SAP tenants must not receive these.
func IsSAPPermissionCode(code string) bool {
	code = strings.TrimSpace(code)
	if code == "" {
		return false
	}
	for _, mod := range SAPModuleCodes() {
		if code == mod+":access" || strings.HasPrefix(code, mod+":") {
			return true
		}
	}
	return false
}

// StripSAPPermissionsFromRoleTemplates returns a copy with SAP permission codes removed.
func StripSAPPermissionsFromRoleTemplates(templates []RoleTemplate) []RoleTemplate {
	out := make([]RoleTemplate, 0, len(templates))
	for _, rt := range templates {
		cp := rt
		if len(rt.Permissions) > 0 {
			filtered := make([]string, 0, len(rt.Permissions))
			for _, p := range rt.Permissions {
				if !IsSAPPermissionCode(p) {
					filtered = append(filtered, p)
				}
			}
			cp.Permissions = filtered
		}
		out = append(out, cp)
	}
	return out
}
