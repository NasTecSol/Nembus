-- +goose Up

-- Change-log triggers for POS/Mobile replicated tax component + payment method tables
DROP TRIGGER IF EXISTS trg_change_log_tax_category_components ON tax_category_components;
CREATE TRIGGER trg_change_log_tax_category_components
    AFTER INSERT OR UPDATE ON tax_category_components
    FOR EACH ROW EXECUTE FUNCTION trg_record_change_log('tax_category_components');

DROP TRIGGER IF EXISTS trg_change_log_tenant_payment_methods ON tenant_payment_methods;
CREATE TRIGGER trg_change_log_tenant_payment_methods
    AFTER INSERT OR UPDATE ON tenant_payment_methods
    FOR EACH ROW EXECUTE FUNCTION trg_record_change_log('tenant_payment_methods');
