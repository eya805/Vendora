# Coverage report

182 contract operations (P0 4, P1 128, P2 50), 182 handlers, plus health and two signed file-transfer routes.

Real tables: users, sessions, tenants, memberships, products, inventory_balances, stock_movements, invoices, invoice_lines, idempotency_keys, audit_log, operators, operator_sessions, rate_limits, file_contents (file bytes as bytea, no local disk). The long tail (subscriptions, billing requests, plans, parties, payments, cash, tickets, files, jobs, settings, leads, feedback, feature flags, invitations, resets, notifications...) is tenant/platform-scoped JSONB documents in `entities`, accessed through scope-checking helpers with an optimistic version lock. Drizzle defines the schema shapes; runtime queries are parameterized SQL through `pg` (PGlite in tests), not the Drizzle query builder. Migrations are idempotent bootstrap/upgrade SQL, not a versioned migration history.

Integration tests exercise the P0 money path, isolation, permissions, refresh rotation, invoices/returns/parties/payments, files/import/export, manual billing approval, bootstrap/admin accounts/must-change/deactivation/subscription adjustment, CORS and validation, the serverless cold-start entry and database file round-trips. Most admin long-tail operations have no dedicated test yet.

## P0: 4/4 plain DB-backed, 0 with a noted boundary

| operationId | Method | Path | Status |
|---|---|---|---|
| getProducts | GET | `/products` | implemented (DB-backed) |
| postProducts | POST | `/products` | implemented (DB-backed) |
| postPurchases | POST | `/purchases` | implemented (DB-backed) |
| postSales | POST | `/sales` | implemented (DB-backed) |

## P1: 121/128 plain DB-backed, 7 with a noted boundary

