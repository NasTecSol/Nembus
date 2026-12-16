package handler

import (
	"encoding/json"
	"net"
	"net/http"
	"strings"
	"sync"

	"github.com/NasTecSol/nembus-core/utils"
	"github.com/gin-gonic/gin"
)

var customerDisplayState = struct {
	sync.RWMutex
	payload json.RawMessage
}{payload: json.RawMessage(`{"type":"CART_UPDATE","payload":null}`)}

// PublishCustomerDisplayState is called by the authenticated cashier POS.
func PublishCustomerDisplayState(c *gin.Context) {
	var payload json.RawMessage
	if err := c.ShouldBindJSON(&payload); err != nil || len(payload) == 0 || !json.Valid(payload) {
		c.JSON(http.StatusBadRequest, utils.NewResponse(http.StatusBadRequest, "valid display state is required", nil))
		return
	}
	customerDisplayState.Lock()
	customerDisplayState.payload = append(json.RawMessage(nil), payload...)
	customerDisplayState.Unlock()
	c.JSON(http.StatusOK, utils.NewResponse(http.StatusOK, "customer display state published", nil))
}

// GetCustomerDisplayState is intentionally loopback-only: the secondary-screen
// browser runs on the same cashier machine, while the POS server binds the LAN.
func GetCustomerDisplayState(c *gin.Context) {
	c.Header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
	c.Header("Pragma", "no-cache")
	host, _, err := net.SplitHostPort(c.Request.RemoteAddr)
	if err != nil || net.ParseIP(strings.Trim(host, "[]")) == nil || !net.ParseIP(strings.Trim(host, "[]")).IsLoopback() {
		c.JSON(http.StatusForbidden, gin.H{"error": "customer display state is available only on the cashier machine"})
		return
	}
	customerDisplayState.RLock()
	payload := append(json.RawMessage(nil), customerDisplayState.payload...)
	customerDisplayState.RUnlock()
	c.Data(http.StatusOK, "application/json", payload)
}
