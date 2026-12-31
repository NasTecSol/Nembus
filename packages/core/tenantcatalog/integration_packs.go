package tenantcatalog

import "strings"

const (
	IntegrationPackZATCA = "zatca"
	IntegrationPackFBR   = "fbr"
	IntegrationPackSAP   = "sap"
)

// IntegrationPackOrder returns the canonical deterministic order of the three
// opt-in integration packs.
func IntegrationPackOrder() []string {
	return []string{IntegrationPackZATCA, IntegrationPackFBR, IntegrationPackSAP}
}

// IntegrationPacks returns the canonical opt-in integration packs. All three
// integrations (zatca, fbr, sap) are opt-in only: no module, permission,
// policy, approval policy, notification event/template/rule, or menu owned by
// an integration pack may leak into a tenant that has not enabled that pack.
func IntegrationPacks() map[string]IntegrationPack {
	return map[string]IntegrationPack{
		IntegrationPackZATCA: {
			Code:        IntegrationPackZATCA,
			Name:        "ZATCA E-Invoicing",
			Description: "Saudi ZATCA Phase 2 e-invoicing submission and clearance (opt-in only)",
			ModuleCodes: []string{"zatca"},
		},
		IntegrationPackFBR: {
			Code:        IntegrationPackFBR,
			Name:        "FBR E-Invoicing",
			Description: "Pakistan FBR digital invoicing and statutory compliance reporting (opt-in only)",
			ModuleCodes: []string{"fbr"},
		},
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

// PackModuleCodes returns a copy of the module codes owned by the given pack.
func PackModuleCodes(pack string) []string {
	p, ok := IntegrationPacks()[pack]
	if !ok {
		return nil
	}
	out := make([]string, len(p.ModuleCodes))
	copy(out, p.ModuleCodes)
	return out
}

// IntegrationModuleCodes returns every module code owned by any integration
// pack, in canonical pack order.
func IntegrationModuleCodes() []string {
	var out []string
	for _, code := range IntegrationPackOrder() {
		out = append(out, PackModuleCodes(code)...)
	}
	return out
}

// IsIntegrationModule reports whether a module code is owned by an integration pack.
func IsIntegrationModule(code string) bool {
	_, ok := IntegrationPackForModule(code)
	return ok
}

// IntegrationPackForModule returns the integration pack that owns module code.
func IntegrationPackForModule(code string) (string, bool) {
	for _, pack := range IntegrationPackOrder() {
		for _, m := range PackModuleCodes(pack) {
			if m == code {
				return pack, true
			}
		}
	}
	return "", false
}

// IsIntegrationPermissionCode reports whether a permission code belongs to any
// integration pack (module access or CRUD). Non-entitled tenants must never
// receive these permissions.
func IsIntegrationPermissionCode(code string) bool {
	code = strings.TrimSpace(code)
	if code == "" {
		return false
	}
	for _, mod := range IntegrationModuleCodes() {
		if code == mod+":access" || strings.HasPrefix(code, mod+":") {
			return true
		}
	}
	return false
}

// IntegrationPackForPermissionCode returns the integration pack owning a
// permission code (e.g. "zatca:view" -> "zatca").
func IntegrationPackForPermissionCode(code string) (string, bool) {
	code = strings.TrimSpace(code)
	if code == "" {
		return "", false
	}
	for _, pack := range IntegrationPackOrder() {
		for _, mod := range PackModuleCodes(pack) {
			if code == mod+":access" || strings.HasPrefix(code, mod+":") {
				return pack, true
			}
		}
	}
	return "", false
}

// StripIntegrationPermissionsFromRoleTemplates returns a copy with every
// integration-owned permission code removed.
func StripIntegrationPermissionsFromRoleTemplates(templates []RoleTemplate) []RoleTemplate {
	out := make([]RoleTemplate, 0, len(templates))
	for _, rt := range templates {
		cp := rt
		if len(rt.Permissions) > 0 {
			filtered := make([]string, 0, len(rt.Permissions))
			for _, p := range rt.Permissions {
				if !IsIntegrationPermissionCode(p) {
					filtered = append(filtered, p)
				}
			}
			cp.Permissions = filtered
		}
		out = append(out, cp)
	}
	return out
}

// StripIntegrationModules returns a copy with every integration-owned module
// removed.
func StripIntegrationModules(modules []GoldenModule) []GoldenModule {
	out := make([]GoldenModule, 0, len(modules))
	for _, m := range modules {
		if IsIntegrationModule(m.Code) {
			continue
		}
		out = append(out, m)
	}
	return out
}

// normalizeIntegrationSet returns the set of known enabled pack codes.
func normalizeIntegrationSet(enabled []string) map[string]bool {
	out := make(map[string]bool, len(enabled))
	packs := IntegrationPacks()
	for _, raw := range enabled {
		code := strings.ToLower(strings.TrimSpace(raw))
		if code == "" {
			continue
		}
		if _, ok := packs[code]; ok {
			out[code] = true
		}
	}
	return out
}

// normalizeIntegrationList returns the canonical ordered list of enabled packs.
func normalizeIntegrationList(enabled []string) []string {
	set := normalizeIntegrationSet(enabled)
	out := make([]string, 0, len(set))
	for _, code := range IntegrationPackOrder() {
		if set[code] {
			out = append(out, code)
		}
	}
	return out
}

// integrationModuleEnabledFor reports whether moduleCode may be used given the
// enabled pack set. Non-integration modules are always permitted.
func integrationModuleEnabledFor(moduleCode string, enabled map[string]bool) bool {
	pack, ok := IntegrationPackForModule(moduleCode)
	if !ok {
		return true
	}
	return enabled[pack]
}

// integrationPermissionEnabledFor reports whether permissionCode may be used
// given the enabled pack set. Non-integration permissions are always permitted.
func integrationPermissionEnabledFor(permissionCode string, enabled map[string]bool) bool {
	pack, ok := IntegrationPackForPermissionCode(permissionCode)
	if !ok {
		return true
	}
	return enabled[pack]
}

// --- SAP compatibility helpers (kept for callers pinned to SAP names) ---

// SAPModuleCodes returns module codes owned exclusively by the SAP integration pack.
func SAPModuleCodes() []string { return PackModuleCodes(IntegrationPackSAP) }

// IsSAPModule reports whether a module code is owned by the SAP integration pack.
func IsSAPModule(code string) bool { return IntegrationPackForModuleIs(code, IntegrationPackSAP) }

// IsSAPPermissionCode reports whether a permission code belongs to the SAP pack.
func IsSAPPermissionCode(code string) bool { return permissionBelongsToPack(code, IntegrationPackSAP) }

// StripSAPPermissionsFromRoleTemplates returns a copy with SAP permissions removed.
func StripSAPPermissionsFromRoleTemplates(templates []RoleTemplate) []RoleTemplate {
	return StripIntegrationPermissionsFromRoleTemplates(templates)
}

func IntegrationPackForModuleIs(code, pack string) bool {
	owner, ok := IntegrationPackForModule(code)
	return ok && owner == pack
}

func permissionBelongsToPack(code, pack string) bool {
	owner, ok := IntegrationPackForPermissionCode(code)
	return ok && owner == pack
}