| operationId | Method | Path | Status |
|---|---|---|---|
| postAdminAccounts | POST | `/admin/accounts` | implemented (DB-backed) |
| getAdminAudit | GET | `/admin/audit` | implemented (DB-backed) |
| getAdminAuditId | GET | `/admin/audit/{id}` | implemented (DB-backed) |
| postAdminAuthAccept | POST | `/admin/auth/accept` | implemented (DB-backed) |
| postAdminAuthLogin | POST | `/admin/auth/login` | implemented (DB-backed) |
| postAdminAuthLogout | POST | `/admin/auth/logout` | implemented (DB-backed) |
| postAdminAuthRecovery | POST | `/admin/auth/recovery` | records a hashed token; no email/SMS delivery wired |
| postAdminAuthRefresh | POST | `/admin/auth/refresh` | implemented (DB-backed) |
| postAdminAuthReset | POST | `/admin/auth/reset` | implemented (DB-backed) |
| postAdminAuthStepUp | POST | `/admin/auth/step-up` | implemented (DB-backed) |
| getAdminBusinesses | GET | `/admin/businesses` | implemented (DB-backed) |
| getAdminBusinessesId | GET | `/admin/businesses/{id}` | implemented (DB-backed) |
| getAdminBusinessesIdMembers | GET | `/admin/businesses/{id}/members` | implemented (DB-backed) |
| postAdminBusinessesIdRestore | POST | `/admin/businesses/{id}/restore` | implemented (DB-backed) |
| postAdminBusinessesIdSuspend | POST | `/admin/businesses/{id}/suspend` | implemented (DB-backed) |
| getAdminHealth | GET | `/admin/health` | API/DB/queue only; backup state unknown |
| getAdminIndustries | GET | `/admin/industries` | implemented (DB-backed) |
| postAdminIndustries | POST | `/admin/industries` | implemented (DB-backed) |
| putAdminIndustriesId | PUT | `/admin/industries/{id}` | implemented (DB-backed) |
| postAdminIndustriesIdPublish | POST | `/admin/industries/{id}/publish` | implemented (DB-backed) |
| getAdminJobs | GET | `/admin/jobs` | implemented (DB-backed) |
| getAdminJobsId | GET | `/admin/jobs/{id}` | implemented (DB-backed) |
| postAdminJobsIdRetry | POST | `/admin/jobs/{id}/retry` | marks queued only; no worker picks it up |
| getAdminLeads | GET | `/admin/leads` | implemented (DB-backed) |
| patchAdminLeadsId | PATCH | `/admin/leads/{id}` | implemented (DB-backed) |
| getAdminLeadsIdContact | GET | `/admin/leads/{id}/contact` | implemented (DB-backed) |
| postAdminMembershipsIdRevoke | POST | `/admin/memberships/{id}/revoke` | implemented (DB-backed) |
| getAdminOverview | GET | `/admin/overview` | implemented (DB-backed) |
| getAdminPayments | GET | `/admin/payments` | implemented (DB-backed) |
| getAdminPaymentsId | GET | `/admin/payments/{id}` | implemented (DB-backed) |
| postAdminPaymentsIdApprove | POST | `/admin/payments/{id}/approve` | implemented (DB-backed) |
| postAdminPaymentsIdAssign | POST | `/admin/payments/{id}/assign` | implemented (DB-backed) |
| postAdminPaymentsIdMatch | POST | `/admin/payments/{id}/match` | implemented (DB-backed) |
| getAdminPaymentsIdProof | GET | `/admin/payments/{id}/proof` | implemented (DB-backed) |
| postAdminPaymentsIdReject | POST | `/admin/payments/{id}/reject` | implemented (DB-backed) |
| postAdminPaymentsIdRequestCorrection | POST | `/admin/payments/{id}/request-correction` | implemented (DB-backed) |
| getAdminPlans | GET | `/admin/plans` | implemented (DB-backed) |
| postAdminPlans | POST | `/admin/plans` | implemented (DB-backed) |
| putAdminPlansId | PUT | `/admin/plans/{id}` | implemented (DB-backed) |
| postAdminPlansIdArchive | POST | `/admin/plans/{id}/archive` | implemented (DB-backed) |
| postAdminPlansIdNewVersion | POST | `/admin/plans/{id}/new-version` | implemented (DB-backed) |
| postAdminPlansIdPublish | POST | `/admin/plans/{id}/publish` | implemented (DB-backed) |
| getAdminSettings | GET | `/admin/settings` | implemented (DB-backed) |
| putAdminSettingsDraft | PUT | `/admin/settings/draft` | implemented (DB-backed) |
| postAdminSettingsPublish | POST | `/admin/settings/publish` | implemented (DB-backed) |
| getAdminSubscriptions | GET | `/admin/subscriptions` | implemented (DB-backed) |
| postAdminSubscriptionsIdAdjust | POST | `/admin/subscriptions/{id}/adjust` | implemented (DB-backed) |
| postAdminSubscriptionsIdExtendTrial | POST | `/admin/subscriptions/{id}/extend-trial` | implemented (DB-backed) |
| getAdminTeam | GET | `/admin/team` | implemented (DB-backed) |
| postAdminTeamInvitations | POST | `/admin/team/invitations` | records a hashed token; no email/SMS delivery wired |
| getAdminTeamPermissions | GET | `/admin/team/permissions` | implemented (DB-backed) |
| patchAdminTeamId | PATCH | `/admin/team/{id}` | implemented (DB-backed) |
| postAdminTeamIdRevoke | POST | `/admin/team/{id}/revoke` | implemented (DB-backed) |
| getAdminTickets | GET | `/admin/tickets` | implemented (DB-backed) |
| getAdminTicketsId | GET | `/admin/tickets/{id}` | implemented (DB-backed) |
| patchAdminTicketsId | PATCH | `/admin/tickets/{id}` | implemented (DB-backed) |
| getAdminTicketsIdMessages | GET | `/admin/tickets/{id}/messages` | implemented (DB-backed) |
| postAdminTicketsIdMessages | POST | `/admin/tickets/{id}/messages` | implemented (DB-backed) |
| getAdminUsers | GET | `/admin/users` | implemented (DB-backed) |
| getAdminUsersId | GET | `/admin/users/{id}` | implemented (DB-backed) |
| postAdminUsersIdRevokeSessions | POST | `/admin/users/{id}/revoke-sessions` | implemented (DB-backed) |
| postAdminUsersIdStatus | POST | `/admin/users/{id}/status` | implemented (DB-backed) |
| getAudit | GET | `/audit` | implemented (DB-backed) |
| postAuthForgotPassword | POST | `/auth/forgot-password` | records a hashed token; no email/SMS delivery wired |
| postAuthLogin | POST | `/auth/login` | implemented (DB-backed) |
| postAuthLogout | POST | `/auth/logout` | implemented (DB-backed) |
| postAuthRefresh | POST | `/auth/refresh` | implemented (DB-backed) |
| postAuthRegister | POST | `/auth/register` | implemented (DB-backed) |
| postAuthResetPassword | POST | `/auth/reset-password` | implemented (DB-backed) |
| postAuthSwitchTenant | POST | `/auth/switch-tenant` | implemented (DB-backed) |
| getBillingInstructions | GET | `/billing/instructions` | implemented (DB-backed) |
| getBillingRequests | GET | `/billing/requests` | implemented (DB-backed) |
| postBillingRequests | POST | `/billing/requests` | implemented (DB-backed) |
| getBillingRequestsId | GET | `/billing/requests/{id}` | implemented (DB-backed) |
| postBillingRequestsIdResubmit | POST | `/billing/requests/{id}/resubmit` | implemented (DB-backed) |
| getBillingSubscription | GET | `/billing/subscription` | implemented (DB-backed) |
| postBusinesses | POST | `/businesses` | implemented (DB-backed) |
| getFeedback | GET | `/feedback` | implemented (DB-backed) |
| postFeedback | POST | `/feedback` | implemented (DB-backed) |
| postFilesUploads | POST | `/files/uploads` | implemented (DB-backed) |
| getFilesId | GET | `/files/{id}` | implemented (DB-backed) |
| postFilesIdComplete | POST | `/files/{id}/complete` | implemented (DB-backed) |
| getFilesIdDownload | GET | `/files/{id}/download` | implemented (DB-backed) |
| postInventoryAdjustments | POST | `/inventory/adjustments` | implemented (DB-backed) |
| getInventoryBalances | GET | `/inventory/balances` | implemented (DB-backed) |
| getInventoryMovements | GET | `/inventory/movements` | implemented (DB-backed) |
| postInvitations | POST | `/invitations` | records a hashed token; no email/SMS delivery wired |
| postInvitationsAccept | POST | `/invitations/accept` | implemented (DB-backed) |
| postInvitationsIdRevoke | POST | `/invitations/{id}/revoke` | implemented (DB-backed) |
| getMe | GET | `/me` | implemented (DB-backed) |
| patchMe | PATCH | `/me` | implemented (DB-backed) |
| postMeChangePassword | POST | `/me/change-password` | implemented (DB-backed) |
| getMeSessions | GET | `/me/sessions` | implemented (DB-backed) |
| postMeSessionsIdRevoke | POST | `/me/sessions/{id}/revoke` | implemented (DB-backed) |
| getMembers | GET | `/members` | implemented (DB-backed) |
| patchMembersId | PATCH | `/members/{id}` | implemented (DB-backed) |
| postMembersIdRevoke | POST | `/members/{id}/revoke` | implemented (DB-backed) |
| getNotifications | GET | `/notifications` | implemented (DB-backed) |
| postNotificationsIdRead | POST | `/notifications/{id}/read` | implemented (DB-backed) |
| getProductCategories | GET | `/product-categories` | implemented (DB-backed) |
| postProductCategories | POST | `/product-categories` | implemented (DB-backed) |
| getProductsId | GET | `/products/{id}` | implemented (DB-backed) |
| patchProductsId | PATCH | `/products/{id}` | implemented (DB-backed) |
| postProductsIdArchive | POST | `/products/{id}/archive` | implemented (DB-backed) |
| getProductsIdUnits | GET | `/products/{id}/units` | implemented (DB-backed) |
| getPublicDemo | GET | `/public/demo` | static fixture by design |
| getPublicIndustries | GET | `/public/industries` | implemented (DB-backed) |
| getPublicIndustriesSlug | GET | `/public/industries/{slug}` | implemented (DB-backed) |
| postPublicLeads | POST | `/public/leads` | implemented (DB-backed) |
| getPublicPlans | GET | `/public/plans` | implemented (DB-backed) |
| getPublicSite | GET | `/public/site` | implemented (DB-backed) |
| getPurchaseInvoicesId | GET | `/purchase-invoices/{id}` | implemented (DB-backed) |
| postPurchaseInvoicesIdVoid | POST | `/purchase-invoices/{id}/void` | implemented (DB-backed) |
| postPurchaseReturns | POST | `/purchase-returns` | implemented (DB-backed) |
| getPurchaseReturnsId | GET | `/purchase-returns/{id}` | implemented (DB-backed) |
| getReportsDeadStock | GET | `/reports/dead-stock` | implemented (DB-backed) |
| getReportsLowStock | GET | `/reports/low-stock` | implemented (DB-backed) |
| getSalesInvoicesId | GET | `/sales-invoices/{id}` | implemented (DB-backed) |
| postSalesInvoicesIdVoid | POST | `/sales-invoices/{id}/void` | implemented (DB-backed) |
| postSalesReturns | POST | `/sales-returns` | implemented (DB-backed) |
| getSalesReturnsId | GET | `/sales-returns/{id}` | implemented (DB-backed) |
| getTenant | GET | `/tenant` | implemented (DB-backed) |
| patchTenant | PATCH | `/tenant` | implemented (DB-backed) |
| getTickets | GET | `/tickets` | implemented (DB-backed) |
| postTickets | POST | `/tickets` | implemented (DB-backed) |
| getTicketsIdMessages | GET | `/tickets/{id}/messages` | implemented (DB-backed) |
| postTicketsIdMessages | POST | `/tickets/{id}/messages` | implemented (DB-backed) |
| getWorkspace | GET | `/workspace` | implemented (DB-backed) |

