package repository

import "context"

// RestoreOpenCashierSession inserts one Cloud-confirmed open session into a
// cloned POS database without queueing it as a new POS-to-Cloud write.
func (q *Queries) RestoreOpenCashierSession(ctx context.Context, payload []byte) error {
	_, err := q.db.Exec(ctx, `
		WITH suppress AS MATERIALIZED (
			SELECT set_config('nembus.sync_applier', 'true', true)
		), source AS MATERIALIZED (
			SELECT (jsonb_populate_record(NULL::cashier_sessions, $1::jsonb)).*
		)
		INSERT INTO cashier_sessions
		SELECT source.* FROM source CROSS JOIN suppress
		WHERE source.status = 'open'
		  AND source.id IS NOT NULL
		  AND source.cashier_id IS NOT NULL
		  AND source.pos_terminal_id IS NOT NULL
		ON CONFLICT (id) DO NOTHING
	`, payload)
	return err
}
