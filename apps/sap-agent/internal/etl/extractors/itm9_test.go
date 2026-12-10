package extractors

import (
	"errors"
	"testing"
)

func TestIsITM9Missing(t *testing.T) {
	if !isITM9Missing(errors.New("mssql: Invalid object name 'ITM9'.")) {
		t.Fatal("missing ITM9 table must allow ITM1 fallback")
	}
	for _, e := range []error{
		nil,
		errors.New("mssql: Invalid column name 'ReduceBy'."),
		errors.New("mssql: Invalid column name 'Auto'."),
		errors.New("context deadline exceeded"),
	} {
		if isITM9Missing(e) {
			t.Fatalf("error %v must NOT silently fall back to ITM1", e)
		}
	}
}
