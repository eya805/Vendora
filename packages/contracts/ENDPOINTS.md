
# مرجع عمليات الواجهة والباك إند

العقد v1 • 182 عملية على 156 مسارًا. كل المسارات أدناه بعد `/api/v1`. الحرف A مع رقم يشير إلى شاشة إدارة المنصة.
`*` قبل النوع تعني قائمة. كل نتيجة ناجحة داخل `data` ومعها `meta.requestId`. الحالة 200 إلا إذا ذُكر 202. عمود المفتاح يحدد إلزام `Idempotency-Key`. مسارات الجلسة ذات صلاحية `refresh` تتطلب كوكي النطاق وترويسة `X-Vendora-Client: web`، وتتحقق من `Origin` عند وجوده ومن `X-CSRF-Token` إذا أُرسلت. علامة الاستفهام تعني معامل بحث اختياري.
التعريفات والقيم المسموحة في `openapi.yaml`. ابحث باسم العملية في `api.d.ts` للوصول للنوع المطابق. العناوين بجانب الأكواد A01 إلى A19 مسارات React، وتحت كل عنوان طلبات Express.

## P0 · التجربة المحلية


### Products

| العملية | المسار | المدخل والنتيجة | الصلاحية | مفتاح |
|---|---|---|---|---|
| قائمة الأصناف بالرصيد<br>`getProducts` | `GET /products`<br>`search?, archived?, cursor?, limit?` | `-` → `*Product` | `products.read` | — |
| إنشاء صنف بوحدة واحدة<br>`postProducts` | `POST /products` | `ProductCreate` → `Product` | `products.write` | نعم |


### Quick

| العملية | المسار | المدخل والنتيجة | الصلاحية | مفتاح |
|---|---|---|---|---|
| استلام نقدي سريع لصنف واحد<br>`postPurchases` | `POST /purchases` | `QuickPurchase` → `PurchaseResult` | `purchase.post` | نعم |
| بيع نقدي سريع لصنف واحد<br>`postSales` | `POST /sales` | `QuickSale` → `SaleResult` | `sales.confirm` | نعم |


## P1 · النسخة المشتركة والتشغيل


### Public

| العملية | المسار | المدخل والنتيجة | الصلاحية | مفتاح |
|---|---|---|---|---|
| المحتوى العام والمساعدة<br>`getPublicSite` | `GET /public/site` | `-` → `PublicInfo` | `public` | — |
| القطاعات المتاحة والانتظار<br>`getPublicIndustries` | `GET /public/industries`<br>`cursor?, limit?` | `-` → `*Industry` | `public` | — |
| صفحة قطاع بأمثلته<br>`getPublicIndustriesSlug` | `GET /public/industries/{slug}` | `-` → `Industry` | `public` | — |
| الباقات المنشورة<br>`getPublicPlans` | `GET /public/plans`<br>`cursor?, limit?` | `-` → `*Plan` | `public` | — |
| بيانات ثابتة لتجربة محلية معزولة<br>`getPublicDemo` | `GET /public/demo` | `-` → `Demo` | `public` | — |
| تسجيل استفسار أو اهتمام بموافقة الزائر<br>`postPublicLeads` | `POST /public/leads` | `LeadInput` → `Ref` | `public` | نعم |


### Identity

| العملية | المسار | المدخل والنتيجة | الصلاحية | مفتاح |
|---|---|---|---|---|
| تسجيل مالك<br>`postAuthRegister` | `POST /auth/register` | `Registration` → `AuthResult` | `public` | نعم |
| دخول المستخدم<br>`postAuthLogin` | `POST /auth/login` | `Credentials` → `AuthResult` | `public` | — |
| طلب استعادة برد موحد<br>`postAuthForgotPassword` | `POST /auth/forgot-password` | `Recovery` → `Ok` | `public` | — |
| تعيين كلمة سر وإبطال الجلسات القديمة<br>`postAuthResetPassword` | `POST /auth/reset-password` | `Reset` → `Ok` | `public` | — |
| تجديد وتدوير الجلسة<br>`postAuthRefresh` | `POST /auth/refresh` | `-` → `AuthResult` | `refresh` | — |
| إنهاء الجلسة<br>`postAuthLogout` | `POST /auth/logout` | `-` → `Ok` | `refresh` | — |
| المستخدم وعضوياته<br>`getMe` | `GET /me` | `-` → `Identity` | `session` | — |
| تعديل الاسم في الملف الشخصي<br>`patchMe` | `PATCH /me` | `ProfileUpdate` → `Identity` | `session` | — |
| إنشاء نشاط وتجربته<br>`postBusinesses` | `POST /businesses` | `CreateBusiness` → `Business` | `session` | نعم |
| التحقق من العضوية وإصدار توكن للنشاط<br>`postAuthSwitchTenant` | `POST /auth/switch-tenant` | `Choice` → `AuthResult` | `session` | — |
| قبول الدعوة بعد التحقق<br>`postInvitationsAccept` | `POST /invitations/accept` | `Accept` → `Member` | `session` | نعم |
| جلساتي<br>`getMeSessions` | `GET /me/sessions`<br>`cursor?, limit?` | `-` → `*Session` | `session` | — |
| إنهاء جلسة<br>`postMeSessionsIdRevoke` | `POST /me/sessions/{id}/revoke` | `-` → `Ok` | `session` | — |
| تغيير كلمة السر<br>`postMeChangePassword` | `POST /me/change-password` | `PasswordChange` → `Ok` | `session` | — |


