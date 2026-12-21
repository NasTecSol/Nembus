-- Replicate organization approval policies so offline POS stock checks use cloud rules.
DROP TRIGGER IF EXISTS trg_change_log_approval_policies ON approval_policies;
CREATE TRIGGER trg_change_log_approval_policies AFTER INSERT OR UPDATE ON approval_policies
FOR EACH ROW EXECUTE FUNCTION trg_record_change_log('approval_policies');
INSERT INTO change_log (entity_type, entity_id, op, payload, changed_at)
SELECT 'approval_policies', p.id::text, 'INSERT', to_jsonb(p), now()
FROM approval_policies p
WHERE NOT EXISTS (SELECT 1 FROM change_log c WHERE c.entity_type='approval_policies' AND c.entity_id=p.id::text);

-- Local sale effects are kept until SAP confirms the corresponding inventory effect.
CREATE TABLE stock_sale_effects (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id INTEGER NOT NULL REFERENCES stores(id),
    product_id INTEGER NOT NULL REFERENCES products(id),
    product_variant_id INTEGER REFERENCES product_variants(id),
    source_type TEXT NOT NULL CHECK (source_type IN ('pos_transaction', 'sales_order_v2')),
    source_id UUID NOT NULL,
    source_line_id UUID NOT NULL,
    quantity NUMERIC(15,3) NOT NULL CHECK (quantity > 0),
    deducted_quantity NUMERIC(15,3) NOT NULL DEFAULT 0,
    settled_quantity NUMERIC(15,3) NOT NULL DEFAULT 0,
    cancelled_quantity NUMERIC(15,3) NOT NULL DEFAULT 0,
    sap_confirmed_quantity NUMERIC(15,3) NOT NULL DEFAULT 0,
    returned_quantity NUMERIC(15,3) NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (source_type, source_line_id),
    CHECK (deducted_quantity >= 0 AND settled_quantity >= 0 AND cancelled_quantity >= 0
        AND sap_confirmed_quantity >= 0 AND deducted_quantity + settled_quantity + cancelled_quantity <= quantity
        AND sap_confirmed_quantity <= deducted_quantity + settled_quantity
        AND returned_quantity >= 0 AND returned_quantity <= deducted_quantity + settled_quantity)
);
CREATE INDEX stock_sale_effects_fifo ON stock_sale_effects(store_id, product_id, product_variant_id, created_at, id);
CREATE TABLE stock_return_effects (
    return_line_id UUID PRIMARY KEY REFERENCES sales_return_lines(id),
    sale_effect_id UUID NOT NULL REFERENCES stock_sale_effects(id),
    released_quantity NUMERIC(15,3) NOT NULL,
    restored_quantity NUMERIC(15,3) NOT NULL,
    sap_confirmed_quantity NUMERIC(15,3) NOT NULL DEFAULT 0,
    CHECK (sap_confirmed_quantity >= 0 AND sap_confirmed_quantity <= restored_quantity),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE sap_stock_snapshots (
    store_id INTEGER NOT NULL REFERENCES stores(id),
    product_id INTEGER NOT NULL REFERENCES products(id),
    product_variant_id INTEGER REFERENCES product_variants(id),
    sap_on_hand NUMERIC(15,3) NOT NULL,
    sap_committed NUMERIC(15,3) NOT NULL DEFAULT 0,
    observed_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE NULLS NOT DISTINCT (store_id, product_id, product_variant_id)
);

CREATE FUNCTION fn_store_oversale_tracking(p_store INTEGER) RETURNS BOOLEAN
LANGUAGE sql STABLE AS $$
    SELECT COALESCE((SELECT metadata #> '{inventory_settings,oversale_tracking_enabled}' = 'true'::jsonb
        FROM stores WHERE id = p_store), false);
$$;

CREATE FUNCTION fn_order_oversale_tracking(p_order UUID) RETURNS BOOLEAN
LANGUAGE sql STABLE AS $$
    SELECT COALESCE((SELECT fn_store_oversale_tracking(store_id) AND LOWER(COALESCE(sales_channel, '')) <> 'pos'
        AND order_number NOT LIKE 'SO-SAP-%' AND NOT COALESCE(metadata ? 'sap_doc_entry',false)
        FROM sales_orders_v2 WHERE id = p_order), false);
$$;

-- The caller holds the stock row lock. Quantities are always in product base units.
CREATE FUNCTION fn_track_sale_line(p_type TEXT, p_source UUID, p_line UUID, p_store INTEGER,
    p_product INTEGER, p_variant INTEGER, p_qty NUMERIC) RETURNS VOID
LANGUAGE plpgsql AS $$
DECLARE
    v_stock inventory_stock%ROWTYPE;
    v_take NUMERIC(15,3);
    v_short NUMERIC(15,3);
BEGIN
    IF NOT EXISTS (SELECT 1 FROM products WHERE id=p_product AND COALESCE(track_inventory,true)) THEN RETURN; END IF;
    IF p_qty IS NULL OR p_qty <= 0 THEN RAISE EXCEPTION 'Invalid tracked sale quantity'; END IF;
    PERFORM pg_advisory_xact_lock(p_store,p_product);
    IF EXISTS (SELECT 1 FROM stock_sale_effects WHERE source_type=p_type AND source_line_id=p_line) THEN RETURN; END IF;
    INSERT INTO inventory_stock(product_id, product_variant_id, store_id, quantity_on_hand, quantity_allocated, quantity_available)
    SELECT p_product,p_variant,p_store,0,0,0 WHERE NOT EXISTS (SELECT 1 FROM inventory_stock
        WHERE product_id=p_product AND store_id=p_store AND product_variant_id IS NOT DISTINCT FROM p_variant)
    ON CONFLICT DO NOTHING;
    SELECT * INTO STRICT v_stock FROM inventory_stock WHERE product_id=p_product AND store_id=p_store
        AND product_variant_id IS NOT DISTINCT FROM p_variant FOR UPDATE;
    v_take := LEAST(p_qty, GREATEST(0, COALESCE(v_stock.quantity_on_hand,0)-COALESCE(v_stock.quantity_allocated,0)));
    v_short := p_qty-v_take;
    INSERT INTO stock_sale_effects(store_id,product_id,product_variant_id,source_type,source_id,source_line_id,quantity,deducted_quantity)
    VALUES(p_store,p_product,p_variant,p_type,p_source,p_line,p_qty,v_take);
    UPDATE inventory_stock SET quantity_on_hand=COALESCE(quantity_on_hand,0)-v_take,
        quantity_allocated=COALESCE(quantity_allocated,0)+v_short,
        quantity_available=GREATEST(0,COALESCE(quantity_on_hand,0)-v_take-COALESCE(quantity_allocated,0)-v_short),
        updated_at=now() WHERE id=v_stock.id;
    IF v_take > 0 THEN
        INSERT INTO stock_movements(movement_type,reference_type,reference_id,product_id,product_variant_id,from_store_id,quantity,status,metadata)
        VALUES('sale',p_type,p_source::text,p_product,p_variant,p_store,v_take,'completed',
            jsonb_build_object('stock_effect_line_id',p_line,'stock_tracking',true));
    END IF;
    IF v_short > 0 THEN
        INSERT INTO stock_movements(movement_type,reference_type,reference_id,product_id,product_variant_id,from_store_id,quantity,status,metadata)
        VALUES('oversale_allocation',p_type,p_source::text,p_product,p_variant,p_store,v_short,'completed',
            jsonb_build_object('stock_effect_line_id',p_line,'stock_tracking',true,'physical',false));
    END IF;
END;
$$;

-- A hold is created in the same transaction as the stock effects. It never grants upload permission.
CREATE FUNCTION fn_hold_tracked_sale(p_type TEXT, p_source UUID, p_store INTEGER) RETURNS VOID
LANGUAGE plpgsql AS $$
DECLARE
    v_org INTEGER;
    v_code TEXT;
    v_permission TEXT;
    v_items JSONB;
    v_payload JSONB;
    v_request BIGINT;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM stock_sale_effects WHERE source_type=p_type AND source_id=p_source
        AND quantity > deducted_quantity+settled_quantity+cancelled_quantity)
        AND NOT ((p_type='pos_transaction' AND EXISTS (SELECT 1 FROM pos_transactions WHERE id=p_source AND metadata->>'tracked_oversale'='true'))
        OR (p_type='sales_order_v2' AND EXISTS (SELECT 1 FROM sales_orders_v2 WHERE id=p_source AND metadata->>'tracked_oversale'='true')))
        THEN RETURN; END IF;
    SELECT organization_id,code INTO STRICT v_org,v_code FROM stores WHERE id=p_store;
    SELECT required_permission INTO v_permission FROM approval_policies WHERE organization_id=v_org
        AND domain='sap_invoice' AND action='stock_hold' AND is_enabled AND requires_approval FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'SAP stock hold policy is required for tracked oversales'; END IF;
    SELECT jsonb_agg(jsonb_build_object('product_id',x.product_id,'product_sku',COALESCE(v.variant_sku,p.sku),'product_name',p.name,
        'quantity',x.qty,'sap_on_hand',COALESCE(s.sap_on_hand,0)) ORDER BY x.product_id)
    INTO v_items FROM (SELECT product_id,product_variant_id,SUM(quantity) qty FROM stock_sale_effects
        WHERE source_type=p_type AND source_id=p_source GROUP BY product_id,product_variant_id) x
    JOIN products p ON p.id=x.product_id LEFT JOIN product_variants v ON v.id=x.product_variant_id
    LEFT JOIN sap_stock_snapshots s ON s.store_id=p_store AND s.product_id=x.product_id
        AND s.product_variant_id IS NOT DISTINCT FROM x.product_variant_id;
    v_payload := jsonb_build_object('store_id',p_store,'warehouse_code',v_code,'shortage_items',v_items,
        'reason','Store oversale requires SAP stock review','tracked_oversale',true);
    IF p_type='pos_transaction' THEN v_payload := v_payload || jsonb_build_object('transaction_id',p_source);
    ELSE v_payload := v_payload || jsonb_build_object('sales_order_id',p_source); END IF;
    SELECT id INTO v_request FROM approval_requests WHERE organization_id=v_org AND domain='sap_invoice'
        AND action='stock_hold' AND entity_type=p_type AND entity_id=p_source::text AND status IN ('pending','processing','approved')
        ORDER BY id DESC LIMIT 1 FOR UPDATE;
    IF v_request IS NULL THEN
        INSERT INTO approval_requests(organization_id,domain,action,entity_type,entity_id,required_permission,summary,payload,metadata)
        VALUES(v_org,'sap_invoice','stock_hold',p_type,p_source::text,v_permission,'Store oversale requires SAP stock review',v_payload,
            '{"tracked_oversale":true}'::jsonb) RETURNING id INTO v_request;
        INSERT INTO approval_request_logs(approval_request_id,action,notes,metadata)
        VALUES(v_request,'submitted','Store oversale requires SAP stock review','{"origin":"system"}'::jsonb);
    ELSIF EXISTS (SELECT 1 FROM approval_requests WHERE id=v_request AND status='pending') THEN
        UPDATE approval_requests SET payload=v_payload,updated_at=now() WHERE id=v_request;
    END IF;
    IF p_type='pos_transaction' THEN
        UPDATE pos_transactions SET metadata=COALESCE(metadata,'{}') || jsonb_build_object('sap_sync_state',
            CASE WHEN EXISTS (SELECT 1 FROM approval_requests WHERE id=v_request AND status='approved')
                AND metadata->>'sap_sync_state' IN ('approved_pending_upload','synced')
                THEN metadata->>'sap_sync_state' ELSE 'held_stock' END,
            'tracked_oversale',true,'stock_hold_payload',v_payload),updated_at=now() WHERE id=p_source
            ;
    ELSE
        UPDATE sales_orders_v2 SET metadata=COALESCE(metadata,'{}') || jsonb_build_object('sap_sync_state',
            CASE WHEN EXISTS (SELECT 1 FROM approval_requests WHERE id=v_request AND status='approved')
                AND metadata->>'sap_sync_state' IN ('approved_pending_upload','synced')
                THEN metadata->>'sap_sync_state' ELSE 'held_stock' END,
            'tracked_oversale',true,'stock_hold_payload',v_payload),updated_at=now() WHERE id=p_source
            ;
    END IF;
