package middleware

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
)

type storeMismatchResp struct {
	Code    string `json:"code"`
	Message string `json:"message"`
	Data    struct {
		BoundStoreID     int32 `json:"bound_store_id"`
		RequestedStoreID int32 `json:"requested_store_id"`
	} `json:"data"`
}

func TestLocalStoreBindingGuard_MatchingBodyPassesAndRestoresBody(t *testing.T) {
	gin.SetMode(gin.TestMode)

	r := gin.New()
	r.Use(LocalStoreBindingGuard(func(ctx context.Context) (int32, error) {
		return 1, nil
	}))

	var receivedBody string
	handlerCalled := false
	r.POST("/api/pos/transactions", func(c *gin.Context) {
		handlerCalled = true
		b, err := io.ReadAll(c.Request.Body)
		if err != nil {
			t.Fatalf("failed reading restored body: %v", err)
		}
		receivedBody = string(b)
		c.Status(http.StatusCreated)
	})

	payload := `{"store_id":1,"total":40.00,"items":[{"sku":"INV01603","qty":1}]}`
	req := httptest.NewRequest(http.MethodPost, "/api/pos/transactions", strings.NewReader(payload))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()

	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusCreated {
		t.Fatalf("expected status 201, got %d (body: %s)", rec.Code, rec.Body.String())
	}
	if !handlerCalled {
		t.Fatal("expected downstream handler to be called")
	}
	if receivedBody != payload {
		t.Fatalf("expected downstream handler to receive exact body %q, got %q", payload, receivedBody)
	}
}

func TestLocalStoreBindingGuard_MismatchInBodyNumericAndString(t *testing.T) {
	gin.SetMode(gin.TestMode)

	cases := []struct {
		name    string
		method  string
		path    string
		payload string
	}{
		{
			name:    "numeric store_id in body",
			method:  http.MethodPost,
			path:    "/api/restaurant/orders/42/settle",
			payload: `{"store_id":133,"amount":40.00}`,
		},
		{
			name:    "string store_id in body",
			method:  http.MethodPut,
			path:    "/api/carts/99/checkout",
			payload: `{"store_id":"133","note":"test"}`,
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			r := gin.New()
			r.Use(LocalStoreBindingGuard(func(ctx context.Context) (int32, error) {
				return 1, nil
			}))

			handlerCalled := false
			r.Handle(tc.method, tc.path, func(c *gin.Context) {
				handlerCalled = true
				c.Status(http.StatusOK)
			})

			req := httptest.NewRequest(tc.method, tc.path, strings.NewReader(tc.payload))
			req.Header.Set("Content-Type", "application/json")
			rec := httptest.NewRecorder()

			r.ServeHTTP(rec, req)

			if rec.Code != http.StatusConflict {
				t.Fatalf("expected status 409, got %d (body: %s)", rec.Code, rec.Body.String())
			}
			if handlerCalled {
				t.Fatal("expected downstream handler to be blocked")
			}

			var resp storeMismatchResp
			if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
				t.Fatalf("failed to unmarshal 409 response: %v", err)
			}
			if resp.Code != StoreBindingMismatchCode {
				t.Fatalf("expected code %q, got %q", StoreBindingMismatchCode, resp.Code)
			}
			wantMsg := "This terminal is bound to store 1, cannot write records for store 133. Ask an admin to switch store and re-bind this terminal."
			if resp.Message != wantMsg {
				t.Fatalf("expected message %q, got %q", wantMsg, resp.Message)
			}
			if resp.Data.BoundStoreID != 1 || resp.Data.RequestedStoreID != 133 {
				t.Fatalf("unexpected data payload: %+v", resp.Data)
			}
		})
	}
}

