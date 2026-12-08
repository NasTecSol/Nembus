package grpc

import (
	"testing"

	"github.com/NasTecSol/nembus-core/grpc/syncpb"
)

func TestSortBatchEventsParentFirst(t *testing.T) {
	in := []*syncpb.SyncEvent{
		{Id: 1, EntityType: "pos_payments"},
		{Id: 2, EntityType: "sales_orders_v2"},
		{Id: 3, EntityType: "pos_transaction_lines"},
		{Id: 4, EntityType: "pos_transactions"},
		{Id: 5, EntityType: "cart_items"},
		{Id: 6, EntityType: "carts"},
	}

	got := sortBatchEventsParentFirst(in)
	wantOrder := []string{
		"carts",
		"cart_items",
		"pos_transactions",
		"pos_transaction_lines",
		"pos_payments",
		"sales_orders_v2",
	}
	for i, want := range wantOrder {
		if got[i].EntityType != want {
			t.Fatalf("position %d: got %q, want %q", i, got[i].EntityType, want)
		}
	}
}
