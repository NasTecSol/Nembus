package handler

import (
	"errors"
	"fmt"
	"net/http"
	"testing"

	"github.com/NasTecSol/nembus-core/usecase"
)

func TestZatcaGatewayStatus(t *testing.T) {
	tests := []struct {
		name           string
		err            error
		expectedStatus int
	}{
		{
			name:           "Disabled error returns Conflict",
			err:            usecase.ErrZatcaDisabled,
			expectedStatus: http.StatusConflict,
		},
		{
			name:           "Wrapped disabled error returns Conflict",
			err:            fmt.Errorf("submit order: %w", usecase.ErrZatcaDisabled),
			expectedStatus: http.StatusConflict,
		},
		{
			name:           "Generic error returns Bad Gateway",
			err:            errors.New("gateway unreachable"),
			expectedStatus: http.StatusBadGateway,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := zatcaGatewayStatus(tt.err)
			if got != tt.expectedStatus {
				t.Errorf("zatcaGatewayStatus() = %v, want %v", got, tt.expectedStatus)
			}
		})
	}
}