func TestLocalStoreBindingGuard_MismatchInQueryParam(t *testing.T) {
	gin.SetMode(gin.TestMode)

	r := gin.New()
	r.Use(LocalStoreBindingGuard(func(ctx context.Context) (int32, error) {
		return 1, nil
	}))

	handlerCalled := false
	r.PATCH("/api/cashier-sessions/10", func(c *gin.Context) {
		handlerCalled = true
		c.Status(http.StatusOK)
	})

	req := httptest.NewRequest(http.MethodPatch, "/api/cashier-sessions/10?store_id=133", nil)
	rec := httptest.NewRecorder()

	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusConflict {
		t.Fatalf("expected status 409, got %d (body: %s)", rec.Code, rec.Body.String())
	}
	if handlerCalled {
		t.Fatal("expected downstream handler to be blocked")
	}

	var resp storeMismatchResp
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("failed to unmarshal 409 response: %v", err)
	}
	if resp.Code != StoreBindingMismatchCode || resp.Data.BoundStoreID != 1 || resp.Data.RequestedStoreID != 133 {
		t.Fatalf("unexpected mismatch response: %+v", resp)
	}
}

func TestLocalStoreBindingGuard_MismatchInPathParam(t *testing.T) {
	gin.SetMode(gin.TestMode)

	r := gin.New()
	guard := LocalStoreBindingGuard(func(ctx context.Context) (int32, error) {
		return 1, nil
	})

	handlerCalled := false
	r.DELETE("/api/orders/:store_id/:order_id", guard, func(c *gin.Context) {
		handlerCalled = true
		c.Status(http.StatusNoContent)
	})

	req := httptest.NewRequest(http.MethodDelete, "/api/orders/133/9001", nil)
	rec := httptest.NewRecorder()

	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusConflict {
		t.Fatalf("expected status 409, got %d (body: %s)", rec.Code, rec.Body.String())
	}
	if handlerCalled {
		t.Fatal("expected downstream handler to be blocked")
	}

	var resp storeMismatchResp
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("failed to unmarshal 409 response: %v", err)
	}
	if resp.Code != StoreBindingMismatchCode || resp.Data.BoundStoreID != 1 || resp.Data.RequestedStoreID != 133 {
		t.Fatalf("unexpected mismatch response: %+v", resp)
	}
}

func TestLocalStoreBindingGuard_ReadOnlyAndUnmatchedPathsPassThrough(t *testing.T) {
	gin.SetMode(gin.TestMode)

	r := gin.New()
	r.Use(LocalStoreBindingGuard(func(ctx context.Context) (int32, error) {
		return 1, nil
	}))

	r.GET("/api/pos/transactions", func(c *gin.Context) {
		c.Status(http.StatusOK)
	})
	r.POST("/api/products", func(c *gin.Context) {
		c.Status(http.StatusCreated)
	})
	r.POST("/api/orders-report", func(c *gin.Context) {
		c.Status(http.StatusOK)
	})

	// GET with mismatched store_id must pass through
	req := httptest.NewRequest(http.MethodGet, "/api/pos/transactions?store_id=133", nil)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected GET to pass through with 200, got %d", rec.Code)
	}

	// Non-matching path with mismatched store_id must pass through
	req = httptest.NewRequest(http.MethodPost, "/api/products", strings.NewReader(`{"store_id":133}`))
	rec = httptest.NewRecorder()
	r.ServeHTTP(rec, req)
	if rec.Code != http.StatusCreated {
		t.Fatalf("expected non-matching path to pass through with 201, got %d", rec.Code)
	}

	// Prefix boundary check: /api/orders-report should NOT match /api/orders
	req = httptest.NewRequest(http.MethodPost, "/api/orders-report", strings.NewReader(`{"store_id":133}`))
	rec = httptest.NewRecorder()
	r.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected /api/orders-report to pass through with 200, got %d", rec.Code)
	}
}