END;
$$;

CREATE FUNCTION fn_track_pos_line() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE v_store INTEGER; v_meta JSONB; v_status TEXT; v_type TEXT; v_qty NUMERIC; v_uom TEXT;
BEGIN
    SELECT store_id,metadata,status,transaction_type INTO v_store,v_meta,v_status,v_type FROM pos_transactions WHERE id=NEW.transaction_id FOR UPDATE;
    IF COALESCE(v_meta->>'tracked_inventory','false') <> 'true' OR v_status <> 'completed' OR COALESCE(v_type,'sale') <> 'sale' THEN RETURN NEW; END IF;
    v_qty := NEW.quantity;
    IF NEW.uom_id IS NOT NULL THEN
        SELECT code INTO v_uom FROM units_of_measure WHERE id=NEW.uom_id;
        IF v_uom IS NOT NULL THEN v_qty := fn_convert_uom_quantity(NEW.product_id,v_uom,NEW.quantity); END IF;
    END IF;
    PERFORM fn_track_sale_line('pos_transaction',NEW.transaction_id,NEW.id,v_store,NEW.product_id,NEW.product_variant_id,COALESCE(v_qty,NEW.quantity));
    IF (SELECT count(*) FROM pos_transaction_lines WHERE transaction_id=NEW.transaction_id)
       >= COALESCE(NULLIF(v_meta->>'tracked_inventory_expected_lines','')::integer, 2147483647) THEN
        PERFORM fn_hold_tracked_sale('pos_transaction',NEW.transaction_id,v_store);
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER trg_track_pos_line AFTER INSERT ON pos_transaction_lines FOR EACH ROW EXECUTE FUNCTION fn_track_pos_line();

