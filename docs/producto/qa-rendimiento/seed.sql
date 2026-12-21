-- Datos sintéticos deterministas (sin datos reales). Corre como superusuario.
CREATE OR REPLACE FUNCTION pg_temp.u(t text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT md5(t)::uuid $$;
DO $$
DECLARE
  t record; tid uuid; br text; n int; ref timestamp := timestamp '2026-12-01 12:00:00';
BEGIN
  FOR t IN SELECT * FROM (VALUES ('A',1,ARRAY['main','sucursal2']),('B',2,ARRAY['main'])) v(code,k,branches)
           UNION ALL SELECT 'F'||g, 3, ARRAY['main'] FROM generate_series(3,40) g LOOP
    tid := pg_temp.u('tenant-'||t.code);
    INSERT INTO "Tenant"(id,name,slug,"updatedAt") VALUES (tid,'Empresa '||t.code,'qa-'||lower(t.code),ref);
    FOREACH br IN ARRAY t.branches LOOP
      n := CASE WHEN t.code='A' AND br='main' THEN 6000 WHEN t.code='A' THEN 1500 WHEN t.code='B' THEN 3000 ELSE 300 END;
      INSERT INTO "Branch"("tenantId",id,name) VALUES (tid,br,'Sucursal '||br);
      INSERT INTO "Role"(id,"tenantId",name,"updatedAt") VALUES (pg_temp.u(t.code||br||'role'),tid,'admin-'||br,ref);
      INSERT INTO "User"(id,"tenantId","branchId",name,email,"passwordHash","pinHash","roleId","updatedAt")
        VALUES (pg_temp.u(t.code||br||'user'),tid,br,'QA '||t.code,'qa-'||lower(t.code)||'-'||br||'@example.test','x','x',pg_temp.u(t.code||br||'role'),ref);
      INSERT INTO "Category"(id,"tenantId","branchId",name,"updatedAt")
        SELECT pg_temp.u(t.code||br||'cat'||c),tid,br,'Cat '||br||' '||c,ref FROM generate_series(1,4) c;
      INSERT INTO "ExpenseCategory"(id,"tenantId",name)
        VALUES (pg_temp.u(t.code||br||'ecat'),tid,'Gasto '||br);
      INSERT INTO "Supplier"(id,"tenantId","branchId",name,"updatedAt") VALUES (pg_temp.u(t.code||br||'sup'),tid,br,'Proveedor '||br,ref);
      -- Categorías de distinta frecuencia: 1 (70 %), 2 (25 %), 3 (5 %), 4 vacía.
      INSERT INTO "Product"(id,"tenantId","branchId",name,sku,"categoryId",active,"updatedAt")
        SELECT pg_temp.u(t.code||br||'p'||i),tid,br,'Producto '||lpad(((i*7919)%(n/3))::text,6,'0')||'-'||i,'SKU-'||br||'-'||i,
               pg_temp.u(t.code||br||'cat'||CASE WHEN i%20<14 THEN 1 WHEN i%20<19 THEN 2 ELSE 3 END), i%10<>0, ref
        FROM generate_series(1,n/3) i;
      INSERT INTO "Variant"(id,"tenantId","branchId","productId",sku,barcode,"costAvg",price,active,"updatedAt")
        SELECT pg_temp.u(t.code||br||'v'||i),tid,br,pg_temp.u(t.code||br||'p'||i),'SKU-'||br||'-'||i,'BAR-'||br||'-'||i,(50+i%100),(100+i%150),i%10<>0,ref
        FROM generate_series(1,n/3) i;
      INSERT INTO "Customer"(id,"tenantId","branchId",name,active,"updatedAt")
        SELECT pg_temp.u(t.code||br||'cu'||i),tid,br,'Cliente '||lpad(((i*104729)%(n/2))::text,6,'0'),i%8<>0,ref FROM generate_series(1,n/2) i;
      INSERT INTO "CashSession"(id,"tenantId","branchId","userId","openingAmount","openedAt","closedAt")
        SELECT pg_temp.u(t.code||br||'cs'||i),tid,br,pg_temp.u(t.code||br||'user')::text,1000,
               ref - (i||' days')::interval, CASE WHEN i=1 THEN NULL ELSE ref - (i||' days')::interval + interval '9 hours' END
        FROM generate_series(1,365) i;
      INSERT INTO "Sale"(id,"tenantId","branchId",number,"offlineUuid","sellerId",subtotal,"discountTotal","taxTotal",total,"costTotal",status,"createdAt","updatedAt","cashSessionId","courierFee")
        SELECT pg_temp.u(t.code||br||'s'||i),tid,br,'F-'||br||'-'||i,pg_temp.u(t.code||br||'so'||i),pg_temp.u(t.code||br||'user'),
               100+i%500,0,18,118+i%500,60,CASE WHEN i%25=0 THEN 'voided' ELSE 'completed' END,
               ref - ((i*365/n)||' days')::interval - ((i*37)%86400||' seconds')::interval, ref,
               pg_temp.u(t.code||br||'cs'||(1+(i*365/n)%365)), CASE WHEN i%9=0 THEN 150 ELSE 0 END
        FROM generate_series(1,n) i;
      INSERT INTO "Payment"(id,"tenantId","saleId",method,amount,tendered,"entryType","feeAmount","createdAt","cashSessionId")
        SELECT pg_temp.u(t.code||br||'pay'||i),tid,pg_temp.u(t.code||br||'s'||i),CASE WHEN i%3=0 THEN 'card' ELSE 'cash' END,118+i%500,118+i%500,
               CASE WHEN i%11=0 THEN 'installment' ELSE 'sale' END, CASE WHEN i%11=0 THEN 5 ELSE 0 END,
               ref - ((i*365/n)||' days')::interval, pg_temp.u(t.code||br||'cs'||(1+(i*365/n)%365))
        FROM generate_series(1,n) i;
      INSERT INTO "Expense"(id,"tenantId","branchId","categoryId",amount,method,description,date,voided,"updatedAt")
        SELECT pg_temp.u(t.code||br||'e'||i),tid,br,pg_temp.u(t.code||br||'ecat'),10+i%90,'cash','Gasto '||i,ref - ((i%365)||' days')::interval,i%15=0,ref
        FROM generate_series(1,n/4) i;
      INSERT INTO "AuditLog"(id,"tenantId","branchId","userId",action,entity,"entityId","createdAt")
        SELECT pg_temp.u(t.code||br||'a'||i),tid,br,pg_temp.u(t.code||br||'user')::text,
               (ARRAY['sale','price_change','cost_change','login','gv_cierre','stock_adjust'])[1+i%6],'variant',i::text,
               ref - ((i*365/(n+n/3))||' days')::interval - ((i*53)%86400||' seconds')::interval
        FROM generate_series(1,n+n/3) i;
      INSERT INTO "PurchaseOrder"(id,"tenantId","branchId",number,"supplierId",total,"createdAt","updatedAt")
        SELECT pg_temp.u(t.code||br||'po'||i),tid,br,'OC-'||br||'-'||i,pg_temp.u(t.code||br||'sup'),1000+i,ref - ((i%365)||' days')::interval,ref
        FROM generate_series(1,n/10) i;
      INSERT INTO "SupplierPayment"(id,"tenantId","branchId","supplierId",amount,method,"createdAt")
        SELECT pg_temp.u(t.code||br||'sp'||i),tid,br,pg_temp.u(t.code||br||'sup'),500+i,'transfer',ref - ((i%365)||' days')::interval
        FROM generate_series(1,n/10) i;
      INSERT INTO "InventoryCount"(id,"tenantId","branchId",items,"userId","createdAt")
        SELECT pg_temp.u(t.code||br||'ic'||i),tid,br,'[]'::jsonb,pg_temp.u(t.code||br||'user')::text,ref - ((i%365)||' days')::interval
        FROM generate_series(1,n/20) i;
    END LOOP;
  END LOOP;
END $$;