### Workspace

| العملية | المسار | المدخل والنتيجة | الصلاحية | مفتاح |
|---|---|---|---|---|
| إعدادات الواجهة والخصائص والصلاحيات الفعلية<br>`getWorkspace` | `GET /workspace` | `-` → `Workspace` | `membership.read` | — |
| النشاط الحالي<br>`getTenant` | `GET /tenant` | `-` → `Business` | `membership.read` | — |
| إشعاراتي<br>`getNotifications` | `GET /notifications`<br>`unread?, cursor?, limit?` | `-` → `*Notification` | `membership.read` | — |
| تعليم كمقروء<br>`postNotificationsIdRead` | `POST /notifications/{id}/read` | `-` → `Ok` | `membership.read` | نعم |
| تعديل بيانات النشاط<br>`patchTenant` | `PATCH /tenant` | `BusinessUpdate` → `Business` | `team.manage` | نعم |
| أعضاء النشاط<br>`getMembers` | `GET /members`<br>`cursor?, limit?` | `-` → `*Member` | `team.manage` | — |
| دعوة موظف<br>`postInvitations` | `POST /invitations` | `Invite` → `Ref` | `team.manage` | نعم |
| سحب دعوة<br>`postInvitationsIdRevoke` | `POST /invitations/{id}/revoke` | `Reason` → `Ok` | `team.manage` | نعم |
| تغيير دور<br>`patchMembersId` | `PATCH /members/{id}` | `RoleChange` → `Member` | `team.manage` | نعم |
| إلغاء عضوية<br>`postMembersIdRevoke` | `POST /members/{id}/revoke` | `Change` → `Member` | `team.manage` | نعم |
| سجل النشاط<br>`getAudit` | `GET /audit`<br>`from?, to?, cursor?, limit?` | `-` → `*Audit` | `team.manage` | — |


### Products

| العملية | المسار | المدخل والنتيجة | الصلاحية | مفتاح |
|---|---|---|---|---|
| بطاقة الصنف<br>`getProductsId` | `GET /products/{id}` | `-` → `Product` | `products.read` | — |
| الوحدات<br>`getProductsIdUnits` | `GET /products/{id}/units`<br>`cursor?, limit?` | `-` → `*Unit` | `products.read` | — |
| تصنيفات بضاعة النشاط<br>`getProductCategories` | `GET /product-categories`<br>`cursor?, limit?` | `-` → `*Named` | `products.read` | — |
| الأرصدة<br>`getInventoryBalances` | `GET /inventory/balances`<br>`productId?, cursor?, limit?` | `-` → `*Balance` | `products.read` | — |
| حركات المخزون<br>`getInventoryMovements` | `GET /inventory/movements`<br>`productId?, from?, to?, cursor?, limit?` | `-` → `*Movement` | `products.read` | — |
| تعديل بيانات الصنف<br>`patchProductsId` | `PATCH /products/{id}` | `ProductUpdate` → `Product` | `products.write` | نعم |
| أرشفة بعد تصفير الرصيد<br>`postProductsIdArchive` | `POST /products/{id}/archive` | `Change` → `Product` | `products.write` | نعم |
| إضافة تصنيف<br>`postProductCategories` | `POST /product-categories` | `Label` → `Named` | `products.write` | نعم |


### Inventory

| العملية | المسار | المدخل والنتيجة | الصلاحية | مفتاح |
|---|---|---|---|---|
| افتتاحي أو جرد أو تالف مع سبب<br>`postInventoryAdjustments` | `POST /inventory/adjustments` | `Adjustment` → `AdjustmentResult` | `inventory.adjust` | نعم |


### المبيعات

| العملية | المسار | المدخل والنتيجة | الصلاحية | مفتاح |
|---|---|---|---|---|
| تفاصيل فاتورة المبيعات<br>`getSalesInvoicesId` | `GET /sales-invoices/{id}` | `-` → `Invoice` | `sales.read` | — |
| عكس فاتورة المبيعات<br>`postSalesInvoicesIdVoid` | `POST /sales-invoices/{id}/void` | `Change` → `Invoice` | `sales.correct` | نعم |
| تسجيل مرتجع المبيعات<br>`postSalesReturns` | `POST /sales-returns` | `ReturnInput` → `Returned` | `sales.correct` | نعم |
| مرجع المرتجع<br>`getSalesReturnsId` | `GET /sales-returns/{id}` | `-` → `Returned` | `sales.correct` | — |


### المشتريات

