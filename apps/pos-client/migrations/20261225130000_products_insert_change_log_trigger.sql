-- +goose Up
-- Record newly inserted products even when a bulk import sets
-- session_replication_role = replica. Keep updates on the ordinary trigger
-- so replica-role upserts of existing products do not create repeat events.
DROP TRIGGER IF EXISTS trg_change_log_products ON public.products;
DROP TRIGGER IF EXISTS trg_change_log_products_insert ON public.products;

CREATE TRIGGER trg_change_log_products
AFTER UPDATE ON public.products
FOR EACH ROW EXECUTE FUNCTION public.trg_record_change_log('products');

CREATE TRIGGER trg_change_log_products_insert
AFTER INSERT ON public.products
FOR EACH ROW EXECUTE FUNCTION public.trg_record_change_log('products');

ALTER TABLE public.products ENABLE ALWAYS TRIGGER trg_change_log_products_insert;
