# API Routes (generated from src/contracts/operations.json, derived from docs/openapi.yaml)

Base: `/api/v1` — envelope `{data, meta:{requestId}}` / `{error:{code,message,requestId,details}}`

182 contract operations, each with a handler. "Implemented" means a real Postgres-backed route; it does not mean every operation has an integration test or a finished external subsystem. See docs/COVERAGE.md and README.

## P0 (4)

| Method | Path | operationId | Scope | Permission | Idempotency | Status |
|---|---|---|---|---|---|---|
| GET | `/products` | getProducts | tenant | products.read | - | implemented (DB-backed) |
| POST | `/products` | postProducts | tenant | products.write | required | implemented (DB-backed) |
| POST | `/purchases` | postPurchases | tenant | purchase.post | required | implemented (DB-backed) |
| POST | `/sales` | postSales | tenant | sales.confirm | required | implemented (DB-backed) |

## P1 (128)

| Method | Path | operationId | Scope | Permission | Idempotency | Status |
|---|---|---|---|---|---|---|
| POST | `/admin/accounts` | postAdminAccounts | operator | user.manage | required | implemented (DB-backed) |
| GET | `/admin/audit` | getAdminAudit | operator | audit.read | - | implemented (DB-backed) |
| GET | `/admin/audit/{id}` | getAdminAuditId | operator | audit.read | - | implemented (DB-backed) |
| POST | `/admin/auth/accept` | postAdminAuthAccept | public | public | - | implemented (DB-backed) |
| POST | `/admin/auth/login` | postAdminAuthLogin | public | public | - | implemented (DB-backed) |
| POST | `/admin/auth/logout` | postAdminAuthLogout | operator | refresh | - | implemented (DB-backed) |
| POST | `/admin/auth/recovery` | postAdminAuthRecovery | public | public | - | records a hashed token; no email/SMS delivery wired |
| POST | `/admin/auth/refresh` | postAdminAuthRefresh | operator | refresh | - | implemented (DB-backed) |
| POST | `/admin/auth/reset` | postAdminAuthReset | public | public | - | implemented (DB-backed) |
| POST | `/admin/auth/step-up` | postAdminAuthStepUp | operator | operator.self | - | implemented (DB-backed) |
| GET | `/admin/businesses` | getAdminBusinesses | operator | org.read | - | implemented (DB-backed) |
| GET | `/admin/businesses/{id}` | getAdminBusinessesId | operator | org.read | - | implemented (DB-backed) |
| GET | `/admin/businesses/{id}/members` | getAdminBusinessesIdMembers | operator | org.read | - | implemented (DB-backed) |
| POST | `/admin/businesses/{id}/restore` | postAdminBusinessesIdRestore | operator | org.manage | required | implemented (DB-backed) |
| POST | `/admin/businesses/{id}/suspend` | postAdminBusinessesIdSuspend | operator | org.manage | required | implemented (DB-backed) |
| GET | `/admin/health` | getAdminHealth | operator | health.read | - | API/DB/queue only; backup state unknown |
| GET | `/admin/industries` | getAdminIndustries | operator | industry.manage | - | implemented (DB-backed) |
| POST | `/admin/industries` | postAdminIndustries | operator | industry.manage | required | implemented (DB-backed) |
| PUT | `/admin/industries/{id}` | putAdminIndustriesId | operator | industry.manage | required | implemented (DB-backed) |
| POST | `/admin/industries/{id}/publish` | postAdminIndustriesIdPublish | operator | industry.manage | required | implemented (DB-backed) |
| GET | `/admin/jobs` | getAdminJobs | operator | health.read | - | implemented (DB-backed) |
| GET | `/admin/jobs/{id}` | getAdminJobsId | operator | health.read | - | implemented (DB-backed) |
| POST | `/admin/jobs/{id}/retry` | postAdminJobsIdRetry | operator | health.retry | required | marks queued only; no worker picks it up |
| GET | `/admin/leads` | getAdminLeads | operator | lead.manage | - | implemented (DB-backed) |
| PATCH | `/admin/leads/{id}` | patchAdminLeadsId | operator | lead.manage | required | implemented (DB-backed) |
| GET | `/admin/leads/{id}/contact` | getAdminLeadsIdContact | operator | lead.contact | - | implemented (DB-backed) |
| POST | `/admin/memberships/{id}/revoke` | postAdminMembershipsIdRevoke | operator | user.manage | required | implemented (DB-backed) |
| GET | `/admin/overview` | getAdminOverview | operator | overview.read | - | implemented (DB-backed) |
| GET | `/admin/payments` | getAdminPayments | operator | review.read | - | implemented (DB-backed) |
| GET | `/admin/payments/{id}` | getAdminPaymentsId | operator | review.read | - | implemented (DB-backed) |
| POST | `/admin/payments/{id}/approve` | postAdminPaymentsIdApprove | operator | review.decide | required | implemented (DB-backed) |
| POST | `/admin/payments/{id}/assign` | postAdminPaymentsIdAssign | operator | review.decide | required | implemented (DB-backed) |
| POST | `/admin/payments/{id}/match` | postAdminPaymentsIdMatch | operator | review.decide | required | implemented (DB-backed) |
| GET | `/admin/payments/{id}/proof` | getAdminPaymentsIdProof | operator | review.read | - | implemented (DB-backed) |
| POST | `/admin/payments/{id}/reject` | postAdminPaymentsIdReject | operator | review.decide | required | implemented (DB-backed) |
| POST | `/admin/payments/{id}/request-correction` | postAdminPaymentsIdRequestCorrection | operator | review.decide | required | implemented (DB-backed) |
| GET | `/admin/plans` | getAdminPlans | operator | plan.manage | - | implemented (DB-backed) |
| POST | `/admin/plans` | postAdminPlans | operator | plan.manage | required | implemented (DB-backed) |
| PUT | `/admin/plans/{id}` | putAdminPlansId | operator | plan.manage | required | implemented (DB-backed) |
| POST | `/admin/plans/{id}/archive` | postAdminPlansIdArchive | operator | plan.manage | required | implemented (DB-backed) |
| POST | `/admin/plans/{id}/new-version` | postAdminPlansIdNewVersion | operator | plan.manage | required | implemented (DB-backed) |
| POST | `/admin/plans/{id}/publish` | postAdminPlansIdPublish | operator | plan.manage | required | implemented (DB-backed) |
| GET | `/admin/settings` | getAdminSettings | operator | settings.manage | - | implemented (DB-backed) |
| PUT | `/admin/settings/draft` | putAdminSettingsDraft | operator | settings.manage | required | implemented (DB-backed) |
| POST | `/admin/settings/publish` | postAdminSettingsPublish | operator | settings.manage | required | implemented (DB-backed) |
| GET | `/admin/subscriptions` | getAdminSubscriptions | operator | subscription.read | - | implemented (DB-backed) |
| POST | `/admin/subscriptions/{id}/adjust` | postAdminSubscriptionsIdAdjust | operator | subscription.manage | required | implemented (DB-backed) |
| POST | `/admin/subscriptions/{id}/extend-trial` | postAdminSubscriptionsIdExtendTrial | operator | subscription.manage | required | implemented (DB-backed) |
| GET | `/admin/team` | getAdminTeam | operator | operator.manage | - | implemented (DB-backed) |
| POST | `/admin/team/invitations` | postAdminTeamInvitations | operator | operator.manage | required | records a hashed token; no email/SMS delivery wired |
| GET | `/admin/team/permissions` | getAdminTeamPermissions | operator | operator.manage | - | implemented (DB-backed) |
| PATCH | `/admin/team/{id}` | patchAdminTeamId | operator | operator.manage | required | implemented (DB-backed) |
| POST | `/admin/team/{id}/revoke` | postAdminTeamIdRevoke | operator | operator.manage | required | implemented (DB-backed) |
| GET | `/admin/tickets` | getAdminTickets | operator | support.use | - | implemented (DB-backed) |
| GET | `/admin/tickets/{id}` | getAdminTicketsId | operator | support.use | - | implemented (DB-backed) |
| PATCH | `/admin/tickets/{id}` | patchAdminTicketsId | operator | support.use | required | implemented (DB-backed) |
| GET | `/admin/tickets/{id}/messages` | getAdminTicketsIdMessages | operator | support.use | - | implemented (DB-backed) |
| POST | `/admin/tickets/{id}/messages` | postAdminTicketsIdMessages | operator | support.use | required | implemented (DB-backed) |
| GET | `/admin/users` | getAdminUsers | operator | user.read | - | implemented (DB-backed) |
| GET | `/admin/users/{id}` | getAdminUsersId | operator | user.read | - | implemented (DB-backed) |
| POST | `/admin/users/{id}/revoke-sessions` | postAdminUsersIdRevokeSessions | operator | user.manage | required | implemented (DB-backed) |
| POST | `/admin/users/{id}/status` | postAdminUsersIdStatus | operator | user.manage | required | implemented (DB-backed) |
| GET | `/audit` | getAudit | tenant | team.manage | - | implemented (DB-backed) |
| POST | `/auth/forgot-password` | postAuthForgotPassword | public | public | - | records a hashed token; no email/SMS delivery wired |
| POST | `/auth/login` | postAuthLogin | public | public | - | implemented (DB-backed) |
| POST | `/auth/logout` | postAuthLogout | user | refresh | - | implemented (DB-backed) |
| POST | `/auth/refresh` | postAuthRefresh | user | refresh | - | implemented (DB-backed) |
| POST | `/auth/register` | postAuthRegister | public | public | required | implemented (DB-backed) |
| POST | `/auth/reset-password` | postAuthResetPassword | public | public | - | implemented (DB-backed) |
| POST | `/auth/switch-tenant` | postAuthSwitchTenant | user | session | - | implemented (DB-backed) |
| GET | `/billing/instructions` | getBillingInstructions | tenant | billing.manage | - | implemented (DB-backed) |
| GET | `/billing/requests` | getBillingRequests | tenant | billing.manage | - | implemented (DB-backed) |
| POST | `/billing/requests` | postBillingRequests | tenant | billing.manage | required | implemented (DB-backed) |
| GET | `/billing/requests/{id}` | getBillingRequestsId | tenant | billing.manage | - | implemented (DB-backed) |
| POST | `/billing/requests/{id}/resubmit` | postBillingRequestsIdResubmit | tenant | billing.manage | required | implemented (DB-backed) |
| GET | `/billing/subscription` | getBillingSubscription | tenant | billing.manage | - | implemented (DB-backed) |
| POST | `/businesses` | postBusinesses | user | session | required | implemented (DB-backed) |
| GET | `/feedback` | getFeedback | tenant | help.use | - | implemented (DB-backed) |
| POST | `/feedback` | postFeedback | tenant | help.use | required | implemented (DB-backed) |
| POST | `/files/uploads` | postFilesUploads | tenant | files.use | required | implemented (DB-backed) |
| GET | `/files/{id}` | getFilesId | tenant | files.use | - | implemented (DB-backed) |
| POST | `/files/{id}/complete` | postFilesIdComplete | tenant | files.use | required | implemented (DB-backed) |
| GET | `/files/{id}/download` | getFilesIdDownload | tenant | files.use | - | implemented (DB-backed) |
| POST | `/inventory/adjustments` | postInventoryAdjustments | tenant | inventory.adjust | required | implemented (DB-backed) |
| GET | `/inventory/balances` | getInventoryBalances | tenant | products.read | - | implemented (DB-backed) |
| GET | `/inventory/movements` | getInventoryMovements | tenant | products.read | - | implemented (DB-backed) |
| POST | `/invitations` | postInvitations | tenant | team.manage | required | records a hashed token; no email/SMS delivery wired |
| POST | `/invitations/accept` | postInvitationsAccept | user | session | required | implemented (DB-backed) |
| POST | `/invitations/{id}/revoke` | postInvitationsIdRevoke | tenant | team.manage | required | implemented (DB-backed) |
| GET | `/me` | getMe | user | session | - | implemented (DB-backed) |
| PATCH | `/me` | patchMe | user | session | - | implemented (DB-backed) |
| POST | `/me/change-password` | postMeChangePassword | user | session | - | implemented (DB-backed) |
| GET | `/me/sessions` | getMeSessions | user | session | - | implemented (DB-backed) |
| POST | `/me/sessions/{id}/revoke` | postMeSessionsIdRevoke | user | session | - | implemented (DB-backed) |
| GET | `/members` | getMembers | tenant | team.manage | - | implemented (DB-backed) |
| PATCH | `/members/{id}` | patchMembersId | tenant | team.manage | required | implemented (DB-backed) |
| POST | `/members/{id}/revoke` | postMembersIdRevoke | tenant | team.manage | required | implemented (DB-backed) |
| GET | `/notifications` | getNotifications | tenant | membership.read | - | implemented (DB-backed) |
| POST | `/notifications/{id}/read` | postNotificationsIdRead | tenant | membership.read | required | implemented (DB-backed) |
| GET | `/product-categories` | getProductCategories | tenant | products.read | - | implemented (DB-backed) |
| POST | `/product-categories` | postProductCategories | tenant | products.write | required | implemented (DB-backed) |
| GET | `/products/{id}` | getProductsId | tenant | products.read | - | implemented (DB-backed) |
| PATCH | `/products/{id}` | patchProductsId | tenant | products.write | required | implemented (DB-backed) |
| POST | `/products/{id}/archive` | postProductsIdArchive | tenant | products.write | required | implemented (DB-backed) |
| GET | `/products/{id}/units` | getProductsIdUnits | tenant | products.read | - | implemented (DB-backed) |
| GET | `/public/demo` | getPublicDemo | public | public | - | static fixture by design |
| GET | `/public/industries` | getPublicIndustries | public | public | - | implemented (DB-backed) |
| GET | `/public/industries/{slug}` | getPublicIndustriesSlug | public | public | - | implemented (DB-backed) |
| POST | `/public/leads` | postPublicLeads | public | public | required | implemented (DB-backed) |
| GET | `/public/plans` | getPublicPlans | public | public | - | implemented (DB-backed) |
| GET | `/public/site` | getPublicSite | public | public | - | implemented (DB-backed) |
| GET | `/purchase-invoices/{id}` | getPurchaseInvoicesId | tenant | purchase.read | - | implemented (DB-backed) |
| POST | `/purchase-invoices/{id}/void` | postPurchaseInvoicesIdVoid | tenant | purchase.correct | required | implemented (DB-backed) |
| POST | `/purchase-returns` | postPurchaseReturns | tenant | purchase.correct | required | implemented (DB-backed) |
| GET | `/purchase-returns/{id}` | getPurchaseReturnsId | tenant | purchase.correct | - | implemented (DB-backed) |
| GET | `/reports/dead-stock` | getReportsDeadStock | tenant | products.read | - | implemented (DB-backed) |
| GET | `/reports/low-stock` | getReportsLowStock | tenant | products.read | - | implemented (DB-backed) |
| GET | `/sales-invoices/{id}` | getSalesInvoicesId | tenant | sales.read | - | implemented (DB-backed) |
| POST | `/sales-invoices/{id}/void` | postSalesInvoicesIdVoid | tenant | sales.correct | required | implemented (DB-backed) |
| POST | `/sales-returns` | postSalesReturns | tenant | sales.correct | required | implemented (DB-backed) |
| GET | `/sales-returns/{id}` | getSalesReturnsId | tenant | sales.correct | - | implemented (DB-backed) |
| GET | `/tenant` | getTenant | tenant | membership.read | - | implemented (DB-backed) |
| PATCH | `/tenant` | patchTenant | tenant | team.manage | required | implemented (DB-backed) |
| GET | `/tickets` | getTickets | tenant | help.use | - | implemented (DB-backed) |
| POST | `/tickets` | postTickets | tenant | help.use | required | implemented (DB-backed) |
| GET | `/tickets/{id}/messages` | getTicketsIdMessages | tenant | help.use | - | implemented (DB-backed) |
| POST | `/tickets/{id}/messages` | postTicketsIdMessages | tenant | help.use | required | implemented (DB-backed) |
| GET | `/workspace` | getWorkspace | tenant | membership.read | - | implemented (DB-backed) |