| العملية | المسار | المدخل والنتيجة | الصلاحية | مفتاح |
|---|---|---|---|---|
| تفاصيل فاتورة المشتريات<br>`getPurchaseInvoicesId` | `GET /purchase-invoices/{id}` | `-` → `Invoice` | `purchase.read` | — |
| عكس فاتورة المشتريات<br>`postPurchaseInvoicesIdVoid` | `POST /purchase-invoices/{id}/void` | `Change` → `Invoice` | `purchase.correct` | نعم |
| تسجيل مرتجع المشتريات<br>`postPurchaseReturns` | `POST /purchase-returns` | `ReturnInput` → `Returned` | `purchase.correct` | نعم |
| مرجع المرتجع<br>`getPurchaseReturnsId` | `GET /purchase-returns/{id}` | `-` → `Returned` | `purchase.correct` | — |


### Reports

| العملية | المسار | المدخل والنتيجة | الصلاحية | مفتاح |
|---|---|---|---|---|
| تحت حد الطلب<br>`getReportsLowStock` | `GET /reports/low-stock`<br>`cursor?, limit?` | `-` → `*StockReport` | `products.read` | — |
| بضاعة راكدة بعدد الأيام<br>`getReportsDeadStock` | `GET /reports/dead-stock`<br>`days, cursor?, limit?` | `-` → `*StockReport` | `products.read` | — |


### Files

| العملية | المسار | المدخل والنتيجة | الصلاحية | مفتاح |
|---|---|---|---|---|
| حجز رابط رفع مؤقت<br>`postFilesUploads` | `POST /files/uploads` | `FileInput` → `Upload` | `files.use` | نعم |
| إتمام الرفع وطلب الفحص<br>`postFilesIdComplete` | `POST /files/{id}/complete` | `-` → `FileStatus` | `files.use` | نعم |
| حالة الملف وفحصه<br>`getFilesId` | `GET /files/{id}` | `-` → `FileStatus` | `files.use` | — |
| تنزيل بعد فحص الملكية والغرض<br>`getFilesIdDownload` | `GET /files/{id}/download` | `-` → `Link` | `files.use` | — |


### Billing

| العملية | المسار | المدخل والنتيجة | الصلاحية | مفتاح |
|---|---|---|---|---|
| الباقة والفترة<br>`getBillingSubscription` | `GET /billing/subscription` | `-` → `Subscription` | `billing.manage` | — |
| تعليمات التحويل المنشورة<br>`getBillingInstructions` | `GET /billing/instructions` | `-` → `InfoPayment` | `billing.manage` | — |
| حالة الطلبات<br>`getBillingRequests` | `GET /billing/requests`<br>`cursor?, limit?` | `-` → `*RequestRow` | `billing.manage` | — |
| تفاصيل التحويل الخاص بالنشاط<br>`getBillingRequestsId` | `GET /billing/requests/{id}` | `-` → `MerchantRequest` | `billing.manage` | — |
| طلب تفعيل أو تجديد<br>`postBillingRequests` | `POST /billing/requests` | `Proof` → `RequestRow` | `billing.manage` | نعم |
| إعادة تقديم طلب تصحيح<br>`postBillingRequestsIdResubmit` | `POST /billing/requests/{id}/resubmit` | `Resubmit` → `RequestRow` | `billing.manage` | نعم |


### Help

| العملية | المسار | المدخل والنتيجة | الصلاحية | مفتاح |
|---|---|---|---|---|
| فتح تذكرة<br>`postTickets` | `POST /tickets` | `TicketInput` → `Ticket` | `help.use` | نعم |
| تذاكر العضو<br>`getTickets` | `GET /tickets`<br>`cursor?, limit?` | `-` → `*Ticket` | `help.use` | — |
| الرسائل الظاهرة للعميل<br>`getTicketsIdMessages` | `GET /tickets/{id}/messages`<br>`cursor?, limit?` | `-` → `*Message` | `help.use` | — |
| الرد على التذكرة<br>`postTicketsIdMessages` | `POST /tickets/{id}/messages` | `MessageInput` → `Message` | `help.use` | نعم |
| طلب خاصية حسب القطاع<br>`postFeedback` | `POST /feedback` | `FeedbackInput` → `Feedback` | `help.use` | نعم |
| متابعة الطلبات<br>`getFeedback` | `GET /feedback`<br>`cursor?, limit?` | `-` → `*Feedback` | `help.use` | — |


### A01 · نظرة عامة `/admin`

| العملية | المسار | المدخل والنتيجة | الصلاحية | مفتاح |
|---|---|---|---|---|
| ملخص المنصة وطابور القرارات<br>`getAdminOverview` | `GET /admin/overview`<br>`from, to` | `-` → `Overview` | `overview.read` | — |


### A02 · دخول فريق المنصة `/admin/login`