CREATE FUNCTION fn_track_order_fulfillment() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE r RECORD; v_qty NUMERIC; v_uom TEXT;
BEGIN
    IF NOT fn_order_oversale_tracking(NEW.id) THEN RETURN NEW; END IF;
    -- Orders created before tracking was enabled may already own reservations.
    -- Release only this order's allocation before calculating its free stock.
    FOR r IN
        SELECT product_id,product_variant_id,sum(qty) qty FROM (
            SELECT product_id,product_variant_id,quantity qty FROM stock_movements
            WHERE movement_type='allocation' AND reference_type='sales_order'
              AND metadata->>'sales_order_id'=NEW.id::text AND from_store_id=NEW.store_id
            UNION ALL
            SELECT product_id,product_variant_id,quantity_reserved FROM stock_reservations
            WHERE reference_type='sales_order' AND reference_id=NEW.id::text
              AND store_id=NEW.store_id AND status='active'
        ) a GROUP BY product_id,product_variant_id ORDER BY product_id,product_variant_id
    LOOP
        UPDATE inventory_stock SET quantity_allocated=GREATEST(0,quantity_allocated-r.qty),
            quantity_available=GREATEST(0,quantity_on_hand-GREATEST(0,quantity_allocated-r.qty)),updated_at=now()
        WHERE store_id=NEW.store_id AND product_id=r.product_id AND product_variant_id IS NOT DISTINCT FROM r.product_variant_id;
    END LOOP;
    UPDATE stock_reservations SET status='fulfilled',updated_at=now() WHERE reference_type='sales_order'
        AND reference_id=NEW.id::text AND store_id=NEW.store_id AND status='active';
    FOR r IN SELECT * FROM sales_order_lines_v2 WHERE sales_order_id=NEW.id ORDER BY product_id,product_variant_id,id LOOP
        v_qty := COALESCE(NULLIF(r.quantity_fulfilled,0),r.quantity_ordered);
        IF r.uom_id IS NOT NULL THEN
            SELECT code INTO v_uom FROM units_of_measure WHERE id=r.uom_id;
            IF v_uom IS NOT NULL THEN v_qty := fn_convert_uom_quantity(r.product_id,v_uom,v_qty); END IF;
        END IF;
        IF v_qty > 0 THEN PERFORM fn_track_sale_line('sales_order_v2',NEW.id,r.id,NEW.store_id,r.product_id,r.product_variant_id,v_qty); END IF;
    END LOOP;
    PERFORM fn_hold_tracked_sale('sales_order_v2',NEW.id,NEW.store_id);
    RETURN NEW;
