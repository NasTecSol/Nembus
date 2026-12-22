package router

import (
	"os"
	"testing"

	"github.com/NasTecSol/nembus-core/middleware"
)

// TestMain provisions the shared M2M key for the package's tests; production
// deployments supply it via the M2M_API_KEY environment variable.
func TestMain(m *testing.M) {
	middleware.M2MAPIKey = "test-m2m-key"
	os.Exit(m.Run())
}
