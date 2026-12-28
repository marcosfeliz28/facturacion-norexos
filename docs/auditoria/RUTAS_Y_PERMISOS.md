# Rutas de la API y sus permisos

Generado por `scripts/rutas-permisos.mjs`. 228 rutas; 0 sin @Permit cerca del método (revisar).

| ruta | método | permiso | archivo:línea |
|---|---|---|---|
| `/api/ai/usage` | GET | `*` | `apps/api/src/ai-usage.ts:132` |
| `/api/alert-rules` | GET | `*` | `apps/api/src/alerts.ts:978` |
| `/api/alert-rules` | PUT | `*` | `apps/api/src/alerts.ts:981` |
| `/api/alerts` | GET | `alerts:write` | `apps/api/src/alerts.ts:910` |
| `/api/alerts/:id` | PATCH | `alerts:write` | `apps/api/src/alerts.ts:945` |
| `/api/alerts/evaluate` | POST | `alerts:write` | `apps/api/src/alerts.ts:995` |
| `/api/assistant/ask` | POST | `authenticated` | `apps/api/src/assistant.ts:672` |
| `/api/assistant/status` | GET | `authenticated` | `apps/api/src/assistant.ts:657` |
| `/api/audit-log` | GET | `*` | `apps/api/src/admin.ts:1474` |
| `/api/auth/change-password` | POST | `pública por diseño (@Public)` | `apps/api/src/auth.ts:530` |
| `/api/auth/login` | POST | `pública por diseño (@Public)` | `apps/api/src/auth.ts:438` |
| `/api/auth/logout` | POST | `authenticated` | `apps/api/src/auth.ts:876` |
| `/api/auth/me` | GET | `authenticated` | `apps/api/src/auth.ts:898` |
| `/api/auth/password` | POST | `authenticated` | `apps/api/src/auth.ts:663` |
| `/api/auth/pin` | POST | `authenticated` | `apps/api/src/auth.ts:908` |
| `/api/auth/refresh` | POST | `pública por diseño (@Public)` | `apps/api/src/auth.ts:773` |
| `/api/backups/google/callback` | GET | `pública por diseño (@Public)` | `apps/api/src/drive-backup.ts:1485` |
| `/api/backups/google/connect` | GET | `*` | `apps/api/src/drive-backup.ts:1468` |
| `/api/backups/google/disconnect` | POST | `*` | `apps/api/src/drive-backup.ts:1477` |
| `/api/backups/run` | POST | `*` | `apps/api/src/drive-backup.ts:1450` |
| `/api/backups/status` | GET | `*` | `apps/api/src/drive-backup.ts:1444` |
| `/api/brands` | GET | `catalog:read` | `apps/api/src/catalog.ts:262` |
| `/api/brands` | POST | `catalog:read` | `apps/api/src/catalog.ts:267` |
| `/api/cash-sessions` | GET | `cash:write` | `apps/api/src/cash.ts:1013` |
| `/api/cash-sessions/:id/close` | POST | `cash:write` | `apps/api/src/cash.ts:1407` |
| `/api/cash-sessions/:id/correct-batch` | POST | `sale:manage` | `apps/api/src/cash.ts:1931` |
| `/api/cash-sessions/:id/cuadre` | GET | `cash:write` | `apps/api/src/cash.ts:2026` |
| `/api/cash-sessions/:id/descuadre` | POST | `*` | `apps/api/src/cash.ts:1882` |
| `/api/cash-sessions/:id/movements` | POST | `cash:write` | `apps/api/src/cash.ts:1244` |
| `/api/cash-sessions/:id/reports/:name` | GET | `cash:write` | `apps/api/src/cash.ts:2057` |
| `/api/cash-sessions/:id/transfer` | POST | `cash:write` | `apps/api/src/cash.ts:1356` |
| `/api/cash-sessions/open` | POST | `cash:write` | `apps/api/src/cash.ts:1091` |
| `/api/cash-sessions/opening-pin` | GET | `*` | `apps/api/src/cash.ts:1860` |
| `/api/cash-sessions/opening-suggestion` | GET | `cash:write` | `apps/api/src/cash.ts:1830` |
| `/api/catalog-template.xlsx` | GET | `catalog:write` | `apps/api/src/catalog.ts:209` |
| `/api/categories` | GET | `catalog:read` | `apps/api/src/catalog.ts:245` |
| `/api/categories` | POST | `catalog:read` | `apps/api/src/catalog.ts:250` |
| `/api/cod/pending` | GET | `sale:write` | `apps/api/src/sales.ts:5631` |
| `/api/courier/payouts` | GET | `sale:manage` | `apps/api/src/courier.ts:161` |
| `/api/courier/payouts` | POST | `*` | `apps/api/src/courier.ts:196` |
| `/api/courier/pending` | GET | `sale:manage` | `apps/api/src/courier.ts:119` |
| `/api/credit-accounts` | GET | `*` | `apps/api/src/sales.ts:5240` |
| `/api/credit-accounts/:id` | GET | `*` | `apps/api/src/sales.ts:5405` |
| `/api/credit-accounts/:id/collections` | POST | `*` | `apps/api/src/sales.ts:5477` |
| `/api/credit-accounts/:id/statement.pdf` | GET | `*` | `apps/api/src/sales.ts:5412` |
| `/api/credit-notes` | GET | `sale:write` | `apps/api/src/sales.ts:5029` |
| `/api/customers` | GET | `customers:write` | `apps/api/src/admin.ts:295` |
| `/api/customers` | POST | `customers:write` | `apps/api/src/admin.ts:321` |
| `/api/customers/:id` | PATCH | `customers:write` | `apps/api/src/admin.ts:340` |
| `/api/customers/:id/anonymize` | POST | `customers:erase` | `apps/api/src/admin.ts:396` |
| `/api/dashboard/breakdown` | GET | `reports:read` | `apps/api/src/reports.ts:745` |
| `/api/dashboard/summary` | GET | `reports:read` | `apps/api/src/reports.ts:344` |
| `/api/dashboard/year` | GET | `reports:read` | `apps/api/src/reports.ts:694` |
| `/api/events` | GET | `catalog:read` | `apps/api/src/realtime.ts:486` |
| `/api/expense-categories` | GET | `expense:write` | `apps/api/src/admin.ts:697` |
| `/api/expense-categories` | POST | `expense:write` | `apps/api/src/admin.ts:700` |
| `/api/expense-categories/:id` | PATCH | `expense:write` | `apps/api/src/admin.ts:724` |
| `/api/expenses` | GET | `expense:write` | `apps/api/src/admin.ts:744` |
| `/api/expenses` | POST | `expense:write` | `apps/api/src/admin.ts:754` |
| `/api/expenses/:id/void` | POST | `expense:write` | `apps/api/src/admin.ts:823` |
| `/api/goods-receipts` | GET | `catalog:read` | `apps/api/src/inventory.ts:1436` |
| `/api/goods-receipts/:id` | GET | `catalog:read` | `apps/api/src/inventory.ts:1542` |
| `/api/goods-receipts/:id/document` | PATCH | `catalog:read` | `apps/api/src/inventory.ts:1553` |
| `/api/goods-receipts/export` | GET | `reports:read` | `apps/api/src/inventory.ts:1459` |
| `/api/gv/alerts` | GET | `gv:read` | `apps/api/src/gv.ts:970` |
| `/api/gv/appointments` | GET | `gv:read` | `apps/api/src/gv-citas.ts:318` |
| `/api/gv/appointments` | POST | `gv:write` | `apps/api/src/gv-citas.ts:367` |
| `/api/gv/appointments/:id` | GET | `gv:read` | `apps/api/src/gv-citas.ts:351` |
| `/api/gv/appointments/:id` | PATCH | `gv:write` | `apps/api/src/gv-citas.ts:409` |
| `/api/gv/appointments/:id/payments` | POST | `gv:write` | `apps/api/src/gv-citas.ts:460` |
| `/api/gv/banks` | GET | `gv:read` | `apps/api/src/gv.ts:485` |
| `/api/gv/cash` | GET | `gv:reports` | `apps/api/src/gv-caja.ts:176` |
| `/api/gv/cash/:id/proof` | GET | `gv:reports` | `apps/api/src/gv-caja.ts:190` |
| `/api/gv/cash/close` | POST | `gv:write` | `apps/api/src/gv-caja.ts:235` |
| `/api/gv/cash/current` | GET | `gv:read` | `apps/api/src/gv-caja.ts:145` |
| `/api/gv/cash/open` | POST | `gv:write` | `apps/api/src/gv-caja.ts:208` |
| `/api/gv/catalog` | GET | `gv:read` | `apps/api/src/gv.ts:180` |
| `/api/gv/courses` | GET | `gv:read` | `apps/api/src/gv.ts:186` |
| `/api/gv/courses` | POST | `gv:write` | `apps/api/src/gv.ts:236` |
| `/api/gv/courses/:id` | GET | `gv:read` | `apps/api/src/gv.ts:289` |
| `/api/gv/courses/:id` | PATCH | `gv:write` | `apps/api/src/gv.ts:262` |
| `/api/gv/enrollments` | POST | `gv:write` | `apps/api/src/gv.ts:331` |
| `/api/gv/enrollments/:id` | PATCH | `gv:write` | `apps/api/src/gv.ts:378` |
| `/api/gv/import` | POST | `*` | `apps/api/src/gv.ts:1044` |
| `/api/gv/incentives` | GET | `sale:manage` | `apps/api/src/gv.ts:859` |
| `/api/gv/incentives/me` | GET | `gv:read` | `apps/api/src/gv.ts:951` |
| `/api/gv/leads` | GET | `gv:read` | `apps/api/src/gv-citas.ts:485` |
| `/api/gv/leads` | POST | `gv:write` | `apps/api/src/gv-citas.ts:502` |
| `/api/gv/leads/:id` | PATCH | `gv:write` | `apps/api/src/gv-citas.ts:541` |
| `/api/gv/payments` | POST | `gv:write` | `apps/api/src/gv.ts:448` |
| `/api/gv/payments/:id/proof` | GET | `gv:read` | `apps/api/src/gv.ts:462` |
| `/api/gv/payments/:id/review` | POST | `gv:verify` | `apps/api/src/gv.ts:555` |
| `/api/gv/payments/:id/void` | POST | `gv:write` | `apps/api/src/gv.ts:495` |
| `/api/gv/reports` | GET | `gv:reports` | `apps/api/src/gv.ts:635` |
| `/api/gv/reports/export` | GET | `gv:reports` | `apps/api/src/gv.ts:794` |
| `/api/gv/transfers/pending` | GET | `gv:read` | `apps/api/src/gv.ts:1011` |
| `/api/health/live` | GET | `pública por diseño (@Public)` | `apps/api/src/app.ts:70` |
| `/api/incentives` | GET | `sale:manage` | `apps/api/src/incentives.ts:801` |
| `/api/incentives/close` | POST | `*` | `apps/api/src/incentives.ts:910` |
| `/api/incentives/export.xlsx` | GET | `sale:manage` | `apps/api/src/incentives.ts:984` |
| `/api/incentives/me` | GET | `sale:write` | `apps/api/src/incentives.ts:812` |
| `/api/incentives/rates` | GET | `sale:manage` | `apps/api/src/incentives.ts:835` |
| `/api/incentives/rates` | PUT | `*` | `apps/api/src/incentives.ts:858` |
| `/api/incentives/receipt.pdf` | GET | `sale:manage` | `apps/api/src/incentives.ts:1081` |
| `/api/inventory-import/apply` | POST | `INVENTORY_IMPORT_PERMISSION` | `apps/api/src/inventory-import.ts:608` |
| `/api/inventory-import/casa/apply` | POST | `INVENTORY_IMPORT_PERMISSION` | `apps/api/src/inventory-import.ts:395` |
| `/api/inventory-import/casa/preview` | POST | `INVENTORY_IMPORT_PERMISSION` | `apps/api/src/inventory-import.ts:363` |
| `/api/inventory-import/preview` | POST | `INVENTORY_IMPORT_PERMISSION` | `apps/api/src/inventory-import.ts:546` |
| `/api/inventory/adjustments` | POST | `inventory:write` | `apps/api/src/inventory.ts:721` |
| `/api/inventory/counts` | GET | `inventory:write` | `apps/api/src/inventory.ts:1588` |
| `/api/inventory/counts` | POST | `inventory:write` | `apps/api/src/inventory.ts:1597` |
| `/api/inventory/counts/:id/apply` | POST | `sale:manage` | `apps/api/src/inventory.ts:1662` |
| `/api/inventory/location-report` | GET | `catalog:read` | `apps/api/src/warehouses.ts:54` |
| `/api/inventory/movements` | GET | `catalog:read` | `apps/api/src/inventory.ts:702` |
| `/api/inventory/stock` | GET | `catalog:read` | `apps/api/src/inventory.ts:624` |
| `/api/inventory/transfers` | GET | `catalog:read` | `apps/api/src/warehouses.ts:94` |
| `/api/inventory/transfers` | POST | `*` | `apps/api/src/warehouses.ts:112` |
| `/api/inventory/warehouses` | GET | `catalog:read` | `apps/api/src/warehouses.ts:45` |
| `/api/inventory/without-cost` | GET | `profit:read` | `apps/api/src/inventory.ts:669` |
| `/api/kits` | POST | `catalog:write` | `apps/api/src/catalog.ts:660` |
| `/api/loyalty/customers/:id` | GET | `sale:write` | `apps/api/src/loyalty-staff.ts:39` |
| `/api/loyalty/preview` | POST | `sale:write` | `apps/api/src/loyalty-staff.ts:67` |
| `/api/merchandise/attachments/:id` | GET | `inventory:write` | `apps/api/src/merchandise.ts:181` |
| `/api/merchandise/import` | POST | `inventory:write` | `apps/api/src/merchandise.ts:196` |
| `/api/merchandise/operations` | GET | `inventory:write` | `apps/api/src/merchandise.ts:335` |
| `/api/merchandise/operations` | POST | `inventory:write` | `apps/api/src/merchandise.ts:346` |
| `/api/merchandise/options` | GET | `inventory:write` | `apps/api/src/merchandise.ts:162` |
| `/api/merchandise/profiles/:id` | GET | `inventory:write` | `apps/api/src/merchandise.ts:168` |
| `/api/notifications/status` | GET | `*` | `apps/api/src/notifications.ts:1059` |
| `/api/notifications/telegram/test` | POST | `*` | `apps/api/src/notifications.ts:1034` |
| `/api/payments/:id/correct-transfer` | POST | `*` | `apps/api/src/sales.ts:4394` |
| `/api/payments/:id/move-cash-session` | POST | `*` | `apps/api/src/sales.ts:4254` |
| `/api/payments/:id/proof` | GET | `authenticated` | `apps/api/src/sales.ts:5203` |
| `/api/payments/:id/proof` | POST | `authenticated` | `apps/api/src/sales.ts:5163` |
| `/api/payments/:id/reject` | POST | `*` | `apps/api/src/sales.ts:4467` |
| `/api/payments/:id/unverify` | POST | `*` | `apps/api/src/sales.ts:4159` |
| `/api/payments/:id/verify` | POST | `*` | `apps/api/src/sales.ts:4092` |
| `/api/payments/pending-transfers` | GET | `sale:manage` | `apps/api/src/sales.ts:3980` |
| `/api/products` | GET | `catalog:read` | `apps/api/src/catalog.ts:277` |
| `/api/products` | POST | `catalog:write` | `apps/api/src/catalog.ts:382` |
| `/api/products/:id` | GET | `catalog:read` | `apps/api/src/catalog.ts:351` |
| `/api/products/:id` | PATCH | `catalog:write` | `apps/api/src/catalog.ts:412` |
| `/api/products/:id/variants` | POST | `catalog:write` | `apps/api/src/catalog.ts:436` |
| `/api/products/import` | POST | `catalog:write` | `apps/api/src/catalog.ts:596` |
| `/api/promotions` | GET | `catalog:read` | `apps/api/src/admin.ts:1485` |
| `/api/promotions` | POST | `promotions:write` | `apps/api/src/admin.ts:1493` |
| `/api/promotions/:id` | PATCH | `promotions:write` | `apps/api/src/admin.ts:1539` |
| `/api/promotions/clearance-candidates` | GET | `promotions:write` | `apps/api/src/alerts.ts:973` |
| `/api/public/accounts/forgot` | POST | `pública por diseño (@Public)` | `apps/api/src/store-accounts.ts:445` |
| `/api/public/accounts/login` | POST | `pública por diseño (@Public)` | `apps/api/src/store-accounts.ts:332` |
| `/api/public/accounts/logout` | POST | `pública por diseño (@Public)` | `apps/api/src/store-accounts.ts:436` |
| `/api/public/accounts/me` | DELETE | `pública por diseño (@Public)` | `apps/api/src/store-accounts.ts:518` |
| `/api/public/accounts/me` | GET | `pública por diseño (@Public)` | `apps/api/src/store-accounts.ts:412` |
| `/api/public/accounts/register` | POST | `pública por diseño (@Public)` | `apps/api/src/store-accounts.ts:186` |
| `/api/public/accounts/reset` | POST | `pública por diseño (@Public)` | `apps/api/src/store-accounts.ts:463` |
| `/api/public/accounts/verify` | POST | `pública por diseño (@Public)` | `apps/api/src/store-accounts.ts:261` |
| `/api/public/catalog` | GET | `pública por diseño (@Public)` | `apps/api/src/public-catalog.ts:288` |
| `/api/public/catalog/:slug` | GET | `pública por diseño (@Public)` | `apps/api/src/public-catalog.ts:345` |
| `/api/public/catalog/destacados` | GET | `pública por diseño (@Public)` | `apps/api/src/public-catalog.ts:312` |
| `/api/public/stock-alerts` | POST | `pública por diseño (@Public)` | `apps/api/src/stock-alerts.ts:710` |
| `/api/public/stock-alerts/confirm/:token` | GET | `pública por diseño (@Public)` | `apps/api/src/stock-alerts.ts:763` |
| `/api/public/stock-alerts/confirm/:token` | POST | `pública por diseño (@Public)` | `apps/api/src/stock-alerts.ts:777` |
| `/api/public/stock-alerts/status` | GET | `pública por diseño (@Public)` | `apps/api/src/stock-alerts.ts:702` |
| `/api/public/stock-alerts/unsubscribe/:token` | GET | `pública por diseño (@Public)` | `apps/api/src/stock-alerts.ts:796` |
| `/api/public/stock-alerts/unsubscribe/:token` | POST | `pública por diseño (@Public)` | `apps/api/src/stock-alerts.ts:810` |
| `/api/purchase-orders` | GET | `purchase:write` | `apps/api/src/inventory.ts:1053` |
| `/api/purchase-orders` | POST | `purchase:write` | `apps/api/src/inventory.ts:1065` |
| `/api/purchase-orders/:id/document` | PATCH | `purchase:write` | `apps/api/src/inventory.ts:1114` |
| `/api/purchase-orders/:id/receive` | POST | `purchase:write` | `apps/api/src/inventory.ts:1138` |
| `/api/quotes` | GET | `sale:write` | `apps/api/src/admin.ts:840` |
| `/api/quotes` | POST | `sale:write` | `apps/api/src/admin.ts:846` |
| `/api/quotes/:id/convert` | POST | `sale:write` | `apps/api/src/admin.ts:903` |
| `/api/reportes` | GET | `reports:read` | `apps/api/src/reports.ts:955` |
| `/api/reportes/:name/guia` | GET | `reports:read` | `apps/api/src/reports.ts:969` |
| `/api/reports/:name` | GET | `reports:read` | `apps/api/src/reports.ts:978` |
| `/api/reports/:name/export` | GET | `reports:read` | `apps/api/src/reports.ts:895` |
| `/api/reports/cost-recalc` | GET | `profit:read` | `apps/api/src/sales.ts:2696` |
| `/api/reports/formal` | GET | `reports:read` | `apps/api/src/formal-report.ts:49` |
| `/api/reports/income-by-day` | GET | `reports:read` | `apps/api/src/income-report.ts:313` |
| `/api/returns` | POST | `sale:manage` | `apps/api/src/sales.ts:4579` |
| `/api/returns/:id/credit-note.pdf` | GET | `sale:manage` | `apps/api/src/sales.ts:5073` |
| `/api/roles` | GET | `*` | `apps/api/src/admin.ts:1439` |
| `/api/roles/:id` | PUT | `*` | `apps/api/src/admin.ts:1442` |
| `/api/sales` | GET | `sale:write` | `apps/api/src/sales.ts:2165` |
| `/api/sales` | POST | `sale:write` | `apps/api/src/sales.ts:1970` |
| `/api/sales/:id/cod-collections` | POST | `*` | `apps/api/src/sales.ts:5149` |
| `/api/sales/:id/courier` | PATCH | `*` | `apps/api/src/courier.ts:67` |
| `/api/sales/:id/credit-collections` | POST | `sale:write` | `apps/api/src/sales.ts:5795` |
| `/api/sales/:id/installments` | POST | `*` | `apps/api/src/sales.ts:5134` |
| `/api/sales/:id/items/:itemId/cost` | POST | `*` | `apps/api/src/sales.ts:2859` |
| `/api/sales/:id/mark-wholesale` | POST | `*` | `apps/api/src/sales.ts:2596` |
| `/api/sales/:id/payments/:paymentId/correct-method` | POST | `*` | `apps/api/src/sales.ts:3035` |
| `/api/sales/:id/payments/replace` | POST | `*` | `apps/api/src/sales.ts:3296` |
| `/api/sales/:id/receipt.pdf` | GET | `sale:write` | `apps/api/src/sales.ts:6060` |
| `/api/sales/:id/seller` | POST | `*` | `apps/api/src/sales.ts:2645` |
| `/api/sales/:id/void` | POST | `*` | `apps/api/src/sales.ts:3604` |
| `/api/sales/:id/void-requests` | POST | `sale:write` | `apps/api/src/sales.ts:2366` |
| `/api/sales/mine/:period` | GET | `sale:write` | `apps/api/src/reports.ts:1688` |
| `/api/sales/offline-resolution` | POST | `sale:write` | `apps/api/src/offline-sales.ts:40` |
| `/api/sales/offline-review/discard` | POST | `sale:write` | `apps/api/src/offline-sale-review.ts:90` |
| `/api/sales/sync` | POST | `sale:write` | `apps/api/src/sales.ts:1976` |
| `/api/settings` | GET | `catalog:read` | `apps/api/src/admin.ts:922` |
| `/api/settings` | PUT | `*` | `apps/api/src/admin.ts:951` |
| `/api/settings/logo` | POST | `*` | `apps/api/src/admin.ts:1032` |
| `/api/staff` | GET | `sale:write` | `apps/api/src/admin.ts:1137` |
| `/api/supplier-payments` | POST | `purchase:write` | `apps/api/src/admin.ts:638` |
| `/api/suppliers` | GET | `purchase:write` | `apps/api/src/admin.ts:616` |
| `/api/suppliers` | POST | `purchase:write` | `apps/api/src/admin.ts:624` |
| `/api/survey/mine` | GET | `sale:write` | `apps/api/src/cashier-survey.ts:12` |
| `/api/survey/mine` | POST | `sale:write` | `apps/api/src/cashier-survey.ts:21` |
| `/api/survey/summary` | GET | `reports:read` | `apps/api/src/cashier-survey.ts:38` |
| `/api/terminals` | GET | `sale:manage` | `apps/api/src/realtime.ts:420` |
| `/api/terminals/:id/approve` | POST | `sale:manage` | `apps/api/src/realtime.ts:310` |
| `/api/terminals/:id/approve-with-pin` | POST | `authenticated` | `apps/api/src/realtime.ts:317` |
| `/api/terminals/:id/register` | PATCH | `*` | `apps/api/src/admin.ts:1068` |
| `/api/terminals/:id/rename` | POST | `authenticated` | `apps/api/src/realtime.ts:377` |
| `/api/terminals/:id/revoke` | POST | `sale:manage` | `apps/api/src/realtime.ts:468` |
| `/api/terminals/current` | GET | `authenticated` | `apps/api/src/realtime.ts:412` |
| `/api/terminals/register` | POST | `authenticated` | `apps/api/src/realtime.ts:174` |
| `/api/users` | GET | `*` | `apps/api/src/admin.ts:1167` |
| `/api/users` | POST | `*` | `apps/api/src/admin.ts:1199` |
| `/api/users/:id` | PATCH | `*` | `apps/api/src/admin.ts:1254` |
| `/api/users/:id/reset-password` | POST | `*` | `apps/api/src/admin.ts:1371` |
| `/api/variants/:id` | PATCH | `catalog:write` | `apps/api/src/catalog.ts:504` |
| `/api/void-requests` | GET | `sale:write` | `apps/api/src/sales.ts:2317` |
| `/api/void-requests/:id/approve` | POST | `*` | `apps/api/src/sales.ts:2562` |
| `/api/void-requests/:id/cancel` | POST | `sale:write` | `apps/api/src/sales.ts:2455` |
| `/api/void-requests/:id/reject` | POST | `*` | `apps/api/src/sales.ts:2505` |