END;
$$;
CREATE TRIGGER trg_track_order_fulfillment AFTER UPDATE OF fulfillment_status ON sales_orders_v2
    FOR EACH ROW WHEN (OLD.fulfillment_status IS DISTINCT FROM NEW.fulfillment_status AND NEW.fulfillment_status='fulfilled')
    EXECUTE FUNCTION fn_track_order_fulfillment();

-- SAP balances are snapshots. The audit delta is informational and must not be
-- added to physical movement totals imported from SAP.
CREATE FUNCTION fn_apply_sap_stock_snapshot(p_store INTEGER, p_product INTEGER,
    p_on_hand NUMERIC, p_committed NUMERIC, p_variant INTEGER DEFAULT NULL) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE
    v_previous NUMERIC;
    v_old_committed NUMERIC := 0;
    v_stock inventory_stock%ROWTYPE;
    v_pending NUMERIC;
    v_outstanding NUMERIC;
    v_other NUMERIC;
    v_hand NUMERIC;
    v_alloc NUMERIC;
    v_take NUMERIC;
    r stock_sale_effects%ROWTYPE;
BEGIN
    SELECT * INTO STRICT v_stock FROM inventory_stock WHERE store_id=p_store AND product_id=p_product
        AND product_variant_id IS NOT DISTINCT FROM p_variant FOR UPDATE;
    SELECT sap_on_hand,sap_committed INTO v_previous,v_old_committed FROM sap_stock_snapshots
        WHERE store_id=p_store AND product_id=p_product AND product_variant_id IS NOT DISTINCT FROM p_variant;
    IF NOT FOUND THEN
        v_previous := p_on_hand;
        v_old_committed := p_committed;
    ELSIF v_previous IS DISTINCT FROM p_on_hand THEN
        INSERT INTO stock_movements(movement_type,reference_type,reference_id,product_id,product_variant_id,from_store_id,to_store_id,quantity,status,metadata)
        VALUES('sap_snapshot_delta','sap_inventory',p_store::text,p_product,p_variant,
            CASE WHEN p_on_hand<v_previous THEN p_store END,
            CASE WHEN p_on_hand>v_previous THEN p_store END,abs(p_on_hand-v_previous),'completed',
            jsonb_build_object('previous',v_previous,'current',p_on_hand,'reconciliation_only',true));
    END IF;
    INSERT INTO sap_stock_snapshots(store_id,product_id,product_variant_id,sap_on_hand,sap_committed)
    VALUES(p_store,p_product,p_variant,p_on_hand,p_committed)
    ON CONFLICT(store_id,product_id,product_variant_id) DO UPDATE SET sap_on_hand=excluded.sap_on_hand,
        sap_committed=excluded.sap_committed,updated_at=now();
    IF NOT fn_store_oversale_tracking(p_store) AND NOT EXISTS
        (SELECT 1 FROM stock_sale_effects WHERE store_id=p_store AND product_id=p_product
            AND product_variant_id IS NOT DISTINCT FROM p_variant) THEN RETURN; END IF;
    SELECT COALESCE(sum(deducted_quantity+settled_quantity-sap_confirmed_quantity-returned_quantity),0),
           COALESCE(sum(quantity-deducted_quantity-settled_quantity-cancelled_quantity),0)
    INTO v_pending,v_outstanding FROM stock_sale_effects
    WHERE store_id=p_store AND product_id=p_product AND product_variant_id IS NOT DISTINCT FROM p_variant;
    SELECT v_pending+COALESCE(sum(return_effect.sap_confirmed_quantity),0) INTO v_pending
    FROM stock_return_effects return_effect JOIN stock_sale_effects e ON e.id=return_effect.sale_effect_id
    WHERE e.store_id=p_store AND e.product_id=p_product AND e.product_variant_id IS NOT DISTINCT FROM p_variant;
    -- Retain local reservations beyond the previous SAP commitment and oversales.
    v_other := GREATEST(0,COALESCE(v_stock.quantity_allocated,0)-COALESCE(v_old_committed,0)-v_outstanding);
    v_hand := GREATEST(0,p_on_hand-v_pending);
    v_alloc := p_committed+v_other+v_outstanding;
    FOR r IN SELECT * FROM stock_sale_effects WHERE store_id=p_store AND product_id=p_product
        AND product_variant_id IS NOT DISTINCT FROM p_variant AND quantity>deducted_quantity+settled_quantity+cancelled_quantity
        ORDER BY created_at,id FOR UPDATE LOOP
        v_take := LEAST(r.quantity-r.deducted_quantity-r.settled_quantity-r.cancelled_quantity,
            GREATEST(0,v_hand-(v_alloc-v_outstanding)));
        IF v_take <= 0 THEN EXIT; END IF;
        UPDATE stock_sale_effects SET settled_quantity=settled_quantity+v_take,updated_at=now() WHERE id=r.id;
        v_hand:=v_hand-v_take; v_alloc:=v_alloc-v_take; v_outstanding:=v_outstanding-v_take;
        INSERT INTO stock_movements(movement_type,reference_type,reference_id,product_id,product_variant_id,from_store_id,quantity,status,metadata)
        VALUES('oversale_settlement',r.source_type,r.source_id::text,p_product,r.product_variant_id,p_store,v_take,'completed',
            jsonb_build_object('stock_effect_line_id',r.source_line_id,'stock_tracking',true));
    END LOOP;
    UPDATE inventory_stock SET quantity_on_hand=v_hand,quantity_allocated=v_alloc,
        quantity_available=GREATEST(0,v_hand-v_alloc),updated_at=now() WHERE id=v_stock.id;