| العملية | المسار | المدخل والنتيجة | الصلاحية | مفتاح |
|---|---|---|---|---|
| دخول المشغّل بكلمة السر مباشرة<br>`postAdminAuthLogin` | `POST /admin/auth/login` | `AdminLogin` → `OperatorSession` | `public` | — |
| استعادة حساب إداري<br>`postAdminAuthRecovery` | `POST /admin/auth/recovery` | `Recovery` → `Ok` | `public` | — |
| إعادة تعيين كلمة سر المشغّل<br>`postAdminAuthReset` | `POST /admin/auth/reset` | `OperatorReset` → `Ok` | `public` | — |
| تفعيل دعوة مشغّل<br>`postAdminAuthAccept` | `POST /admin/auth/accept` | `OperatorAccept` → `OperatorSession` | `public` | — |
| تجديد جلسة مشغّل<br>`postAdminAuthRefresh` | `POST /admin/auth/refresh` | `-` → `OperatorSession` | `refresh` | — |
| إنهاء جلسة مشغّل<br>`postAdminAuthLogout` | `POST /admin/auth/logout` | `-` → `Ok` | `refresh` | — |
| إعادة إدخال كلمة السر لإثبات حديث<br>`postAdminAuthStepUp` | `POST /admin/auth/step-up` | `StepUpInput` → `StepUp` | `operator.self` | — |


### A03 · إدارة الأنشطة `/admin/businesses`

| العملية | المسار | المدخل والنتيجة | الصلاحية | مفتاح |
|---|---|---|---|---|
| البحث في الأنشطة<br>`getAdminBusinesses` | `GET /admin/businesses`<br>`search?, industrySlug?, planId?, status?, subscriptionState?, cursor?, limit?` | `-` → `*Org` | `org.read` | — |


### A04 · ملف النشاط `/admin/businesses/:id`

| العملية | المسار | المدخل والنتيجة | الصلاحية | مفتاح |
|---|---|---|---|---|
| ملف النشاط<br>`getAdminBusinessesId` | `GET /admin/businesses/{id}` | `-` → `Org` | `org.read` | — |
| العضويات المحجوبة جزئيًا<br>`getAdminBusinessesIdMembers` | `GET /admin/businesses/{id}/members`<br>`cursor?, limit?` | `-` → `*BusinessMember` | `org.read` | — |
| تعليق الوصول<br>`postAdminBusinessesIdSuspend` | `POST /admin/businesses/{id}/suspend` | `Change` → `Org` | `org.manage` | نعم |
| استعادة الوصول<br>`postAdminBusinessesIdRestore` | `POST /admin/businesses/{id}/restore` | `Change` → `Org` | `org.manage` | نعم |


### A05 · إدارة المستخدمين `/admin/users`

| العملية | المسار | المدخل والنتيجة | الصلاحية | مفتاح |
|---|---|---|---|---|
| دليل المستخدمين<br>`getAdminUsers` | `GET /admin/users`<br>`search?, active?, cursor?, limit?` | `-` → `*UserSummary` | `user.read` | — |
| العضويات حسب النشاط<br>`getAdminUsersId` | `GET /admin/users/{id}` | `-` → `UserSummary` | `user.read` | — |
| إنهاء جلسات الشخص<br>`postAdminUsersIdRevokeSessions` | `POST /admin/users/{id}/revoke-sessions` | `Reason` → `Ok` | `user.manage` | نعم |
| سحب عضوية واحدة<br>`postAdminMembershipsIdRevoke` | `POST /admin/memberships/{id}/revoke` | `Change` → `MembershipInfo` | `user.manage` | نعم |
| إنشاء حساب مورّد ونشاطه وتجربته<br>`postAdminAccounts` | `POST /admin/accounts` | `AdminAccountInput` → `AdminAccount` | `user.manage` | نعم |
| إيقاف أو تفعيل مستخدم مع إبطال جلساته<br>`postAdminUsersIdStatus` | `POST /admin/users/{id}/status` | `UserStatusInput` → `UserSummary` | `user.manage` | نعم |


### A06 · الاشتراكات `/admin/subscriptions`

| العملية | المسار | المدخل والنتيجة | الصلاحية | مفتاح |
|---|---|---|---|---|
| الاشتراكات والتجديد<br>`getAdminSubscriptions` | `GET /admin/subscriptions`<br>`tenantId?, state?, planId?, cursor?, limit?` | `-` → `*Subscription` | `subscription.read` | — |
| تمديد التجربة بسبب وتاريخ<br>`postAdminSubscriptionsIdExtendTrial` | `POST /admin/subscriptions/{id}/extend-trial` | `Extend` → `Subscription` | `subscription.manage` | نعم |
| تعديل حالة الاشتراك ونهايته بسبب<br>`postAdminSubscriptionsIdAdjust` | `POST /admin/subscriptions/{id}/adjust` | `SubscriptionAdjust` → `Subscription` | `subscription.manage` | نعم |


### A07 · طلبات الدفع `/admin/payments`

| العملية | المسار | المدخل والنتيجة | الصلاحية | مفتاح |
|---|---|---|---|---|
| طابور التحويلات<br>`getAdminPayments` | `GET /admin/payments`<br>`status?, tenantId?, channel?, reviewerId?, order?, cursor?, limit?` | `-` → `*ReviewRow` | `review.read` | — |


