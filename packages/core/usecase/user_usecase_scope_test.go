package usecase

import "testing"

func TestResolveRoleScope_DefaultsMissingScope(t *testing.T) {
	storeID := int32(7)
	cases := []struct {
		name     string
		meta     map[string]interface{}
		storeID  *int32
		expected string
	}{
		{name: "explicit own", meta: map[string]interface{}{"scope": "own"}, storeID: &storeID, expected: "own"},
		{name: "explicit all", meta: map[string]interface{}{"scope": "all"}, storeID: nil, expected: "all"},
		{name: "missing scope with store defaults to own", meta: map[string]interface{}{}, storeID: &storeID, expected: "own"},
		{name: "missing scope without store defaults to all", meta: map[string]interface{}{}, storeID: nil, expected: "all"},
		{name: "nil meta with store defaults to own", meta: nil, storeID: &storeID, expected: "own"},
		{name: "empty scope with store defaults to own", meta: map[string]interface{}{"scope": ""}, storeID: &storeID, expected: "own"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := resolveRoleScope(tc.meta, tc.storeID); got != tc.expected {
				t.Fatalf("resolveRoleScope()=%q want %q", got, tc.expected)
			}
		})
	}
}