END;
$$;

-- Cancelling releases the unfulfilled allocation. Physical returns remain in
-- the existing returns workflow.
CREATE FUNCTION fn_cancel_stock_sale(p_type TEXT,p_source UUID) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE r stock_sale_effects%ROWTYPE; v_qty NUMERIC;
BEGIN
    FOR r IN SELECT * FROM stock_sale_effects WHERE source_type=p_type AND source_id=p_source
        ORDER BY product_id,product_variant_id,id FOR UPDATE LOOP
        v_qty:=r.quantity-r.deducted_quantity-r.settled_quantity-r.cancelled_quantity;
        IF v_qty <= 0 THEN CONTINUE; END IF;
        UPDATE inventory_stock SET quantity_allocated=GREATEST(0,quantity_allocated-v_qty),
            quantity_available=GREATEST(0,quantity_on_hand-GREATEST(0,quantity_allocated-v_qty)),updated_at=now()
            WHERE store_id=r.store_id AND product_id=r.product_id AND product_variant_id IS NOT DISTINCT FROM r.product_variant_id;
        UPDATE stock_sale_effects SET cancelled_quantity=cancelled_quantity+v_qty,updated_at=now() WHERE id=r.id;
        INSERT INTO stock_movements(movement_type,reference_type,reference_id,product_id,product_variant_id,from_store_id,quantity,status,metadata)
        VALUES('oversale_cancelled',p_type,p_source::text,r.product_id,r.product_variant_id,r.store_id,v_qty,'completed',
            jsonb_build_object('stock_effect_line_id',r.source_line_id,'physical',false));
    END LOOP;
END;
$$;
CREATE FUNCTION fn_cancel_tracked_sale_trigger() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    IF TG_TABLE_NAME='pos_transactions' THEN PERFORM fn_cancel_stock_sale('pos_transaction',NEW.id);
    ELSE PERFORM fn_cancel_stock_sale('sales_order_v2',NEW.id); END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER trg_cancel_tracked_pos AFTER UPDATE OF status ON pos_transactions FOR EACH ROW
    WHEN (OLD.status IS DISTINCT FROM NEW.status AND NEW.status='voided') EXECUTE FUNCTION fn_cancel_tracked_sale_trigger();
CREATE TRIGGER trg_cancel_tracked_order AFTER UPDATE OF order_status ON sales_orders_v2 FOR EACH ROW
    WHEN (OLD.order_status IS DISTINCT FROM NEW.order_status AND NEW.order_status='cancelled') EXECUTE FUNCTION fn_cancel_tracked_sale_trigger();

-- Apply a good-condition return once. Outstanding units never entered physical
-- stock and therefore cannot be added back to it.
CREATE FUNCTION fn_apply_tracked_stock_return(p_line UUID,p_qty NUMERIC) RETURNS BOOLEAN LANGUAGE plpgsql AS $$
DECLARE l sales_return_lines%ROWTYPE; h sales_returns%ROWTYPE; e stock_sale_effects%ROWTYPE;
    v_release NUMERIC; v_restore NUMERIC;