### A08 · مراجعة التحويل `/admin/payments/:id`

| العملية | المسار | المدخل والنتيجة | الصلاحية | مفتاح |
|---|---|---|---|---|
| تفاصيل المراجعة<br>`getAdminPaymentsId` | `GET /admin/payments/{id}` | `-` → `Review` | `review.read` | — |
| عرض آمن لإثبات محجوب<br>`getAdminPaymentsIdProof` | `GET /admin/payments/{id}/proof` | `-` → `Link` | `review.read` | — |
| تعيين مراجع<br>`postAdminPaymentsIdAssign` | `POST /admin/payments/{id}/assign` | `ReviewAssignment` → `Review` | `review.decide` | نعم |
| مطابقة قيد الاستلام وحساب الفترة<br>`postAdminPaymentsIdMatch` | `POST /admin/payments/{id}/match` | `Match` → `Review` | `review.decide` | نعم |
| تفعيل بعد المطابقة<br>`postAdminPaymentsIdApprove` | `POST /admin/payments/{id}/approve` | `Approve` → `Approved` | `review.decide` | نعم |
| طلب تصحيح<br>`postAdminPaymentsIdRequestCorrection` | `POST /admin/payments/{id}/request-correction` | `Decision` → `Review` | `review.decide` | نعم |
| رفض مبرر<br>`postAdminPaymentsIdReject` | `POST /admin/payments/{id}/reject` | `Decision` → `Review` | `review.decide` | نعم |


### A09 · الباقات والأسعار `/admin/plans`

| العملية | المسار | المدخل والنتيجة | الصلاحية | مفتاح |
|---|---|---|---|---|
| الباقات ومسوداتها<br>`getAdminPlans` | `GET /admin/plans`<br>`cursor?, limit?` | `-` → `*PlanAdmin` | `plan.manage` | — |
| مسودة باقة<br>`postAdminPlans` | `POST /admin/plans` | `PlanDraft` → `PlanAdmin` | `plan.manage` | نعم |
| تعديل مسودة<br>`putAdminPlansId` | `PUT /admin/plans/{id}` | `PlanEdit` → `PlanAdmin` | `plan.manage` | نعم |
| نسخة جديدة لسعر منشور<br>`postAdminPlansIdNewVersion` | `POST /admin/plans/{id}/new-version` | `PlanEdit` → `PlanAdmin` | `plan.manage` | نعم |
| نشر سياسة السعر<br>`postAdminPlansIdPublish` | `POST /admin/plans/{id}/publish` | `Publish` → `PlanAdmin` | `plan.manage` | نعم |
| إيقاف البيع الجديد<br>`postAdminPlansIdArchive` | `POST /admin/plans/{id}/archive` | `Change` → `PlanAdmin` | `plan.manage` | نعم |


### A10 · طلبات التواصل والانتظار `/admin/leads`

| العملية | المسار | المدخل والنتيجة | الصلاحية | مفتاح |
|---|---|---|---|---|
| الاهتمام والمتابعات<br>`getAdminLeads` | `GET /admin/leads`<br>`status?, source?, industrySlug?, assignedTo?, cursor?, limit?` | `-` → `*Lead` | `lead.manage` | — |
| تعيين أو متابعة أو انسحاب<br>`patchAdminLeadsId` | `PATCH /admin/leads/{id}` | `LeadUpdate` → `Lead` | `lead.manage` | نعم |
| جهة اتصال بعد فحص الموافقة<br>`getAdminLeadsIdContact` | `GET /admin/leads/{id}/contact` | `-` → `Contact` | `lead.contact` | — |


### A11 · قطاعات النشاط `/admin/industries`

| العملية | المسار | المدخل والنتيجة | الصلاحية | مفتاح |
|---|---|---|---|---|
| اهتمام كل قطاع<br>`getAdminIndustries` | `GET /admin/industries`<br>`cursor?, limit?` | `-` → `*Sector` | `industry.manage` | — |
| قطاع تجريبي<br>`postAdminIndustries` | `POST /admin/industries` | `IndustryInput` → `Sector` | `industry.manage` | نعم |
| تحديث قوالب القطاع وإتاحته<br>`putAdminIndustriesId` | `PUT /admin/industries/{id}` | `SectorEdit` → `Sector` | `industry.manage` | نعم |
| نشر نسخة القطاع بعد معاينتها<br>`postAdminIndustriesIdPublish` | `POST /admin/industries/{id}/publish` | `Change` → `Sector` | `industry.manage` | نعم |


### A13 · الدعم الفني `/admin/support`