## P2: 44/50 plain DB-backed, 6 with a noted boundary

| operationId | Method | Path | Status |
|---|---|---|---|
| getAdminAnalytics | GET | `/admin/analytics` | real totals; byIndustry still empty |
| getAdminFeatures | GET | `/admin/features` | implemented (DB-backed) |
| postAdminFeatures | POST | `/admin/features` | implemented (DB-backed) |
| putAdminFeaturesId | PUT | `/admin/features/{id}` | implemented (DB-backed) |
| postAdminFeaturesIdPublish | POST | `/admin/features/{id}/publish` | flag stored and exposed; no rollout percentage enforcement |
| postAdminFeaturesIdRollback | POST | `/admin/features/{id}/rollback` | implemented (DB-backed) |
| getAdminFeedback | GET | `/admin/feedback` | implemented (DB-backed) |
| patchAdminFeedbackId | PATCH | `/admin/feedback/{id}` | implemented (DB-backed) |
| postAdminFeedbackIdMerge | POST | `/admin/feedback/{id}/merge` | implemented (DB-backed) |
| postAdminFeedbackIdPublish | POST | `/admin/feedback/{id}/publish` | implemented (DB-backed) |
| postAdminPaymentsIdRefunds | POST | `/admin/payments/{id}/refunds` | implemented (DB-backed) |
| getCashAccounts | GET | `/cash-accounts` | implemented (DB-backed) |
| postCashAccounts | POST | `/cash-accounts` | implemented (DB-backed) |
| postCashTransfers | POST | `/cash-transfers` | implemented (DB-backed) |
| getCustomerPrices | GET | `/customer-prices` | implemented (DB-backed) |
| putCustomerPrices | PUT | `/customer-prices` | implemented (DB-backed) |
| getExpenses | GET | `/expenses` | implemented (DB-backed) |
| postExpenses | POST | `/expenses` | implemented (DB-backed) |
| postExpensesIdReverse | POST | `/expenses/{id}/reverse` | implemented (DB-backed) |
| postExports | POST | `/exports` | runs synchronously in-request; profit export is a pointer note |
| postImportsPreview | POST | `/imports/preview` | implemented (DB-backed) |
| postImportsIdCommit | POST | `/imports/{id}/commit` | runs synchronously in-request; CSV/JSON only, no worker |
| getJobsId | GET | `/jobs/{id}` | implemented (DB-backed) |
| getParties | GET | `/parties` | implemented (DB-backed) |
| postParties | POST | `/parties` | implemented (DB-backed) |
| getPartiesId | GET | `/parties/{id}` | implemented (DB-backed) |
| patchPartiesId | PATCH | `/parties/{id}` | implemented (DB-backed) |
| getPartiesIdStatement | GET | `/parties/{id}/statement` | implemented (DB-backed) |
| getPayments | GET | `/payments` | implemented (DB-backed) |
| postPayments | POST | `/payments` | implemented (DB-backed) |
| getPaymentsId | GET | `/payments/{id}` | implemented (DB-backed) |
| postPaymentsIdReverse | POST | `/payments/{id}/reverse` | implemented (DB-backed) |
| postProductsIdUnits | POST | `/products/{id}/units` | implemented (DB-backed) |
| getPurchaseInvoices | GET | `/purchase-invoices` | implemented (DB-backed) |
| postPurchaseInvoices | POST | `/purchase-invoices` | implemented (DB-backed) |
| postPurchaseInvoicesPreview | POST | `/purchase-invoices/preview` | implemented (DB-backed) |
| putPurchaseInvoicesId | PUT | `/purchase-invoices/{id}` | implemented (DB-backed) |
| getPurchaseInvoicesIdPdf | GET | `/purchase-invoices/{id}/pdf` | stubbed boundary (printable HTML, not PDF) |
| postPurchaseInvoicesIdPost | POST | `/purchase-invoices/{id}/post` | implemented (DB-backed) |
| getReplacementQuotes | GET | `/replacement-quotes` | implemented (DB-backed) |
| postReplacementQuotes | POST | `/replacement-quotes` | implemented (DB-backed) |
| getReportsBreakdown | GET | `/reports/breakdown` | implemented (DB-backed) |
| getReportsDashboard | GET | `/reports/dashboard` | implemented (DB-backed) |
| getReportsProfit | GET | `/reports/profit` | implemented (DB-backed) |
| getSalesInvoices | GET | `/sales-invoices` | implemented (DB-backed) |
| postSalesInvoices | POST | `/sales-invoices` | implemented (DB-backed) |
| postSalesInvoicesPreview | POST | `/sales-invoices/preview` | implemented (DB-backed) |
| putSalesInvoicesId | PUT | `/sales-invoices/{id}` | implemented (DB-backed) |
| postSalesInvoicesIdConfirm | POST | `/sales-invoices/{id}/confirm` | implemented (DB-backed) |
| getSalesInvoicesIdPdf | GET | `/sales-invoices/{id}/pdf` | stubbed boundary (printable HTML, not PDF) |