BEGIN
    SELECT * INTO STRICT l FROM sales_return_lines WHERE id=p_line;
    SELECT * INTO STRICT h FROM sales_returns WHERE id=l.return_id;
    IF l.original_line_id IS NULL THEN
        IF EXISTS (SELECT 1 FROM pos_transactions WHERE id=h.original_transaction_id AND metadata->>'tracked_inventory'='true') THEN
            RAISE EXCEPTION 'A linked original line is required for a tracked return';
        END IF;
        RETURN false;
    END IF;
    SELECT * INTO e FROM stock_sale_effects WHERE source_type='pos_transaction' AND source_line_id=l.original_line_id;
    IF NOT FOUND THEN RETURN false; END IF;
    IF e.store_id<>h.store_id OR e.product_id<>l.product_id OR e.product_variant_id IS DISTINCT FROM l.product_variant_id
       OR (h.original_transaction_id IS NOT NULL AND e.source_id<>h.original_transaction_id) THEN
        RAISE EXCEPTION 'Return does not match tracked sale';
    END IF;
    PERFORM pg_advisory_xact_lock(e.store_id,e.product_id);
    SELECT * INTO STRICT e FROM stock_sale_effects WHERE id=e.id FOR UPDATE;
    IF EXISTS (SELECT 1 FROM stock_return_effects WHERE return_line_id=p_line) THEN RETURN true; END IF;
    IF p_qty IS NULL OR p_qty<=0 OR p_qty>e.quantity-e.cancelled_quantity-e.returned_quantity THEN
        RAISE EXCEPTION 'Return exceeds remaining tracked sale quantity';
    END IF;
    v_release:=LEAST(p_qty,e.quantity-e.deducted_quantity-e.settled_quantity-e.cancelled_quantity);
    v_restore:=p_qty-v_release;
    UPDATE stock_sale_effects SET cancelled_quantity=cancelled_quantity+v_release,
        returned_quantity=returned_quantity+v_restore,updated_at=now() WHERE id=e.id;
    UPDATE inventory_stock SET quantity_on_hand=quantity_on_hand+v_restore,
        quantity_allocated=GREATEST(0,quantity_allocated-v_release),
        quantity_available=GREATEST(0,quantity_on_hand+v_restore-GREATEST(0,quantity_allocated-v_release)),updated_at=now()
    WHERE store_id=e.store_id AND product_id=e.product_id AND product_variant_id IS NOT DISTINCT FROM e.product_variant_id;
    INSERT INTO stock_return_effects(return_line_id,sale_effect_id,released_quantity,restored_quantity)
    VALUES(p_line,e.id,v_release,v_restore);
    IF v_restore>0 THEN
        INSERT INTO stock_movements(movement_type,reference_type,reference_id,product_id,product_variant_id,to_store_id,quantity,status,metadata)
        VALUES('return','sales_return',h.id::text,e.product_id,e.product_variant_id,e.store_id,v_restore,'completed',
            jsonb_build_object('return_line_id',p_line,'stock_effect_line_id',e.source_line_id,'stock_tracking',true));
    END IF;
    IF v_release>0 THEN
        INSERT INTO stock_movements(movement_type,reference_type,reference_id,product_id,product_variant_id,from_store_id,quantity,status,metadata)
        VALUES('oversale_cancelled','sales_return',h.id::text,e.product_id,e.product_variant_id,e.store_id,v_release,'completed',
            jsonb_build_object('return_line_id',p_line,'stock_effect_line_id',e.source_line_id,'physical',false));
    END IF;
    RETURN true;
END;
$$;