| العملية | المسار | المدخل والنتيجة | الصلاحية | مفتاح |
|---|---|---|---|---|
| صندوق الدعم<br>`getAdminTickets` | `GET /admin/tickets`<br>`tenantId?, status?, priority?, assigneeId?, cursor?, limit?` | `-` → `*Case` | `support.use` | — |
| التذكرة<br>`getAdminTicketsId` | `GET /admin/tickets/{id}` | `-` → `Case` | `support.use` | — |
| تعيين وتعديل أولوية أو إعادة فتح<br>`patchAdminTicketsId` | `PATCH /admin/tickets/{id}` | `CaseUpdate` → `Case` | `support.use` | نعم |
| رسائل وملاحظات الفريق<br>`getAdminTicketsIdMessages` | `GET /admin/tickets/{id}/messages`<br>`cursor?, limit?` | `-` → `*StaffMessage` | `support.use` | — |
| رد للعميل أو ملاحظة داخلية<br>`postAdminTicketsIdMessages` | `POST /admin/tickets/{id}/messages` | `StaffPost` → `StaffMessage` | `support.use` | نعم |


### A16 · صلاحيات فريق المنصة `/admin/team`

| العملية | المسار | المدخل والنتيجة | الصلاحية | مفتاح |
|---|---|---|---|---|
| فريق الإدارة<br>`getAdminTeam` | `GET /admin/team`<br>`cursor?, limit?` | `-` → `*Operator` | `operator.manage` | — |
| صلاحيات الأدوار<br>`getAdminTeamPermissions` | `GET /admin/team/permissions`<br>`cursor?, limit?` | `-` → `*PermissionGroup` | `operator.manage` | — |
| دعوة مشغّل<br>`postAdminTeamInvitations` | `POST /admin/team/invitations` | `OperatorInvite` → `Operator` | `operator.manage` | نعم |
| تغيير الدور<br>`patchAdminTeamId` | `PATCH /admin/team/{id}` | `OperatorUpdate` → `Operator` | `operator.manage` | نعم |
| سحب وصول أو إلغاء دعوة<br>`postAdminTeamIdRevoke` | `POST /admin/team/{id}/revoke` | `Change` → `Operator` | `operator.manage` | نعم |


### A17 · سجل العمليات `/admin/audit`

| العملية | المسار | المدخل والنتيجة | الصلاحية | مفتاح |
|---|---|---|---|---|
| السجل للقراءة فقط<br>`getAdminAudit` | `GET /admin/audit`<br>`tenantId?, operatorId?, from?, to?, action?, reference?, cursor?, limit?` | `-` → `*Audit` | `audit.read` | — |
| فرق التغيير المحجوب<br>`getAdminAuditId` | `GET /admin/audit/{id}` | `-` → `AuditDetail` | `audit.read` | — |


### A18 · إعدادات المنصة `/admin/settings`

| العملية | المسار | المدخل والنتيجة | الصلاحية | مفتاح |
|---|---|---|---|---|
| الإعدادات ومسودة النشر<br>`getAdminSettings` | `GET /admin/settings` | `-` → `Config` | `settings.manage` | — |
| حفظ مسودة<br>`putAdminSettingsDraft` | `PUT /admin/settings/draft` | `ConfigEdit` → `Config` | `settings.manage` | نعم |
| نشر بعد تحقق حديث<br>`postAdminSettingsPublish` | `POST /admin/settings/publish` | `ConfigPublish` → `Config` | `settings.manage` | نعم |


### A19 · حالة الخدمات `/admin/health`

| العملية | المسار | المدخل والنتيجة | الصلاحية | مفتاح |
|---|---|---|---|---|
| حالة التشغيل والنسخ والاسترجاع<br>`getAdminHealth` | `GET /admin/health` | `-` → `Health` | `health.read` | — |
| مهام منزوعة البيانات<br>`getAdminJobs` | `GET /admin/jobs`<br>`state?, cursor?, limit?` | `-` → `*JobInfo` | `health.read` | — |
| أهلية إعادة المحاولة<br>`getAdminJobsId` | `GET /admin/jobs/{id}` | `-` → `JobInfo` | `health.read` | — |
| إعادة محاولة مهمة آمنة<br>`postAdminJobsIdRetry` | `POST /admin/jobs/{id}/retry` | `Change` → `JobInfo` | `health.retry` | نعم |


## P2 · التوسّع عند الطلب


### Units

| العملية | المسار | المدخل والنتيجة | الصلاحية | مفتاح |
|---|---|---|---|---|
| إضافة تحويل وحدة وباركود جديد<br>`postProductsIdUnits` | `POST /products/{id}/units` | `NewUnit` → `Unit` | `products.write` | نعم |
| تحديد سعر عميل لصنف<br>`putCustomerPrices` | `PUT /customer-prices` | `Price` → `Price` | `pricing.write` | نعم |
| الأسعار الخاصة<br>`getCustomerPrices` | `GET /customer-prices`<br>`partyId, cursor?, limit?` | `-` → `*Price` | `pricing.write` | — |
| سعر إحلال بتاريخ<br>`postReplacementQuotes` | `POST /replacement-quotes` | `Quote` → `Quote` | `pricing.write` | نعم |
| عروض إعادة الشراء<br>`getReplacementQuotes` | `GET /replacement-quotes`<br>`productId, cursor?, limit?` | `-` → `*Quote` | `pricing.write` | — |


