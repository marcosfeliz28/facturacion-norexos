# Rutas de la API y sus permisos

Generado por `scripts/rutas-permisos.mjs`. 280 rutas; 0 sin @Permit cerca del método (revisar).

| ruta | método | permiso | archivo:línea |
|---|---|---|---|
| `/api/ai/usage` | GET | `*` | `apps/api/src/ai-usage.ts:132` |
| `/api/alert-rules` | GET | `*` | `apps/api/src/alerts.ts:1024` |
| `/api/alert-rules` | PUT | `*` | `apps/api/src/alerts.ts:1027` |
| `/api/alerts` | GET | `alerts:write` | `apps/api/src/alerts.ts:954` |
| `/api/alerts/:id` | PATCH | `alerts:write` | `apps/api/src/alerts.ts:991` |
| `/api/alerts/evaluate` | POST | `alerts:write` | `apps/api/src/alerts.ts:1041` |
| `/api/assistant/ask` | POST | `authenticated` | `apps/api/src/assistant.ts:1505` |
| `/api/assistant/usage` | GET | `authenticated` | `apps/api/src/assistant.ts:1499` |
| `/api/audit-log` | GET | `*` | `apps/api/src/admin.ts:1578` |
| `/api/audit-log/proofs` | GET | `*` | `apps/api/src/sales.ts:5319` |
| `/api/audit-log/proofs/:id` | GET | `*` | `apps/api/src/sales.ts:5348` |
| `/api/auth/accept-invitation` | POST | `pública por diseño (@Public)` | `apps/api/src/registration.ts:281` |
| `/api/auth/change-password` | POST | `pública por diseño (@Public)` | `apps/api/src/auth.ts:547` |
| `/api/auth/login` | POST | `pública por diseño (@Public)` | `apps/api/src/auth.ts:453` |
| `/api/auth/logout` | POST | `authenticated` | `apps/api/src/auth.ts:896` |
| `/api/auth/me` | GET | `authenticated` | `apps/api/src/auth.ts:919` |
| `/api/auth/password` | POST | `authenticated` | `apps/api/src/auth.ts:680` |
| `/api/auth/pin` | POST | `authenticated` | `apps/api/src/auth.ts:929` |
| `/api/auth/refresh` | POST | `pública por diseño (@Public)` | `apps/api/src/auth.ts:790` |
| `/api/auth/register` | POST | `pública por diseño (@Public)` | `apps/api/src/registration.ts:271` |
| `/api/auth/resend-verification` | POST | `pública por diseño (@Public)` | `apps/api/src/registration.ts:286` |
| `/api/auth/verify-email` | POST | `pública por diseño (@Public)` | `apps/api/src/registration.ts:276` |
| `/api/backups/google/callback` | GET | `pública por diseño (@Public)` | `apps/api/src/drive-backup.ts:1486` |
| `/api/backups/google/connect` | GET | `*` | `apps/api/src/drive-backup.ts:1469` |
| `/api/backups/google/disconnect` | POST | `*` | `apps/api/src/drive-backup.ts:1478` |
| `/api/backups/run` | POST | `*` | `apps/api/src/drive-backup.ts:1451` |
| `/api/backups/status` | GET | `*` | `apps/api/src/drive-backup.ts:1445` |
| `/api/billing/plans` | GET | `authenticated` | `apps/api/src/product-billing.ts:52` |
| `/api/billing/providers` | GET | `authenticated` | `apps/api/src/product-billing.ts:57` |
| `/api/billing/requests` | GET | `*` | `apps/api/src/product-billing.ts:62` |
| `/api/billing/requests` | POST | `*` | `apps/api/src/product-billing.ts:73` |
| `/api/billing/requests/:id/proof` | GET | `*` | `apps/api/src/product-billing.ts:123` |
| `/api/billing/requests/:id/proof` | POST | `*` | `apps/api/src/product-billing.ts:88` |
| `/api/branches` | GET | `*` | `apps/api/src/branches.ts:94` |
| `/api/branches` | POST | `*` | `apps/api/src/branches.ts:126` |
| `/api/branches/:id` | PATCH | `*` | `apps/api/src/branches.ts:162` |
| `/api/branches/:id/users` | POST | `*` | `apps/api/src/branches.ts:228` |
| `/api/brands` | GET | `catalog:read` | `apps/api/src/catalog.ts:277` |
| `/api/brands` | POST | `catalog:read` | `apps/api/src/catalog.ts:282` |
| `/api/cash-sessions` | GET | `cash:write` | `apps/api/src/cash.ts:1159` |
| `/api/cash-sessions/:id/close` | POST | `cash:write` | `apps/api/src/cash.ts:1516` |
| `/api/cash-sessions/:id/correct-batch` | POST | `sale:manage` | `apps/api/src/cash.ts:2022` |
| `/api/cash-sessions/:id/cuadre` | GET | `cash:write` | `apps/api/src/cash.ts:2118` |
| `/api/cash-sessions/:id/descuadre` | POST | `*` | `apps/api/src/cash.ts:1972` |
| `/api/cash-sessions/:id/movements` | POST | `cash:write` | `apps/api/src/cash.ts:1353` |
| `/api/cash-sessions/:id/reports/:name` | GET | `cash:write` | `apps/api/src/cash.ts:2149` |
| `/api/cash-sessions/:id/transfer` | POST | `cash:write` | `apps/api/src/cash.ts:1465` |
| `/api/cash-sessions/drawer-open` | POST | `cash:drawer` | `apps/api/src/cash.ts:1107` |
| `/api/cash-sessions/drawer-open/automatic` | POST | `sale:write` | `apps/api/src/cash.ts:1031` |
| `/api/cash-sessions/drawer-open/automatic/sent` | POST | `sale:write` | `apps/api/src/cash.ts:1084` |
| `/api/cash-sessions/open` | POST | `cash:write` | `apps/api/src/cash.ts:1237` |
| `/api/cash-sessions/opening-suggestion` | GET | `cash:write` | `apps/api/src/cash.ts:1936` |
| `/api/catalog-template.xlsx` | GET | `catalog:write` | `apps/api/src/catalog.ts:219` |
| `/api/categories` | GET | `catalog:read` | `apps/api/src/catalog.ts:255` |
| `/api/categories` | POST | `catalog:read` | `apps/api/src/catalog.ts:260` |
| `/api/change-requests` | GET | `authenticated` | `apps/api/src/change-requests.ts:39` |
| `/api/change-requests` | POST | `authenticated` | `apps/api/src/change-requests.ts:13` |
| `/api/cod/pending` | GET | `sale:write` | `apps/api/src/sales.ts:5795` |
| `/api/courier/payouts` | GET | `sale:manage` | `apps/api/src/courier.ts:162` |
| `/api/courier/payouts` | POST | `*` | `apps/api/src/courier.ts:197` |
| `/api/courier/pending` | GET | `sale:manage` | `apps/api/src/courier.ts:120` |
| `/api/credit-accounts` | GET | `*` | `apps/api/src/sales.ts:5404` |
| `/api/credit-accounts/:id` | GET | `*` | `apps/api/src/sales.ts:5569` |
| `/api/credit-accounts/:id/collections` | POST | `*` | `apps/api/src/sales.ts:5641` |
| `/api/credit-accounts/:id/statement.pdf` | GET | `*` | `apps/api/src/sales.ts:5576` |
| `/api/credit-notes` | GET | `sale:write` | `apps/api/src/sales.ts:5071` |
| `/api/customers` | GET | `customers:write` | `apps/api/src/admin.ts:294` |
| `/api/customers` | POST | `customers:write` | `apps/api/src/admin.ts:324` |
| `/api/customers/:id` | PATCH | `customers:write` | `apps/api/src/admin.ts:343` |
| `/api/customers/:id/anonymize` | POST | `customers:erase` | `apps/api/src/admin.ts:399` |
| `/api/dashboard/breakdown` | GET | `reports:read` | `apps/api/src/reports.ts:796` |
| `/api/dashboard/summary` | GET | `reports:read` | `apps/api/src/reports.ts:386` |
| `/api/dashboard/year` | GET | `reports:read` | `apps/api/src/reports.ts:745` |
| `/api/events` | GET | `catalog:read` | `apps/api/src/realtime.ts:461` |
| `/api/expense-categories` | GET | `expense:write` | `apps/api/src/admin.ts:718` |
| `/api/expense-categories` | POST | `expense:write` | `apps/api/src/admin.ts:721` |
| `/api/expense-categories/:id` | PATCH | `expense:write` | `apps/api/src/admin.ts:734` |
| `/api/expenses` | GET | `expense:write` | `apps/api/src/admin.ts:743` |
| `/api/expenses` | POST | `expense:write` | `apps/api/src/admin.ts:753` |
| `/api/expenses/:id/void` | POST | `expense:write` | `apps/api/src/admin.ts:844` |
| `/api/goods-receipts` | GET | `catalog:read` | `apps/api/src/inventory.ts:1466` |
| `/api/goods-receipts/:id` | GET | `catalog:read` | `apps/api/src/inventory.ts:1572` |
| `/api/goods-receipts/:id/document` | PATCH | `catalog:read` | `apps/api/src/inventory.ts:1583` |
| `/api/goods-receipts/export` | GET | `reports:read` | `apps/api/src/inventory.ts:1489` |
| `/api/gv/alerts` | GET | `gv:read` | `apps/api/src/gv.ts:953` |
| `/api/gv/appointments` | GET | `gv:read` | `apps/api/src/gv-citas.ts:322` |
| `/api/gv/appointments` | POST | `gv:write` | `apps/api/src/gv-citas.ts:371` |
| `/api/gv/appointments/:id` | GET | `gv:read` | `apps/api/src/gv-citas.ts:355` |
| `/api/gv/appointments/:id` | PATCH | `gv:write` | `apps/api/src/gv-citas.ts:413` |
| `/api/gv/appointments/:id/payments` | POST | `gv:write` | `apps/api/src/gv-citas.ts:464` |
| `/api/gv/banks` | GET | `gv:read` | `apps/api/src/gv.ts:484` |
| `/api/gv/cash` | GET | `gv:reports` | `apps/api/src/gv-caja.ts:93` |
| `/api/gv/cash/:id/proof` | GET | `gv:reports` | `apps/api/src/gv-caja.ts:106` |
| `/api/gv/cash/close` | POST | `gv:write` | `apps/api/src/gv-caja.ts:151` |
| `/api/gv/cash/current` | GET | `gv:read` | `apps/api/src/gv-caja.ts:66` |
| `/api/gv/cash/open` | POST | `gv:write` | `apps/api/src/gv-caja.ts:124` |
| `/api/gv/catalog` | GET | `gv:read` | `apps/api/src/gv.ts:179` |
| `/api/gv/courses` | GET | `gv:read` | `apps/api/src/gv.ts:185` |
| `/api/gv/courses` | POST | `gv:write` | `apps/api/src/gv.ts:235` |
| `/api/gv/courses/:id` | GET | `gv:read` | `apps/api/src/gv.ts:288` |
| `/api/gv/courses/:id` | PATCH | `gv:write` | `apps/api/src/gv.ts:261` |
| `/api/gv/enrollments` | POST | `gv:write` | `apps/api/src/gv.ts:330` |
| `/api/gv/enrollments/:id` | PATCH | `gv:write` | `apps/api/src/gv.ts:377` |
| `/api/gv/import` | POST | `*` | `apps/api/src/gv.ts:1027` |
| `/api/gv/incentives` | GET | `sale:manage` | `apps/api/src/gv.ts:842` |
| `/api/gv/incentives/me` | GET | `gv:read` | `apps/api/src/gv.ts:934` |
| `/api/gv/leads` | GET | `gv:read` | `apps/api/src/gv-citas.ts:489` |
| `/api/gv/leads` | POST | `gv:write` | `apps/api/src/gv-citas.ts:506` |
| `/api/gv/leads/:id` | PATCH | `gv:write` | `apps/api/src/gv-citas.ts:545` |
| `/api/gv/payments` | POST | `gv:write` | `apps/api/src/gv.ts:447` |
| `/api/gv/payments/:id/proof` | GET | `gv:read` | `apps/api/src/gv.ts:461` |
| `/api/gv/payments/:id/review` | POST | `gv:verify` | `apps/api/src/gv.ts:546` |
| `/api/gv/payments/:id/void` | POST | `gv:write` | `apps/api/src/gv.ts:494` |
| `/api/gv/reports` | GET | `gv:reports` | `apps/api/src/gv.ts:618` |
| `/api/gv/reports/export` | GET | `gv:reports` | `apps/api/src/gv.ts:777` |
| `/api/gv/transfers/pending` | GET | `gv:read` | `apps/api/src/gv.ts:994` |
| `/api/health/live` | GET | `pública por diseño (@Public)` | `apps/api/src/app.ts:82` |
| `/api/incentives` | GET | `sale:manage` | `apps/api/src/incentives.ts:749` |
| `/api/incentives/close` | POST | `*` | `apps/api/src/incentives.ts:859` |
| `/api/incentives/export.xlsx` | GET | `sale:manage` | `apps/api/src/incentives.ts:933` |
| `/api/incentives/me` | GET | `sale:write` | `apps/api/src/incentives.ts:760` |
| `/api/incentives/rates` | GET | `sale:manage` | `apps/api/src/incentives.ts:783` |
| `/api/incentives/rates` | PUT | `*` | `apps/api/src/incentives.ts:806` |
| `/api/incentives/receipt.pdf` | GET | `sale:manage` | `apps/api/src/incentives.ts:1030` |
| `/api/inventory-import/apply` | POST | `INVENTORY_IMPORT_PERMISSION` | `apps/api/src/inventory-import.ts:609` |
| `/api/inventory-import/casa/apply` | POST | `INVENTORY_IMPORT_PERMISSION` | `apps/api/src/inventory-import.ts:396` |
| `/api/inventory-import/casa/preview` | POST | `INVENTORY_IMPORT_PERMISSION` | `apps/api/src/inventory-import.ts:364` |
| `/api/inventory-import/preview` | POST | `INVENTORY_IMPORT_PERMISSION` | `apps/api/src/inventory-import.ts:547` |
| `/api/inventory/adjustments` | POST | `inventory:write` | `apps/api/src/inventory.ts:737` |
| `/api/inventory/counts` | GET | `inventory:write` | `apps/api/src/inventory.ts:1618` |
| `/api/inventory/counts` | POST | `inventory:write` | `apps/api/src/inventory.ts:1627` |
| `/api/inventory/counts/:id/apply` | POST | `sale:manage` | `apps/api/src/inventory.ts:1710` |
| `/api/inventory/location-report` | GET | `catalog:read` | `apps/api/src/warehouses.ts:99` |
| `/api/inventory/movements` | GET | `catalog:read` | `apps/api/src/inventory.ts:718` |
| `/api/inventory/stock` | GET | `catalog:read` | `apps/api/src/inventory.ts:646` |
| `/api/inventory/transfers` | GET | `catalog:read` | `apps/api/src/warehouses.ts:139` |
| `/api/inventory/transfers` | POST | `*` | `apps/api/src/warehouses.ts:157` |
| `/api/inventory/warehouses` | GET | `catalog:read` | `apps/api/src/warehouses.ts:59` |
| `/api/inventory/warehouses/:id` | PATCH | `*` | `apps/api/src/warehouses.ts:68` |
| `/api/inventory/without-cost` | GET | `profit:read` | `apps/api/src/inventory.ts:685` |
| `/api/kits` | POST | `catalog:write` | `apps/api/src/catalog.ts:693` |
| `/api/kits/:productId` | DELETE | `catalog:write` | `apps/api/src/catalog.ts:757` |
| `/api/license/license-keys` | GET | `pública por diseño (@Public)` | `apps/api/src/platform-licenses.ts:83` |
| `/api/license/licenses` | GET | `pública por diseño (@Public)` | `apps/api/src/platform-licenses.ts:76` |
| `/api/license/licenses` | POST | `pública por diseño (@Public)` | `apps/api/src/platform-licenses.ts:90` |
| `/api/license/licenses/:installationId/history` | GET | `pública por diseño (@Public)` | `apps/api/src/platform-licenses.ts:103` |
| `/api/license/licenses/:installationId/reissue` | POST | `pública por diseño (@Public)` | `apps/api/src/platform-licenses.ts:133` |
| `/api/license/licenses/:installationId/renew` | POST | `pública por diseño (@Public)` | `apps/api/src/platform-licenses.ts:110` |
| `/api/license/licenses/:installationId/renew-token` | POST | `pública por diseño (@Public)` | `apps/api/src/platform-licenses.ts:154` |
| `/api/license/licenses/:installationId/revoke` | POST | `pública por diseño (@Public)` | `apps/api/src/platform-licenses.ts:144` |
| `/api/license/licenses/:installationId/upgrade` | POST | `pública por diseño (@Public)` | `apps/api/src/platform-licenses.ts:122` |
| `/api/license/licenses/customers` | GET | `pública por diseño (@Public)` | `apps/api/src/platform-licenses.ts:70` |
| `/api/license/licenses/customers` | POST | `pública por diseño (@Public)` | `apps/api/src/platform-licenses.ts:64` |
| `/api/license/renew` | POST | `pública por diseño (@Public)` | `apps/api/src/platform-licenses.ts:185` |
| `/api/license/trial` | POST | `pública por diseño (@Public)` | `apps/api/src/platform-licenses.ts:205` |
| `/api/local-license/usage` | GET | `*` | `apps/api/src/admin.ts:1276` |
| `/api/mcp` | POST | `pública por diseño (@Public)` | `apps/api/src/mcp.ts:139` |
| `/api/mcp/oauth/authorize` | POST | `*` | `apps/api/src/mcp.ts:65` |
| `/api/mcp/oauth/client` | GET | `pública por diseño (@Public)` | `apps/api/src/mcp.ts:53` |
| `/api/mcp/oauth/metadata` | GET | `pública por diseño (@Public)` | `apps/api/src/mcp.ts:38` |
| `/api/mcp/oauth/token` | POST | `pública por diseño (@Public)` | `apps/api/src/mcp.ts:99` |
| `/api/merchandise/attachments/:id` | GET | `inventory:write` | `apps/api/src/merchandise.ts:186` |
| `/api/merchandise/import` | POST | `inventory:write` | `apps/api/src/merchandise.ts:205` |
| `/api/merchandise/operations` | GET | `inventory:write` | `apps/api/src/merchandise.ts:371` |
| `/api/merchandise/operations` | POST | `inventory:write` | `apps/api/src/merchandise.ts:382` |
| `/api/merchandise/options` | GET | `inventory:write` | `apps/api/src/merchandise.ts:167` |
| `/api/merchandise/profiles/:id` | GET | `inventory:write` | `apps/api/src/merchandise.ts:173` |
| `/api/ncf-sequences` | GET | `*` | `apps/api/src/ncf-sequences.ts:114` |
| `/api/ncf-sequences` | POST | `*` | `apps/api/src/ncf-sequences.ts:120` |
| `/api/ncf-sequences/:id` | PATCH | `*` | `apps/api/src/ncf-sequences.ts:170` |
| `/api/notifications/status` | GET | `*` | `apps/api/src/notifications.ts:1090` |
| `/api/notifications/telegram/test` | POST | `*` | `apps/api/src/notifications.ts:1065` |
| `/api/onboarding` | GET | `*` | `apps/api/src/onboarding.ts:18` |
| `/api/onboarding` | POST | `*` | `apps/api/src/onboarding.ts:59` |
| `/api/onboarding/profile` | POST | `*` | `apps/api/src/onboarding.ts:41` |
| `/api/payments/:id/correct-transfer` | POST | `*` | `apps/api/src/sales.ts:4424` |
| `/api/payments/:id/move-cash-session` | POST | `*` | `apps/api/src/sales.ts:4284` |
| `/api/payments/:id/proof` | GET | `authenticated` | `apps/api/src/sales.ts:5306` |
| `/api/payments/:id/proof` | POST | `authenticated` | `apps/api/src/sales.ts:5206` |
| `/api/payments/:id/proof-review` | POST | `sale:manage` | `apps/api/src/transfer-proof-review.ts:88` |
| `/api/payments/:id/reject` | POST | `*` | `apps/api/src/sales.ts:4497` |
| `/api/payments/:id/unverify` | POST | `*` | `apps/api/src/sales.ts:4187` |
| `/api/payments/:id/verify` | POST | `*` | `apps/api/src/sales.ts:4118` |
| `/api/payments/pending-transfers` | GET | `sale:manage` | `apps/api/src/sales.ts:4005` |
| `/api/platform` | GET | `authenticated` | `apps/api/src/support-access.ts:18` |
| `/api/platform/disable` | POST | `*` | `apps/api/src/support-access.ts:67` |
| `/api/platform/enable` | POST | `*` | `apps/api/src/support-access.ts:29` |
| `/api/platform/session` | POST | `pública por diseño (@Public)` | `apps/api/src/platform.ts:143` |
| `/api/platform/summary` | GET | `pública por diseño (@Public)` | `apps/api/src/platform.ts:192` |
| `/api/platform/support-grants` | GET | `pública por diseño (@Public)` | `apps/api/src/support-access.ts:109` |
| `/api/platform/tenants` | GET | `pública por diseño (@Public)` | `apps/api/src/platform.ts:146` |
| `/api/platform/tenants` | POST | `pública por diseño (@Public)` | `apps/api/src/platform.ts:159` |
| `/api/platform/tenants/:slug` | GET | `pública por diseño (@Public)` | `apps/api/src/platform.ts:227` |
| `/api/platform/tenants/:slug/ai-packs` | POST | `pública por diseño (@Public)` | `apps/api/src/platform-ai-packs.ts:144` |
| `/api/platform/tenants/:slug/ai-usage` | GET | `pública por diseño (@Public)` | `apps/api/src/platform-ai-packs.ts:176` |
| `/api/platform/tenants/:slug/password-reset` | POST | `pública por diseño (@Public)` | `apps/api/src/platform.ts:251` |
| `/api/platform/tenants/:slug/payments` | GET | `pública por diseño (@Public)` | `apps/api/src/platform-billing.ts:233` |
| `/api/platform/tenants/:slug/payments` | POST | `pública por diseño (@Public)` | `apps/api/src/platform-billing.ts:95` |
| `/api/platform/tenants/:slug/payments/:id/void` | POST | `pública por diseño (@Public)` | `apps/api/src/platform-billing.ts:178` |
| `/api/platform/tenants/:slug/plan` | POST | `pública por diseño (@Public)` | `apps/api/src/platform.ts:281` |
| `/api/platform/tenants/:slug/reinvite` | POST | `pública por diseño (@Public)` | `apps/api/src/platform.ts:362` |
| `/api/platform/tenants/:slug/revoke-invitation` | POST | `pública por diseño (@Public)` | `apps/api/src/platform.ts:371` |
| `/api/platform/tenants/:slug/support-session` | POST | `pública por diseño (@Public)` | `apps/api/src/support-access.ts:126` |
| `/api/products` | GET | `catalog:read` | `apps/api/src/catalog.ts:289` |
| `/api/products` | POST | `catalog:write` | `apps/api/src/catalog.ts:394` |
| `/api/products/:id` | GET | `catalog:read` | `apps/api/src/catalog.ts:363` |
| `/api/products/:id` | PATCH | `catalog:write` | `apps/api/src/catalog.ts:432` |
| `/api/products/:id/variants` | POST | `catalog:write` | `apps/api/src/catalog.ts:457` |
| `/api/products/import` | POST | `catalog:write` | `apps/api/src/catalog.ts:614` |
| `/api/promotions` | GET | `catalog:read` | `apps/api/src/admin.ts:1589` |
| `/api/promotions` | POST | `promotions:write` | `apps/api/src/admin.ts:1597` |
| `/api/promotions/:id` | PATCH | `promotions:write` | `apps/api/src/admin.ts:1661` |
| `/api/promotions/clearance-candidates` | GET | `promotions:write` | `apps/api/src/alerts.ts:1019` |
| `/api/purchase-orders` | GET | `purchase:write` | `apps/api/src/inventory.ts:1082` |
| `/api/purchase-orders` | POST | `purchase:write` | `apps/api/src/inventory.ts:1094` |
| `/api/purchase-orders/:id/document` | PATCH | `purchase:write` | `apps/api/src/inventory.ts:1144` |
| `/api/purchase-orders/:id/receive` | POST | `purchase:write` | `apps/api/src/inventory.ts:1168` |
| `/api/quotes` | GET | `sale:write` | `apps/api/src/admin.ts:861` |
| `/api/quotes` | POST | `sale:write` | `apps/api/src/admin.ts:867` |
| `/api/quotes/:id/convert` | POST | `sale:write` | `apps/api/src/admin.ts:934` |
| `/api/reportes` | GET | `reports:read` | `apps/api/src/reports.ts:1008` |
| `/api/reportes/:name/guia` | GET | `reports:read` | `apps/api/src/reports.ts:1022` |
| `/api/reports/:name` | GET | `reports:read` | `apps/api/src/reports.ts:1031` |
| `/api/reports/:name/export` | GET | `reports:read` | `apps/api/src/reports.ts:948` |
| `/api/reports/cost-recalc` | GET | `profit:read` | `apps/api/src/sales.ts:2674` |
| `/api/reports/formal` | GET | `reports:read` | `apps/api/src/formal-report.ts:50` |
| `/api/reports/income-by-day` | GET | `reports:read` | `apps/api/src/income-report.ts:307` |
| `/api/returns` | POST | `sale:manage` | `apps/api/src/sales.ts:4617` |
| `/api/returns/:id/credit-note.pdf` | GET | `sale:manage` | `apps/api/src/sales.ts:5115` |
| `/api/roles` | GET | `*` | `apps/api/src/admin.ts:1553` |
| `/api/roles/:id` | PUT | `*` | `apps/api/src/admin.ts:1556` |
| `/api/sales` | GET | `sale:write` | `apps/api/src/sales.ts:2143` |
| `/api/sales` | POST | `sale:write` | `apps/api/src/sales.ts:1947` |
| `/api/sales/:id/cod-collections` | POST | `*` | `apps/api/src/sales.ts:5191` |
| `/api/sales/:id/courier` | PATCH | `*` | `apps/api/src/courier.ts:68` |
| `/api/sales/:id/credit-collections` | POST | `sale:write` | `apps/api/src/sales.ts:5965` |
| `/api/sales/:id/installments` | POST | `*` | `apps/api/src/sales.ts:5176` |
| `/api/sales/:id/items/:itemId/cost` | POST | `*` | `apps/api/src/sales.ts:2796` |
| `/api/sales/:id/mark-wholesale` | POST | `*` | `apps/api/src/sales.ts:2574` |
| `/api/sales/:id/payments/:paymentId/correct-method` | POST | `*` | `apps/api/src/sales.ts:2972` |
| `/api/sales/:id/payments/replace` | POST | `*` | `apps/api/src/sales.ts:3268` |
| `/api/sales/:id/receipt.pdf` | GET | `sale:write` | `apps/api/src/sales.ts:6230` |
| `/api/sales/:id/seller` | POST | `*` | `apps/api/src/sales.ts:2623` |
| `/api/sales/:id/void` | POST | `*` | `apps/api/src/sales.ts:3627` |
| `/api/sales/:id/void-requests` | POST | `sale:write` | `apps/api/src/sales.ts:2344` |
| `/api/sales/mine/:period` | GET | `sale:write` | `apps/api/src/reports.ts:1740` |
| `/api/sales/offline-resolution` | POST | `sale:write` | `apps/api/src/offline-sales.ts:41` |
| `/api/sales/offline-review/discard` | POST | `sale:write` | `apps/api/src/offline-sale-review.ts:91` |
| `/api/sales/sync` | POST | `sale:write` | `apps/api/src/sales.ts:1953` |
| `/api/settings` | GET | `catalog:read` | `apps/api/src/admin.ts:953` |
| `/api/settings` | PUT | `*` | `apps/api/src/admin.ts:989` |
| `/api/settings/logo` | POST | `*` | `apps/api/src/admin.ts:1118` |
| `/api/settings/usd-rate/confirm` | POST | `*` | `apps/api/src/admin.ts:1096` |
| `/api/staff` | GET | `sale:write` | `apps/api/src/admin.ts:1223` |
| `/api/supplier-payments` | POST | `purchase:write` | `apps/api/src/admin.ts:659` |
| `/api/suppliers` | GET | `purchase:write` | `apps/api/src/admin.ts:634` |
| `/api/suppliers` | POST | `purchase:write` | `apps/api/src/admin.ts:642` |
| `/api/support-info` | GET | `authenticated` | `apps/api/src/support.ts:19` |
| `/api/survey/mine` | GET | `sale:write` | `apps/api/src/cashier-survey.ts:13` |
| `/api/survey/mine` | POST | `sale:write` | `apps/api/src/cashier-survey.ts:22` |
| `/api/survey/summary` | GET | `reports:read` | `apps/api/src/cashier-survey.ts:40` |
| `/api/tenant/export` | GET | `*` | `apps/api/src/tenant-export.ts:362` |
| `/api/tenant/status` | GET | `authenticated` | `apps/api/src/tenant-lifecycle-controller.ts:8` |
| `/api/terminals` | GET | `sale:manage` | `apps/api/src/realtime.ts:395` |
| `/api/terminals/:id/approve` | POST | `sale:manage` | `apps/api/src/realtime.ts:284` |
| `/api/terminals/:id/approve-with-pin` | POST | `authenticated` | `apps/api/src/realtime.ts:291` |
| `/api/terminals/:id/register` | PATCH | `*` | `apps/api/src/admin.ts:1154` |
| `/api/terminals/:id/rename` | POST | `authenticated` | `apps/api/src/realtime.ts:352` |
| `/api/terminals/:id/revoke` | POST | `sale:manage` | `apps/api/src/realtime.ts:443` |
| `/api/terminals/current` | GET | `authenticated` | `apps/api/src/realtime.ts:387` |
| `/api/terminals/register` | POST | `authenticated` | `apps/api/src/realtime.ts:168` |
| `/api/users` | GET | `*` | `apps/api/src/admin.ts:1243` |
| `/api/users` | POST | `*` | `apps/api/src/admin.ts:1292` |
| `/api/users/:id` | PATCH | `*` | `apps/api/src/admin.ts:1358` |
| `/api/users/:id/reset-password` | POST | `*` | `apps/api/src/admin.ts:1483` |
| `/api/variants/:id` | PATCH | `catalog:write` | `apps/api/src/catalog.ts:522` |
| `/api/void-requests` | GET | `sale:write` | `apps/api/src/sales.ts:2295` |
| `/api/void-requests/:id/approve` | POST | `*` | `apps/api/src/sales.ts:2540` |
| `/api/void-requests/:id/cancel` | POST | `sale:write` | `apps/api/src/sales.ts:2433` |
| `/api/void-requests/:id/reject` | POST | `*` | `apps/api/src/sales.ts:2483` |
