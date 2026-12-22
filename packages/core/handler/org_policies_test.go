package handler

import (
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/gin-gonic/gin"
)

func TestOrgPoliciesRejectsCrossOrganizationAccess(t *testing.T) {
	gin.SetMode(gin.TestMode)
	h := NewOrgPoliciesHandler(nil)
	engine := gin.New()
	engine.Use(func(c *gin.Context) {
		c.Set(string(middleware.OrgIDKey), int32(1))
	})
	engine.GET("/organizations/:id/policies", h.ListOrgPolicies)
	engine.PATCH("/organizations/:id/policies/:policyKey", h.UpdateOrgPolicy)

	cases := []struct {
		method string
		path   string
		body   string
	}{
		{"GET", "/organizations/2/policies", ""},
		{"PATCH", "/organizations/2/policies/pos.require_customer", `{"value":true}`},
	}
	for _, tc := range cases {
		rec := httptest.NewRecorder()
		req := httptest.NewRequest(tc.method, tc.path, strings.NewReader(tc.body))
		req.Header.Set("Content-Type", "application/json")
		engine.ServeHTTP(rec, req)
		if rec.Code != 403 {
			t.Fatalf("%s %s: got %d, want 403 (body=%s)", tc.method, tc.path, rec.Code, rec.Body.String())
		}
	}
}