### المبيعات

| العملية | المسار | المدخل والنتيجة | الصلاحية | مفتاح |
|---|---|---|---|---|
| قائمة فواتير المبيعات<br>`getSalesInvoices` | `GET /sales-invoices`<br>`search?, partyId?, status?, paymentStatus?, from?, to?, cursor?, limit?` | `-` → `*InvoiceRow` | `sales.read` | — |
| رابط مؤقت لنسخة خارجية بلا تكلفة أو ربح<br>`getSalesInvoicesIdPdf` | `GET /sales-invoices/{id}/pdf` | `-` → `Link` | `sales.read` | — |
| معاينة المبيعات قبل التأكيد<br>`postSalesInvoicesPreview` | `POST /sales-invoices/preview` | `SellDraft` → `Preview` | `sales.draft` | — |
| إنشاء مسودة المبيعات<br>`postSalesInvoices` | `POST /sales-invoices` | `SellDraft` → `Invoice` | `sales.draft` | نعم |
| استبدال مسودة المبيعات قبل الترحيل<br>`putSalesInvoicesId` | `PUT /sales-invoices/{id}` | `EditSell` → `Invoice` | `sales.draft` | نعم |
| اعتماد فاتورة المبيعات<br>`postSalesInvoicesIdConfirm` | `POST /sales-invoices/{id}/confirm` | `Confirm` → `Invoice` | `sales.confirm` | نعم |


### المشتريات

| العملية | المسار | المدخل والنتيجة | الصلاحية | مفتاح |
|---|---|---|---|---|
| قائمة فواتير المشتريات<br>`getPurchaseInvoices` | `GET /purchase-invoices`<br>`search?, partyId?, status?, paymentStatus?, from?, to?, cursor?, limit?` | `-` → `*InvoiceRow` | `purchase.read` | — |
| رابط مؤقت لنسخة خارجية بلا تكلفة أو ربح<br>`getPurchaseInvoicesIdPdf` | `GET /purchase-invoices/{id}/pdf` | `-` → `Link` | `purchase.read` | — |
| معاينة المشتريات قبل التأكيد<br>`postPurchaseInvoicesPreview` | `POST /purchase-invoices/preview` | `BuyDraft` → `Preview` | `purchase.draft` | — |
| إنشاء مسودة المشتريات<br>`postPurchaseInvoices` | `POST /purchase-invoices` | `BuyDraft` → `Invoice` | `purchase.draft` | نعم |
| استبدال مسودة المشتريات قبل الترحيل<br>`putPurchaseInvoicesId` | `PUT /purchase-invoices/{id}` | `EditBuy` → `Invoice` | `purchase.draft` | نعم |
| اعتماد فاتورة المشتريات<br>`postPurchaseInvoicesIdPost` | `POST /purchase-invoices/{id}/post` | `Confirm` → `Invoice` | `purchase.post` | نعم |


### Parties

| العملية | المسار | المدخل والنتيجة | الصلاحية | مفتاح |
|---|---|---|---|---|
| دليل الأطراف<br>`getParties` | `GET /parties`<br>`kind?, search?, cursor?, limit?` | `-` → `*Party` | `parties.read` | — |
| بطاقة الطرف<br>`getPartiesId` | `GET /parties/{id}` | `-` → `Party` | `parties.read` | — |
| كشف حساب مستقل لكل صفة<br>`getPartiesIdStatement` | `GET /parties/{id}/statement`<br>`side, from, to, cursor?, limit?` | `-` → `Statement` | `parties.read` | — |
| إنشاء عميل أو مورد أو الاثنين<br>`postParties` | `POST /parties` | `PartyInput` → `Party` | `parties.write` | نعم |
| تحديث الطرف<br>`patchPartiesId` | `PATCH /parties/{id}` | `PartyUpdate` → `Party` | `parties.write` | نعم |


### Cash

| العملية | المسار | المدخل والنتيجة | الصلاحية | مفتاح |
|---|---|---|---|---|
| الخزن والبنك والمحفظة<br>`getCashAccounts` | `GET /cash-accounts`<br>`cursor?, limit?` | `-` → `*Account` | `cash.read` | — |
| دفعات وتحصيلات<br>`getPayments` | `GET /payments`<br>`accountId?, partyId?, from?, to?, cursor?, limit?` | `-` → `*Payment` | `cash.read` | — |
| تفاصيل التوزيع<br>`getPaymentsId` | `GET /payments/{id}` | `-` → `Payment` | `cash.read` | — |
| سجل المصروفات<br>`getExpenses` | `GET /expenses`<br>`accountId?, from?, to?, cursor?, limit?` | `-` → `*Expense` | `cash.read` | — |
| إضافة خزنة<br>`postCashAccounts` | `POST /cash-accounts` | `AccountInput` → `Account` | `cash.write` | نعم |
| نقل بين خزنتين<br>`postCashTransfers` | `POST /cash-transfers` | `Transfer` → `Ref` | `cash.write` | نعم |
| قبض أو سداد أو رد مبلغ<br>`postPayments` | `POST /payments` | `PaymentInput` → `Payment` | `cash.write` | نعم |
| عكس دفعة وفك توزيعاتها<br>`postPaymentsIdReverse` | `POST /payments/{id}/reverse` | `Change` → `Payment` | `cash.write` | نعم |
| إثبات مصروف<br>`postExpenses` | `POST /expenses` | `ExpenseInput` → `Expense` | `cash.write` | نعم |
| عكس مصروف<br>`postExpensesIdReverse` | `POST /expenses/{id}/reverse` | `Change` → `Expense` | `cash.write` | نعم |


