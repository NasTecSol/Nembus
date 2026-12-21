package tenantprovision

import "github.com/NasTecSol/nembus-core/tenantcatalog"

// ProfileUIMetadata returns the organizations.metadata keys stamped on
// provision and rollout so the navigation API can serve the merged ui_config
// envelope (profile_code + ui_customization) for every surface.
func ProfileUIMetadata(code tenantcatalog.ProfileCode) map[string]any {
	out := map[string]any{"profile_code": string(code)}
	if ui, ok := tenantcatalog.UICustomization(code); ok {
		out["ui_customization"] = ui
	}
	return out
}