## P2 (50)

| Method | Path | operationId | Scope | Permission | Idempotency | Status |
|---|---|---|---|---|---|---|
| GET | `/admin/analytics` | getAdminAnalytics | operator | analytics.read | - | real totals; byIndustry still empty |
| GET | `/admin/features` | getAdminFeatures | operator | feature.manage | - | implemented (DB-backed) |
| POST | `/admin/features` | postAdminFeatures | operator | feature.manage | required | implemented (DB-backed) |
| PUT | `/admin/features/{id}` | putAdminFeaturesId | operator | feature.manage | required | implemented (DB-backed) |
| POST | `/admin/features/{id}/publish` | postAdminFeaturesIdPublish | operator | feature.manage | required | flag stored and exposed; no rollout percentage enforcement |
| POST | `/admin/features/{id}/rollback` | postAdminFeaturesIdRollback | operator | feature.manage | required | implemented (DB-backed) |
| GET | `/admin/feedback` | getAdminFeedback | operator | feedback.manage | - | implemented (DB-backed) |
| PATCH | `/admin/feedback/{id}` | patchAdminFeedbackId | operator | feedback.manage | required | implemented (DB-backed) |
| POST | `/admin/feedback/{id}/merge` | postAdminFeedbackIdMerge | operator | feedback.manage | required | implemented (DB-backed) |
| POST | `/admin/feedback/{id}/publish` | postAdminFeedbackIdPublish | operator | feedback.manage | required | implemented (DB-backed) |
| POST | `/admin/payments/{id}/refunds` | postAdminPaymentsIdRefunds | operator | finance.record | required | implemented (DB-backed) |
| GET | `/cash-accounts` | getCashAccounts | tenant | cash.read | - | implemented (DB-backed) |
| POST | `/cash-accounts` | postCashAccounts | tenant | cash.write | required | implemented (DB-backed) |
| POST | `/cash-transfers` | postCashTransfers | tenant | cash.write | required | implemented (DB-backed) |
| GET | `/customer-prices` | getCustomerPrices | tenant | pricing.write | - | implemented (DB-backed) |
| PUT | `/customer-prices` | putCustomerPrices | tenant | pricing.write | required | implemented (DB-backed) |
| GET | `/expenses` | getExpenses | tenant | cash.read | - | implemented (DB-backed) |
| POST | `/expenses` | postExpenses | tenant | cash.write | required | implemented (DB-backed) |
| POST | `/expenses/{id}/reverse` | postExpensesIdReverse | tenant | cash.write | required | implemented (DB-backed) |
| POST | `/exports` | postExports | tenant | data.manage | required | runs synchronously in-request; profit export is a pointer note |
| POST | `/imports/preview` | postImportsPreview | tenant | data.manage | - | implemented (DB-backed) |
| POST | `/imports/{id}/commit` | postImportsIdCommit | tenant | data.manage | required | runs synchronously in-request; CSV/JSON only, no worker |
| GET | `/jobs/{id}` | getJobsId | tenant | data.manage | - | implemented (DB-backed) |
| GET | `/parties` | getParties | tenant | parties.read | - | implemented (DB-backed) |
| POST | `/parties` | postParties | tenant | parties.write | required | implemented (DB-backed) |
| GET | `/parties/{id}` | getPartiesId | tenant | parties.read | - | implemented (DB-backed) |
| PATCH | `/parties/{id}` | patchPartiesId | tenant | parties.write | required | implemented (DB-backed) |
| GET | `/parties/{id}/statement` | getPartiesIdStatement | tenant | parties.read | - | implemented (DB-backed) |
| GET | `/payments` | getPayments | tenant | cash.read | - | implemented (DB-backed) |
| POST | `/payments` | postPayments | tenant | cash.write | required | implemented (DB-backed) |
| GET | `/payments/{id}` | getPaymentsId | tenant | cash.read | - | implemented (DB-backed) |
| POST | `/payments/{id}/reverse` | postPaymentsIdReverse | tenant | cash.write | required | implemented (DB-backed) |
| POST | `/products/{id}/units` | postProductsIdUnits | tenant | products.write | required | implemented (DB-backed) |
| GET | `/purchase-invoices` | getPurchaseInvoices | tenant | purchase.read | - | implemented (DB-backed) |
| POST | `/purchase-invoices` | postPurchaseInvoices | tenant | purchase.draft | required | implemented (DB-backed) |
| POST | `/purchase-invoices/preview` | postPurchaseInvoicesPreview | tenant | purchase.draft | - | implemented (DB-backed) |
| PUT | `/purchase-invoices/{id}` | putPurchaseInvoicesId | tenant | purchase.draft | required | implemented (DB-backed) |
| GET | `/purchase-invoices/{id}/pdf` | getPurchaseInvoicesIdPdf | tenant | purchase.read | - | stubbed boundary (printable HTML, not PDF) |
| POST | `/purchase-invoices/{id}/post` | postPurchaseInvoicesIdPost | tenant | purchase.post | required | implemented (DB-backed) |
| GET | `/replacement-quotes` | getReplacementQuotes | tenant | pricing.write | - | implemented (DB-backed) |
| POST | `/replacement-quotes` | postReplacementQuotes | tenant | pricing.write | required | implemented (DB-backed) |
| GET | `/reports/breakdown` | getReportsBreakdown | tenant | reports.profit | - | implemented (DB-backed) |
| GET | `/reports/dashboard` | getReportsDashboard | tenant | reports.profit | - | implemented (DB-backed) |
| GET | `/reports/profit` | getReportsProfit | tenant | reports.profit | - | implemented (DB-backed) |
| GET | `/sales-invoices` | getSalesInvoices | tenant | sales.read | - | implemented (DB-backed) |
| POST | `/sales-invoices` | postSalesInvoices | tenant | sales.draft | required | implemented (DB-backed) |
| POST | `/sales-invoices/preview` | postSalesInvoicesPreview | tenant | sales.draft | - | implemented (DB-backed) |
| PUT | `/sales-invoices/{id}` | putSalesInvoicesId | tenant | sales.draft | required | implemented (DB-backed) |
| POST | `/sales-invoices/{id}/confirm` | postSalesInvoicesIdConfirm | tenant | sales.confirm | required | implemented (DB-backed) |
| GET | `/sales-invoices/{id}/pdf` | getSalesInvoicesIdPdf | tenant | sales.read | - | stubbed boundary (printable HTML, not PDF) |

Plus `GET /health` and signed file transfer (bytes in Postgres): `PUT /api/v1/files/uploads/{id}/content?token=` and `GET /api/v1/files/{id}/content?token=` (outside the 182 contract operations).