### Reports

| العملية | المسار | المدخل والنتيجة | الصلاحية | مفتاح |
|---|---|---|---|---|
| ملخص المالك<br>`getReportsDashboard` | `GET /reports/dashboard`<br>`from, to` | `-` → `Dashboard` | `reports.profit` | — |
| نتيجة التشغيل<br>`getReportsProfit` | `GET /reports/profit`<br>`from, to` | `-` → `Profit` | `reports.profit` | — |
| ربحية صنف أو عميل<br>`getReportsBreakdown` | `GET /reports/breakdown`<br>`groupBy, from, to, cursor?, limit?` | `-` → `*Breakdown` | `reports.profit` | — |


### Excel

| العملية | المسار | المدخل والنتيجة | الصلاحية | مفتاح |
|---|---|---|---|---|
| معاينة Excel قبل الإدخال<br>`postImportsPreview` | `POST /imports/preview` | `ImportInput` → `ImportPreview` | `data.manage` | — |
| استيراد الصفوف الصحيحة بعد مراجعة<br>`postImportsIdCommit` | `POST /imports/{id}/commit` | `Version` → `Job` 202 | `data.manage` | نعم |
| إنشاء ملف تصدير<br>`postExports` | `POST /exports` | `ExportInput` → `Job` 202 | `data.manage` | نعم |
| متابعة مهمة النشاط<br>`getJobsId` | `GET /jobs/{id}` | `-` → `Job` | `data.manage` | — |


### A12 · آراء العملاء `/admin/feedback`

| العملية | المسار | المدخل والنتيجة | الصلاحية | مفتاح |
|---|---|---|---|---|
| الطلب حسب عدد الأنشطة<br>`getAdminFeedback` | `GET /admin/feedback`<br>`industrySlug?, status?, cursor?, limit?` | `-` → `*FeedbackGroup` | `feedback.manage` | — |
| دمج طلبين مع إزالة التكرار<br>`postAdminFeedbackIdMerge` | `POST /admin/feedback/{id}/merge` | `Merge` → `FeedbackGroup` | `feedback.manage` | نعم |
| حالة داخلية ومسودة رد<br>`patchAdminFeedbackId` | `PATCH /admin/feedback/{id}` | `FeedbackUpdate` → `FeedbackGroup` | `feedback.manage` | نعم |
| نشر حالة مراجعة للمشتركين<br>`postAdminFeedbackIdPublish` | `POST /admin/feedback/{id}/publish` | `Version` → `FeedbackGroup` | `feedback.manage` | نعم |


### A14 · إيرادات المنصة `/admin/analytics`

| العملية | المسار | المدخل والنتيجة | الصلاحية | مفتاح |
|---|---|---|---|---|
| تحصيلات واشتراكات وتحويل وتجديد<br>`getAdminAnalytics` | `GET /admin/analytics`<br>`from, to, industrySlug?` | `-` → `Analytics` | `analytics.read` | — |
| تسجيل رد مالي تم خارجيًا<br>`postAdminPaymentsIdRefunds` | `POST /admin/payments/{id}/refunds` | `PaidRefund` → `FinanceRefund` | `finance.record` | نعم |


### A15 · إتاحة المميزات `/admin/features`

| العملية | المسار | المدخل والنتيجة | الصلاحية | مفتاح |
|---|---|---|---|---|
| نطاقات الإتاحة<br>`getAdminFeatures` | `GET /admin/features`<br>`cursor?, limit?` | `-` → `*Flag` | `feature.manage` | — |
| تجهيز نطاق دون تفعيل<br>`postAdminFeatures` | `POST /admin/features` | `FlagDraft` → `Flag` | `feature.manage` | نعم |
| تعديل مسودة مع الجمهور المتوقع<br>`putAdminFeaturesId` | `PUT /admin/features/{id}` | `Rollout` → `Flag` | `feature.manage` | نعم |
| تفعيل تدريجي<br>`postAdminFeaturesIdPublish` | `POST /admin/features/{id}/publish` | `Change` → `Flag` | `feature.manage` | نعم |
| استرجاع إصدار الإتاحة<br>`postAdminFeaturesIdRollback` | `POST /admin/features/{id}/rollback` | `Change` → `Flag` | `feature.manage` | نعم |