CREATE FUNCTION fn_confirm_sap_stock_effects(p_store INTEGER,p_product INTEGER,p_proofs JSONB,p_variant INTEGER DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE proof JSONB; v_type TEXT; v_id UUID; v_entry TEXT; v_qty NUMERIC; v_actual NUMERIC; v_done NUMERIC;
BEGIN
    IF jsonb_typeof(p_proofs) <> 'array' THEN RAISE EXCEPTION 'Invalid SAP stock confirmations'; END IF;
    FOR proof IN SELECT value FROM jsonb_array_elements(p_proofs) LOOP
        v_type:=proof->>'source_type'; v_id:=(proof->>'source_id')::uuid;
        v_entry:=proof->>'doc_entry'; v_qty:=(proof->>'quantity')::numeric;
        IF v_type='sales_return' THEN
            IF NOT EXISTS (SELECT 1 FROM sales_returns WHERE id=v_id AND store_id=p_store
                AND metadata->>'sap_sync_state'='synced' AND metadata->>'sap_doc_entry'=v_entry) THEN CONTINUE; END IF;
            SELECT sum(r.restored_quantity),sum(r.sap_confirmed_quantity) INTO v_actual,v_done
            FROM stock_return_effects r JOIN sales_return_lines l ON l.id=r.return_line_id
            JOIN stock_sale_effects e ON e.id=r.sale_effect_id
            WHERE l.return_id=v_id AND e.store_id=p_store AND e.product_id=p_product
                AND e.product_variant_id IS NOT DISTINCT FROM p_variant;
            IF v_actual IS NULL OR v_actual<>v_qty OR v_done=v_actual THEN CONTINUE; END IF;
            UPDATE stock_return_effects r SET sap_confirmed_quantity=r.restored_quantity
            FROM sales_return_lines l,stock_sale_effects e
            WHERE r.return_line_id=l.id AND r.sale_effect_id=e.id AND l.return_id=v_id
                AND e.store_id=p_store AND e.product_id=p_product AND e.product_variant_id IS NOT DISTINCT FROM p_variant;
            INSERT INTO stock_movements(movement_type,reference_type,reference_id,product_id,product_variant_id,to_store_id,quantity,status,metadata)
            VALUES('sap_return_reconciliation',v_type,v_id::text,p_product,p_variant,p_store,v_actual-COALESCE(v_done,0),'completed',
                jsonb_build_object('sap_doc_entry',v_entry,'reconciliation_only',true));
            CONTINUE;
        END IF;
        IF v_type NOT IN ('pos_transaction','sales_order_v2') OR v_qty IS NULL OR v_qty<=0 THEN
            RAISE EXCEPTION 'Invalid SAP stock confirmation';
        END IF;
        IF v_type='pos_transaction' THEN
            IF NOT EXISTS (SELECT 1 FROM pos_transactions WHERE id=v_id AND store_id=p_store
                AND metadata->>'sap_sync_state'='synced' AND metadata->>'sap_doc_entry'=v_entry) THEN CONTINUE; END IF;
        ELSE
            IF NOT EXISTS (SELECT 1 FROM sales_orders_v2 WHERE id=v_id AND store_id=p_store
                AND metadata->>'sap_sync_state'='synced' AND metadata->>'sap_doc_entry'=v_entry) THEN CONTINUE; END IF;
        END IF;
        PERFORM 1 FROM stock_sale_effects WHERE store_id=p_store AND product_id=p_product
            AND product_variant_id IS NOT DISTINCT FROM p_variant AND source_type=v_type AND source_id=v_id ORDER BY id FOR UPDATE;
        SELECT sum(deducted_quantity+settled_quantity),sum(sap_confirmed_quantity) INTO v_actual,v_done
        FROM stock_sale_effects WHERE store_id=p_store AND product_id=p_product
            AND product_variant_id IS NOT DISTINCT FROM p_variant AND source_type=v_type AND source_id=v_id;
        IF v_actual IS NULL OR v_actual<>v_qty OR v_done=v_actual OR EXISTS (
            SELECT 1 FROM stock_sale_effects WHERE store_id=p_store AND product_id=p_product
            AND product_variant_id IS NOT DISTINCT FROM p_variant AND source_type=v_type AND source_id=v_id
            AND quantity<>deducted_quantity+settled_quantity+cancelled_quantity) THEN CONTINUE; END IF;
        UPDATE stock_sale_effects SET sap_confirmed_quantity=deducted_quantity+settled_quantity,updated_at=now()
        WHERE store_id=p_store AND product_id=p_product AND product_variant_id IS NOT DISTINCT FROM p_variant AND source_type=v_type AND source_id=v_id;
        INSERT INTO stock_movements(movement_type,reference_type,reference_id,product_id,product_variant_id,from_store_id,quantity,status,metadata)
        VALUES('sap_sale_reconciliation',v_type,v_id::text,p_product,p_variant,p_store,v_actual-COALESCE(v_done,0),'completed',
            jsonb_build_object('sap_doc_entry',v_entry,'reconciliation_only',true));
    END LOOP;
END;
$$;

CREATE FUNCTION fn_import_sap_stock(p_store INTEGER,p_product INTEGER,p_location INTEGER,
    p_hand NUMERIC,p_alloc NUMERIC,p_available NUMERIC,p_order NUMERIC,p_reorder NUMERIC,p_max NUMERIC,p_meta JSONB,
    p_variant INTEGER DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE v_observed TIMESTAMPTZ;
BEGIN
    PERFORM pg_advisory_xact_lock(p_store,p_product);
    v_observed:=NULLIF(p_meta->>'sap_observed_at','')::timestamptz;
    IF EXISTS (SELECT 1 FROM sap_stock_snapshots WHERE store_id=p_store AND product_id=p_product
        AND product_variant_id IS NOT DISTINCT FROM p_variant
        AND observed_at IS NOT NULL AND (v_observed IS NULL OR observed_at>v_observed)) THEN RETURN; END IF;
    -- Only a document-level ledger observation supplied with this SAP balance
    -- can retire a local deduction. Posting status alone is insufficient.
    PERFORM fn_confirm_sap_stock_effects(p_store,p_product,COALESCE(p_meta->'sap_confirmed_effects','[]'::jsonb),p_variant);
    INSERT INTO inventory_stock(product_id,product_variant_id,store_id,storage_location_id,quantity_on_hand,quantity_allocated,
        quantity_available,quantity_on_order,reorder_level,max_stock_level,metadata)
    SELECT p_product,p_variant,p_store,p_location,p_hand,p_alloc,p_available,p_order,p_reorder,p_max,COALESCE(p_meta,'{}')
    WHERE NOT EXISTS (SELECT 1 FROM inventory_stock WHERE product_id=p_product AND store_id=p_store
        AND product_variant_id IS NOT DISTINCT FROM p_variant)
    ON CONFLICT DO NOTHING;
    PERFORM fn_apply_sap_stock_snapshot(p_store,p_product,p_hand,p_alloc,p_variant);
    UPDATE inventory_stock SET storage_location_id=COALESCE(p_location,storage_location_id),
        quantity_on_order=p_order,reorder_level=p_reorder,max_stock_level=p_max,
        metadata=COALESCE(metadata,'{}') || (COALESCE(p_meta,'{}') - 'sap_confirmed_effects' - 'sap_observed_at'),
        quantity_on_hand=CASE WHEN NOT fn_store_oversale_tracking(p_store) AND NOT EXISTS
            (SELECT 1 FROM stock_sale_effects WHERE store_id=p_store AND product_id=p_product AND product_variant_id IS NOT DISTINCT FROM p_variant) THEN p_hand ELSE quantity_on_hand END,
        quantity_allocated=CASE WHEN NOT fn_store_oversale_tracking(p_store) AND NOT EXISTS
            (SELECT 1 FROM stock_sale_effects WHERE store_id=p_store AND product_id=p_product AND product_variant_id IS NOT DISTINCT FROM p_variant) THEN p_alloc ELSE quantity_allocated END,
        quantity_available=CASE WHEN NOT fn_store_oversale_tracking(p_store) AND NOT EXISTS
            (SELECT 1 FROM stock_sale_effects WHERE store_id=p_store AND product_id=p_product AND product_variant_id IS NOT DISTINCT FROM p_variant) THEN p_available ELSE quantity_available END,
        updated_at=now()
    WHERE store_id=p_store AND product_id=p_product AND product_variant_id IS NOT DISTINCT FROM p_variant;
    UPDATE sap_stock_snapshots SET observed_at=COALESCE(v_observed,observed_at)
    WHERE store_id=p_store AND product_id=p_product AND product_variant_id IS NOT DISTINCT FROM p_variant;
END;
$$;


-- The legacy trigger writes a generic return movement and updates inventory before
-- the tracked return function can apply physical and allocated quantities safely.
DROP TRIGGER IF EXISTS trg_process_sales_return ON sales_return_lines;

CREATE OR REPLACE VIEW vw_stock_movement_ledger AS
SELECT
    sm.id AS movement_id,
    sm.movement_date,
    COALESCE(sm.to_store_id, sm.from_store_id) AS store_id,
    s.name AS store_name,
    s.organization_id,
    sm.product_id,
    p.sku,
    p.name AS product_name,
    pb.barcode,
    pc.name AS category_name,
    sm.movement_type,
    sm.reference_type,
    sm.reference_id,
    sm.batch_number,
    sm.serial_number,
    CASE WHEN COALESCE(sm.metadata->>'reconciliation_only','false')='true' OR COALESCE(sm.metadata->>'physical','true')='false'
        THEN 0 WHEN sm.quantity > 0 THEN sm.quantity ELSE 0 END AS quantity_in,
    CASE WHEN COALESCE(sm.metadata->>'reconciliation_only','false')='true' OR COALESCE(sm.metadata->>'physical','true')='false'
        THEN 0 WHEN sm.quantity < 0 THEN ABS(sm.quantity) ELSE 0 END AS quantity_out,
    CASE WHEN COALESCE(sm.metadata->>'reconciliation_only','false')='true' OR COALESCE(sm.metadata->>'physical','true')='false'
        THEN 0::numeric(15,3) ELSE sm.quantity END AS net_quantity,
    COALESCE(sm.cost_per_unit, p.cost_price, 0) AS unit_cost,
    COALESCE(sm.total_value, sm.quantity * COALESCE(sm.cost_per_unit, p.cost_price, 0)) AS movement_value,
    SUM(CASE WHEN COALESCE(sm.metadata->>'reconciliation_only','false')='true' OR COALESCE(sm.metadata->>'physical','true')='false'
        THEN 0 ELSE sm.quantity END) OVER (
        PARTITION BY COALESCE(sm.to_store_id, sm.from_store_id), sm.product_id
        ORDER BY sm.movement_date, sm.id
        ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
    ) AS running_quantity,
    SUM(CASE WHEN COALESCE(sm.metadata->>'reconciliation_only','false')='true' OR COALESCE(sm.metadata->>'physical','true')='false'
        THEN 0 ELSE sm.quantity END) OVER (
        PARTITION BY COALESCE(sm.to_store_id, sm.from_store_id), sm.product_id
        ORDER BY sm.movement_date, sm.id
        ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
    ) * COALESCE(sm.cost_per_unit, p.cost_price, 0) AS running_valuation,
    sm.status,
    sm.metadata
FROM stock_movements sm
JOIN products p ON p.id = sm.product_id
LEFT JOIN product_barcodes pb ON pb.product_id = p.id AND pb.is_primary = true
LEFT JOIN product_categories pc ON pc.id = p.category_id
LEFT JOIN stores s ON s.id = COALESCE(sm.to_store_id, sm.from_store_id);

DROP TRIGGER IF EXISTS trg_deduct_inventory_on_fulfillment ON sales_orders_v2;
CREATE TRIGGER trg_deduct_inventory_on_fulfillment AFTER UPDATE ON sales_orders_v2
FOR EACH ROW WHEN (OLD.fulfillment_status IS DISTINCT FROM NEW.fulfillment_status AND NEW.fulfillment_status='fulfilled'
    AND NOT fn_order_oversale_tracking(NEW.id)
    AND NOT (COALESCE(NEW.sales_channel,'')='pos' AND COALESCE(NEW.metadata->>'tracked_inventory','false')='true'))
EXECUTE FUNCTION fn_trigger_deduct_inventory_on_fulfillment();
DROP TRIGGER IF EXISTS trg_allocate_inventory_on_order_line_insert ON sales_order_lines_v2;
CREATE TRIGGER trg_allocate_inventory_on_order_line_insert AFTER INSERT ON sales_order_lines_v2
FOR EACH ROW WHEN (NOT fn_order_oversale_tracking(NEW.sales_order_id))
EXECUTE FUNCTION fn_trigger_allocate_inventory_on_order_line();
