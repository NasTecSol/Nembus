package handler

import (
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
)

func TestCustomerDisplayStatePublishAndLoopbackRead(t *testing.T) {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	r.POST("/state", PublishCustomerDisplayState)
	r.GET("/state", GetCustomerDisplayState)

	post := httptest.NewRecorder()
	postRequest := httptest.NewRequest("POST", "/state", strings.NewReader(`{"type":"CART_UPDATE","payload":{"items":[]}}`))
	postRequest.Header.Set("Content-Type", "application/json")
	r.ServeHTTP(post, postRequest)
	if post.Code != 200 {
		t.Fatalf("publish status=%d body=%s", post.Code, post.Body.String())
	}

	get := httptest.NewRecorder()
	getRequest := httptest.NewRequest("GET", "/state", nil)
	getRequest.RemoteAddr = "127.0.0.1:12345"
	r.ServeHTTP(get, getRequest)
	if get.Code != 200 || !strings.Contains(get.Body.String(), `"CART_UPDATE"`) {
		t.Fatalf("loopback read status=%d body=%s", get.Code, get.Body.String())
	}
}

func TestCustomerDisplayStateRejectsNonLoopback(t *testing.T) {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	r.GET("/state", GetCustomerDisplayState)
	response := httptest.NewRecorder()
	request := httptest.NewRequest("GET", "/state", nil)
	request.RemoteAddr = "192.168.1.50:12345"
	r.ServeHTTP(response, request)
	if response.Code != 403 {
		t.Fatalf("status=%d want 403", response.Code)
	}
}