func TestLocalStoreBindingGuard_UnboundOrResolverErrorPassesThrough(t *testing.T) {
	gin.SetMode(gin.TestMode)

	cases := []struct {
		name     string
		resolver func(ctx context.Context) (int32, error)
	}{
		{
			name: "boundStoreID is zero",
			resolver: func(ctx context.Context) (int32, error) {
				return 0, nil
			},
		},
		{
			name: "resolver returns error",
			resolver: func(ctx context.Context) (int32, error) {
				return 0, errors.New("db unavailable")
			},
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			r := gin.New()
			r.Use(LocalStoreBindingGuard(tc.resolver))
			r.POST("/api/pos/payments", func(c *gin.Context) {
				c.Status(http.StatusCreated)
			})

			req := httptest.NewRequest(http.MethodPost, "/api/pos/payments", strings.NewReader(`{"store_id":133}`))
			rec := httptest.NewRecorder()
			r.ServeHTTP(rec, req)

			if rec.Code != http.StatusCreated {
				t.Fatalf("expected status 201, got %d", rec.Code)
			}
		})
	}
}

func TestLocalStoreBindingGuard_OversizedBodyRestoredUntouched(t *testing.T) {
	gin.SetMode(gin.TestMode)

	r := gin.New()
	r.Use(LocalStoreBindingGuard(func(ctx context.Context) (int32, error) {
		return 1, nil
	}))

	oversized := bytes.Repeat([]byte("a"), maxStoreGuardBodyBytes+128)
	var receivedLen int
	r.POST("/api/pos/returns", func(c *gin.Context) {
		b, err := io.ReadAll(c.Request.Body)
		if err != nil {
			t.Fatalf("failed reading oversized body: %v", err)
		}
		receivedLen = len(b)
		c.Status(http.StatusOK)
	})

	req := httptest.NewRequest(http.MethodPost, "/api/pos/returns", bytes.NewReader(oversized))
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected status 200, got %d", rec.Code)
	}
	if receivedLen != len(oversized) {
		t.Fatalf("expected downstream handler to receive %d bytes, got %d", len(oversized), receivedLen)
	}
}

func TestLocalStoreBindingGuard_RestaurantCartsMismatch(t *testing.T) {
	gin.SetMode(gin.TestMode)

	r := gin.New()
	r.Use(LocalStoreBindingGuard(func(ctx context.Context) (int32, error) {
		return 1, nil
	}))

	handlerCalled := false
	r.POST("/api/restaurant/carts", func(c *gin.Context) {
		handlerCalled = true
		c.Status(http.StatusCreated)
	})

	req := httptest.NewRequest(http.MethodPost, "/api/restaurant/carts", strings.NewReader(`{"store_id":133,"table_id":5}`))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()

	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusConflict {
		t.Fatalf("expected status 409, got %d (body: %s)", rec.Code, rec.Body.String())
	}
	if handlerCalled {
		t.Fatal("expected downstream handler to be blocked")
	}

	var resp storeMismatchResp
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("failed to unmarshal 409 response: %v", err)
	}
	if resp.Code != StoreBindingMismatchCode || resp.Data.BoundStoreID != 1 || resp.Data.RequestedStoreID != 133 {
		t.Fatalf("unexpected mismatch response: %+v", resp)
	}
}

func TestLocalStoreBindingGuard_MatchingQueryParamCannotMaskMismatchedBody(t *testing.T) {
	gin.SetMode(gin.TestMode)

	r := gin.New()
	r.Use(LocalStoreBindingGuard(func(ctx context.Context) (int32, error) {
		return 1, nil
	}))

	handlerCalled := false
	r.POST("/api/pos/transactions", func(c *gin.Context) {
		handlerCalled = true
		c.Status(http.StatusCreated)
	})

	req := httptest.NewRequest(http.MethodPost, "/api/pos/transactions?store_id=1", strings.NewReader(`{"store_id":133,"total":25.00}`))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()

	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusConflict {
		t.Fatalf("expected status 409 when query matches but body mismatches, got %d (body: %s)", rec.Code, rec.Body.String())
	}
	if handlerCalled {
		t.Fatal("expected downstream handler to be blocked")
	}

	var resp storeMismatchResp
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("failed to unmarshal 409 response: %v", err)
	}
	if resp.Code != StoreBindingMismatchCode || resp.Data.BoundStoreID != 1 || resp.Data.RequestedStoreID != 133 {
		t.Fatalf("unexpected mismatch response: %+v", resp)
	}
}
