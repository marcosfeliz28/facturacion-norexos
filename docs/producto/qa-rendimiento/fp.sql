SELECT t, n, h FROM (
 SELECT 'Sale' t, count(*) n, md5(string_agg(row_to_json(x)::text, '' ORDER BY x.id)) h FROM "Sale" x UNION ALL
 SELECT 'Product', count(*), md5(string_agg(row_to_json(x)::text, '' ORDER BY x.id)) FROM "Product" x UNION ALL
 SELECT 'Variant', count(*), md5(string_agg(row_to_json(x)::text, '' ORDER BY x.id)) FROM "Variant" x UNION ALL
 SELECT 'Customer', count(*), md5(string_agg(row_to_json(x)::text, '' ORDER BY x.id)) FROM "Customer" x UNION ALL
 SELECT 'CashSession', count(*), md5(string_agg(row_to_json(x)::text, '' ORDER BY x.id)) FROM "CashSession" x UNION ALL
 SELECT 'Expense', count(*), md5(string_agg(row_to_json(x)::text, '' ORDER BY x.id)) FROM "Expense" x UNION ALL
 SELECT 'AuditLog', count(*), md5(string_agg(row_to_json(x)::text, '' ORDER BY x.id)) FROM "AuditLog" x UNION ALL
 SELECT 'Payment', count(*), md5(string_agg(row_to_json(x)::text, '' ORDER BY x.id)) FROM "Payment" x UNION ALL
 SELECT 'PurchaseOrder', count(*), md5(string_agg(row_to_json(x)::text, '' ORDER BY x.id)) FROM "PurchaseOrder" x UNION ALL
 SELECT 'SupplierPayment', count(*), md5(string_agg(row_to_json(x)::text, '' ORDER BY x.id)) FROM "SupplierPayment" x UNION ALL
 SELECT 'InventoryCount', count(*), md5(string_agg(row_to_json(x)::text, '' ORDER BY x.id)) FROM "InventoryCount" x UNION ALL
 SELECT 'Settings', count(*), md5(string_agg(row_to_json(x)::text, '' ORDER BY x."tenantId", x.id)) FROM "Settings" x UNION ALL
 SELECT 'Branch', count(*), md5(string_agg(row_to_json(x)::text, '' ORDER BY x."tenantId", x.id)) FROM "Branch" x) s ORDER BY t;
