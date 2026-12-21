-- Run against a migrated PostgreSQL database. All fixtures are rolled back.
BEGIN;
DO $$
DECLARE
    org INTEGER; store_a INTEGER; store_b INTEGER; product INTEGER;
    cashier INTEGER; terminal INTEGER; sess UUID; sale UUID:=gen_random_uuid();
    line_id UUID:=gen_random_uuid(); req BIGINT; n NUMERIC; a NUMERIC; h NUMERIC; before_count BIGINT;
    ret UUID:=gen_random_uuid(); ret_line UUID:=gen_random_uuid(); variant INTEGER; proof JSONB;
BEGIN
    INSERT INTO organizations(name,code) VALUES('Stock test','STOCK-TEST-'||gen_random_uuid()) RETURNING id INTO org;
    INSERT INTO stores(organization_id,name,code,metadata) VALUES(org,'A','A','{"inventory_settings":{"oversale_tracking_enabled":true}}') RETURNING id INTO store_a;
    INSERT INTO stores(organization_id,name,code) VALUES(org,'B','B') RETURNING id INTO store_b;
    INSERT INTO approval_policies(organization_id,domain,action,required_permission)
        VALUES(org,'sap_invoice','stock_hold','review');
    INSERT INTO products(organization_id,sku,name) VALUES(org,'TEA','Tea') RETURNING id INTO product;
    INSERT INTO users(organization_id,username,email,password_hash)
        VALUES(org,'stock-test-'||gen_random_uuid(),gen_random_uuid()||'@example.invalid','unused') RETURNING id INTO cashier;
    INSERT INTO cashiers(user_id,store_id,cashier_code) VALUES(cashier,store_a,'C') RETURNING id INTO cashier;
    INSERT INTO pos_terminals(store_id,terminal_code) VALUES(store_a,'T') RETURNING id INTO terminal;
    INSERT INTO cashier_sessions(cashier_id,pos_terminal_id,session_number) VALUES(cashier,terminal,'S') RETURNING id INTO sess;
    PERFORM fn_import_sap_stock(store_a,product,NULL,5,0,5,0,0,0,'{}');
    PERFORM fn_import_sap_stock(store_b,product,NULL,20,0,20,0,0,0,'{}');
    IF fn_store_oversale_tracking(store_b) THEN RAISE EXCEPTION 'Store B must default off'; END IF;
    INSERT INTO pos_transactions(id,store_id,cashier_id,cashier_session_id,pos_terminal_id,transaction_number,transaction_type,metadata)
        VALUES(sale,store_a,cashier,sess,terminal,'TEST-'||sale,'sale','{"tracked_inventory":true,"tracked_inventory_expected_lines":1}');
    INSERT INTO pos_transaction_lines(id,transaction_id,product_id,quantity,unit_price,subtotal)
        VALUES(line_id,sale,product,8,1,8);
    SELECT quantity_on_hand,quantity_allocated INTO h,a FROM inventory_stock WHERE store_id=store_a AND product_id=product AND product_variant_id IS NULL;
    IF h<>0 OR a<>3 THEN RAISE EXCEPTION 'Expected hand 0 allocated 3, got % %',h,a; END IF;
    SELECT id INTO STRICT req FROM approval_requests WHERE organization_id=org AND entity_id=sale::text AND status='pending';
    PERFORM fn_import_sap_stock(store_b,product,NULL,30,0,30,0,0,0,'{}');
    SELECT settled_quantity INTO n FROM stock_sale_effects WHERE source_line_id=line_id;
    IF n<>0 THEN RAISE EXCEPTION 'Other store settled allocation'; END IF;
    PERFORM fn_import_sap_stock(store_a,product,NULL,7,0,7,0,0,0,'{}');
    SELECT settled_quantity INTO n FROM stock_sale_effects WHERE source_line_id=line_id;
    IF n<>2 THEN RAISE EXCEPTION 'Expected partial settlement 2, got %',n; END IF;
    PERFORM fn_import_sap_stock(store_a,product,NULL,10,0,10,0,0,0,'{}');
    SELECT settled_quantity INTO n FROM stock_sale_effects WHERE source_line_id=line_id;
    IF n<>3 THEN RAISE EXCEPTION 'Expected full settlement 3, got %',n; END IF;
    IF (SELECT status FROM approval_requests WHERE id=req)<>'pending' OR
       (SELECT metadata->>'sap_sync_state' FROM pos_transactions WHERE id=sale)<>'held_stock'
       THEN RAISE EXCEPTION 'Settlement must not approve the sale'; END IF;
    SELECT count(*) INTO before_count FROM stock_movements WHERE product_id=product;
    PERFORM fn_import_sap_stock(store_a,product,NULL,10,0,10,0,0,0,'{}');
    IF (SELECT count(*) FROM stock_movements WHERE product_id=product)<>before_count
       THEN RAISE EXCEPTION 'Repeated snapshot duplicated movements'; END IF;
    IF (SELECT quantity_on_hand FROM inventory_stock WHERE store_id=store_a AND product_id=product AND product_variant_id IS NULL)<>2
       THEN RAISE EXCEPTION 'Local deductions were lost on snapshot replay'; END IF;
    INSERT INTO sales_returns(id,return_number,store_id,original_transaction_id) VALUES(ret,'RET-'||ret,store_a,sale);
    INSERT INTO sales_return_lines(id,return_id,product_id,original_line_id,quantity,unit_price,refund_amount)
        VALUES(ret_line,ret,product,line_id,2,1,2);
    IF NOT fn_apply_tracked_stock_return(ret_line,2) THEN RAISE EXCEPTION 'Tracked return was not handled'; END IF;
    IF NOT fn_apply_tracked_stock_return(ret_line,2) THEN RAISE EXCEPTION 'Repeated tracked return was not idempotent'; END IF;
    IF (SELECT quantity_on_hand FROM inventory_stock WHERE store_id=store_a AND product_id=product AND product_variant_id IS NULL)<>4
       THEN RAISE EXCEPTION 'Return expected 4 physical units on hand, got %',
           (SELECT quantity_on_hand FROM inventory_stock WHERE store_id=store_a AND product_id=product AND product_variant_id IS NULL); END IF;
    PERFORM fn_import_sap_stock(store_a,product,NULL,10,0,10,0,0,0,'{}');
    IF (SELECT quantity_on_hand FROM inventory_stock WHERE store_id=store_a AND product_id=product AND product_variant_id IS NULL)<>4
       THEN RAISE EXCEPTION 'Unposted return was lost on snapshot replay'; END IF;
    UPDATE pos_transactions SET metadata=metadata||'{"sap_sync_state":"synced","sap_doc_entry":101}' WHERE id=sale;
    UPDATE sales_returns SET metadata='{"sap_sync_state":"synced","sap_doc_entry":102}' WHERE id=ret;
    proof:=jsonb_build_object('sap_confirmed_effects',jsonb_build_array(
        jsonb_build_object('source_type','pos_transaction','source_id',sale,'doc_entry','101','quantity',8),
        jsonb_build_object('source_type','sales_return','source_id',ret,'doc_entry','102','quantity',2)));
    PERFORM fn_import_sap_stock(store_a,product,NULL,4,0,4,0,0,0,proof);
    IF (SELECT quantity_on_hand FROM inventory_stock WHERE store_id=store_a AND product_id=product AND product_variant_id IS NULL)<>4
       THEN RAISE EXCEPTION 'Confirmed SAP documents were deducted twice'; END IF;
    SELECT count(*) INTO before_count FROM stock_movements WHERE product_id=product;
    PERFORM fn_import_sap_stock(store_a,product,NULL,4,0,4,0,0,0,proof);
    IF (SELECT count(*) FROM stock_movements WHERE product_id=product)<>before_count
       THEN RAISE EXCEPTION 'Document confirmation was not idempotent'; END IF;
    INSERT INTO product_variants(product_id,variant_sku,variant_attributes)
        VALUES(product,'TEA-LARGE','{}') RETURNING id INTO variant;
    PERFORM fn_import_sap_stock(store_a,product,NULL,4,0,4,0,0,0,'{}',variant);
    PERFORM fn_track_sale_line('sales_order_v2',gen_random_uuid(),gen_random_uuid(),store_a,product,variant,6);
    PERFORM fn_import_sap_stock(store_a,product,NULL,8,0,8,0,0,0,'{}',variant);
    SELECT quantity_on_hand INTO h FROM inventory_stock WHERE store_id=store_a AND product_id=product AND product_variant_id=variant;
    IF h<>2 THEN RAISE EXCEPTION 'Variant settlement expected 2 on hand, got %',h; END IF;
    IF (SELECT quantity_on_hand FROM inventory_stock WHERE store_id=store_a AND product_id=product AND product_variant_id IS NULL)<>4
       THEN RAISE EXCEPTION 'Variant stock changed base product stock'; END IF;
END;
$$;
ROLLBACK;
