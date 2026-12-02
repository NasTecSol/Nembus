package middleware

import (
	"testing"
	"time"
)

func TestTenantErrorThrottle(t *testing.T) {
	th := newTenantErrorThrottle()
	base := time.Date(2026, 12, 2, 9, 0, 0, 0, time.UTC)

	// First error for slug logs immediately with 0 prior suppressed.
	ok, suppressed := th.shouldLog("nastecsol", base)
	if !ok || suppressed != 0 {
		t.Fatalf("first call: got (%v, %d), want (true, 0)", ok, suppressed)
	}

	// Subsequent calls within 60s are throttled.
	for i := 1; i <= 5; i++ {
		ok, suppressed = th.shouldLog("nastecsol", base.Add(time.Duration(i)*5*time.Second))
		if ok || suppressed != 0 {
			t.Fatalf("throttled call %d: got (%v, %d), want (false, 0)", i, ok, suppressed)
		}
	}

	// Independent slug is not affected.
	ok, suppressed = th.shouldLog("other-bad", base.Add(10*time.Second))
	if !ok || suppressed != 0 {
		t.Fatalf("independent slug: got (%v, %d), want (true, 0)", ok, suppressed)
	}

	// After window expires, logs again with prior suppressed count = 5.
	ok, suppressed = th.shouldLog("nastecsol", base.Add(tenantErrorLogThrottleWindow+time.Second))
	if !ok || suppressed != 5 {
		t.Fatalf("post-window call: got (%v, %d), want (true, 5)", ok, suppressed)
	}
}
