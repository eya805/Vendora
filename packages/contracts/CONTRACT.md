# عقد React وExpress | Supplier API v1.0.0

النسخة 2.0 من تصميم المنصة تستخدم الإصدار الأول للـAPI. مصدر الحقيقة للأنواع والمسارات هو [openapi.yaml](openapi.yaml). قواعد الترحيل في [ARCHITECTURE.md](ARCHITECTURE.md). ابحث عن أي عملية بالاسم في [ENDPOINTS.md](ENDPOINTS.md). ملف [examples.json](examples.json) يحتوي على حالات مستقلة قابلة للاستخدام في mocks. الأسعار والأسماء وتواريخ الاشتراك أمثلة للاختبار.

للتجربة الأولى استورد [openapi-p0.yaml](openapi-p0.yaml). ده جزء مولّد من العقد الكامل بنفس أسماء العمليات والحقول. التعديلات تبدأ دائمًا في العقد الكامل.

## 1. تعريف الطلب والرد

- نفس الأصل للواجهة والسيرفر في النشر المقترح، أو أصل مختلف مدرج صراحة في `CORS_ORIGINS` عند السيرفر (لا wildcard مع الكوكيز). كل طلبات الويب ترسل `credentials` وترويسة `X-Vendora-Client: web`. استخدم `/api/v1` قبل المسار، و`Accept: application/json` و`Content-Type: application/json` عند وجود جسم JSON. اترك طلب GET بدون جسم. الحقول الزائدة مرفوضة. أسماء المفاتيح إنجليزية camelCase، والرسائل عربية قابلة للترجمة.
- الناجح `200` بما فيه الإنشاء، و`202` لقبول مهمة في الخلفية. اقرأ `data` و`meta.requestId`. الفشل يعيد `error` فقط. اعرض الرسالة، واستعمل `code` لتحديد التصرف. اربط `details[].field` بالحقل مثل `lines.0.quantity`. لا تعتمد على نص الرسالة في الكود.
- المعرّفات UUID. العملة EGP. المبلغ نص بخانتين حتى عند الصفر `"0.00"`. متوسط التكلفة نص بست خانات. كمية الحركة السريعة عدد صحيح موجب، والسطور المتقدمة نص عشري موجب حتى ثلاث خانات. الرصيد نص وقد يكون صفرًا. لا تستخدم أرقام JavaScript العشرية لحساب القيمة النهائية. التقريب النقدي لأقرب قرش، وأنصاف القروش لأبعد من الصفر.
- الأوقات ISO 8601 مع Z أو إزاحة. تقارير النشاط بتاريخ محلي `YYYY-MM-DD` حسب `tenant.timeZone`، والافتراضي `Africa/Cairo`. اليومان `from` و`to` داخل الفترة. ترجم النهاية لأول لحظة من اليوم التالي حصريًا. عند مقارنة فترتين في A14 أرسل طلبين بنفس الفلاتر.
- القوائم تقبل `limit` من 1 إلى 100 وافتراضيًا 25. مرر `meta.nextCursor` كما هو مع نفس الفلاتر. غيابه أو `null` يعني النهاية. لا تعيد استخدامه بعد تغيير النشاط أو الفلاتر. الترتيب ثابت مع كسر التعادل بالمعرّف. في الكشف تتصفح `data.entries` ورصيد البداية والنهاية يخص كامل الفترة.
- لو الحقل اختياري وما ظهرش ما تفترضش إنه صفر. ما تبعتش `null` إلا لو المخطط بيسمح به. PATCH يترك الحقول الغائبة كما هي. PUT الخاص بالمسودة يستبدل المسودة كاملة. قيمة `version` تخص السجل المستهدف، ويردّ السيرفر بالنسخة الجديدة أو يعاد جلب السجل بعد نجاح يرجع `Ok`.

## 2. أول رحلة هيشتغل عليها الفريق

كل طلب كتابة في الجدول يحتاج `Authorization: Bearer <accessToken>` و`Idempotency-Key` جديدًا من نوع UUID. القراءة تحتاج التوكن فقط. استخدم نفس الصنف بالمعرّف الراجع من أول طلب. المثال تحت يخص مالك النشاط.

| العملية | ما يرسله React | ما يرجع من Express داخل data |
|---|---|---|
| `POST /products` | `{"name":"أكواب ورق ٨ أونصة","unit":"باكت"}` | `id` و`name` و`unit` و`available:"0"` و`archived:false` و`version:1` |
| `GET /products?limit=25` | بدون جسم | مصفوفة الأصناف. بعد كل حركة حدّث القائمة والبطاقة |
| `POST /purchases` | `{"productId":"11000000-0000-4100-8100-000000000001","quantity":200,"goodsTotal":"4800.00","inboundFreight":"200.00"}` | معرّفا المستند والحركة، `available:"200"` و`stockValue:"5000.00"` و`averageCost:"25.000000"` |
| `POST /sales` | `{"productId":"11000000-0000-4100-8100-000000000001","quantity":30,"unitPrice":"29.00","deliveryCost":"90.00"}` | الرد الكامل أدناه |

```json
{
  "data": {
    "invoiceId": "11000000-0000-4100-8100-000000000004",
    "movementId": "11000000-0000-4100-8100-000000000005",
    "available": "170",
    "salesTotal": "870.00",
    "costOfGoods": "750.00",
    "grossProfit": "120.00",
    "afterDelivery": "30.00"
  },
  "meta": { "requestId": "demo-4" }
}
```

التوصيل هنا على البائع. اعرض «المتبقي بعد التوصيل ٣٠ جنيه» قبل مصاريف تشغيل النشاط. في اختبار بيع 171 باكت مع رصيد 170 يرجع HTTP 409 من غير إنشاء مستند أو حركة.

```json
{
  "error": {
    "code": "INSUFFICIENT_STOCK",
    "message": "المتاح ١٧٠ باكت فقط.",
    "requestId": "demo-error",
    "details": [{ "field": "quantity", "message": "قلّل الكمية المطلوبة." }]
  }
}
```

## 3. الجلسات والعضويات وحدود البيانات

1. `POST /auth/register` أو `POST /auth/login` يرجع `AuthResult`. احتفظ بتوكن الوصول في الذاكرة. `GET /me` يعرض العضويات. لو الحساب جديد أنشئ النشاط عبر `POST /businesses` بجسم `{name,industrySlug}` أو اقبل دعوة عبر `POST /invitations/accept`.
2. `POST /auth/switch-tenant` بجسم `{tenantId}` يتحقق من العضوية ثم يعيد توكن جديدًا. ألغِ الطلبات القديمة وافصل الكاش بمفتاح النشاط والعضو. `GET /workspace` يرجع `tenant, member, permissions, capabilities, profile, subscription`. لو رجع رد قديم بعد التبديل تجاهله. ما تعيدش إرسال كتابة معلقة بتوكن نشاط آخر.
3. في `x-scope: tenant` يستنتج السيرفر النشاط من الجلسة ويتحقق من العضوية الحالية وملكية كل مرجع داخل السطور. ممنوع اختيار نشاط من جسم البيع أو هيدر مخصص. `user` لحساب المستخدم، `operator` لفريق المنصة بتوكن منفصل، و`public` للموقع وبداية الدخول والاسترداد.
4. للمشغّل `POST /admin/auth/login` بجسم `{email,password}` يرجّع `OperatorSession` مباشرة. لا توجد قناة تسليم OTP في هذا النشر (لا بريد ولا SMS)، فلا أكواد تجريبية أو ثابتة أو مطبوعة، وMFA الحقيقية فجوة مفتوحة. عملية النشر الحساسة تطلب إثباتًا حديثًا عبر `POST /admin/auth/step-up` بجسم `{password}` فيرجّع توكن تحقق قصير العمر مربوطًا بالجلسة. لا تسمح بتبادل توكنات المجالين، وكل توكن وصول مربوط بجلسة تُفحص في القاعدة في كل طلب، فالإلغاء والخروج والإيقاف يسري فورًا.
5. يصدر السيرفر عند الدخول والتجديد كوكي `supplier_refresh` أو `operator_refresh` حسب المجال، HttpOnly وعلى مسار المصادقة المناسب، مع كوكي CSRF مقروءة على الجذر. `COOKIE_SAME_SITE` (`Lax` افتراضيًا، أو `Strict`، أو `None` للنشر عبر مواقع مختلفة) و`COOKIE_SECURE` يضبطان السياسة، و`None` تفرض `Secure`، وغياب `COOKIE_SECURE` يعني Secure في الإنتاج فقط حتى يعمل localhost. طلبات refresh وlogout تتطلب `X-Vendora-Client: web`، وتتحقق من `Origin` عند وجوده (نفس المضيف أو قائمة CORS)، ومن `X-CSRF-Token` إذا أُرسلت. التجديد يدوّر الجلسة ذرّيًا، وإعادة استخدام كوكي قديمة تفشل.
6. `GET /me` يرجّع `{id,name,identifier,mustChangePassword,memberships}`، و`PATCH /me` بجسم `{name}` يرجّع الشكل نفسه. الحساب الذي ينشئه مشغّل عبر `POST /admin/accounts` يبدأ بـ`mustChangePassword: true`: يُسمح له بالدخول والتجديد والخروج و`/me` وتغيير كلمة السر والجلسات وتبديل النشاط، وكل عملية نشاط ترجع `403 PASSWORD_CHANGE_REQUIRED` حتى يغيّرها.
7. إدارة المنصة: `POST /admin/accounts` (صلاحية `user.manage` ومفتاح عدم تكرار) ينشئ المستخدم والنشاط وعضوية المالك والمخزن والخزنة والتجربة وسجل التدقيق في معاملة واحدة. `POST /admin/users/{id}/status` بجسم `{active,reason}` يوقف أو يفعّل، والإيقاف يلغي الجلسات. `POST /admin/subscriptions/{id}/adjust` بجسم `{version,state,end,reason}` حيث `end` تاريخ `YYYY-MM-DD`، و`GET /admin/overview` طابوره `ReviewRow[]` حقيقية لأحدث طلبات الدفع المعلّقة بحد أقصى 10. كلمات سر المستخدمين 10 أحرف على الأقل، والمشغّلين 14، والمعرّفات والبريد تُطبَّع بtrim وlowercase.
8. عند انتهاء التوكن نفّذ تجديدًا واحدًا للطلبات المتزامنة. أعد المحاولة مرة واحدة بنفس مفتاح العملية بعد التحقق من ثبات المستخدم والنشاط. لا تحاول التجديد التلقائي عند فشل الدخول أو التجديد نفسه.

### توزيع الصلاحيات المقترح

المرجع التنفيذي هو `x-permission` لكل عملية. يعيد الباك الصلاحيات الفعلية للواجهة. إخفاء زر لا يكفي. أي صلاحية غير ممنوحة صراحة ممنوعة. صلاحيات الحقول تتطبّق قبل التخزين المؤقت والتصدير.

| الدور | الحد المقترح في أول نسخة |
|---|---|
| مالك النشاط owner | كامل عمليات نشاطه فقط، منها الفريق والتجديد والاستيراد والتصدير |
| مدير manager | تشغيل الأصناف والمخزون والفواتير والحسابات والتقارير. إدارة الاشتراك والفريق للمالك |
| بائع sales | عرض الأصناف، `sales.read` و`sales.draft` و`sales.confirm`. يمكنه إدخال معرّف عميل مسموح به. لا تعطِه كشف أرصدة الأطراف تلقائيًا |
| مخزن stock | عرض الأصناف والحركات والكميات. فعّل الجرد بتفويض مستقل. الترحيل السريع للشراء يكشف التكلفة، فيقتصر على دور مخوّل بها |
| محاسب accountant | قراءة المستندات والأطراف، `cash.read` و`cash.write` و`reports.profit` و`catalog.cost` |
| مشاهد viewer | بيانات الأصناف والكميات فقط |
| مالك المنصة owner | جميع عمليات المشغّل، ضمن نطاق الإدارة |
| مراجع reviewer | `review.read` و`review.decide` مع قراءة حالة الاشتراك |
| دعم support | `org.read` و`subscription.read` و`support.use`، بدون إثبات التحويل أو اتخاذ قرار مالي |

أضف `membership.read` لكل عضو نشط و`operator.self` لكل مشغّل مسجّل. `catalog.cost` تصريح حقول مستقل. يتطلب `purchase.post` وقراءة مستندات الشراء حق الاطلاع على التكلفة. احجب القيم المالية للمخزون وتكلفة السطور و`costOfGoods` عند غيابه. `reports.profit` يتطلب حق التكلفة ويتحكم في إظهار `grossProfit` و`afterDelivery` و`replacementGap` والتنبيهات التي تكشف الهامش. لا ترسل الأرقام المحجوبة في الرد أصلًا.


## 4. الكتابة والتزامن والأخطاء

في كل عملية معلّم عليها «نعم» في عمود المفتاح، ولّد `crypto.randomUUID()` عند تأكيد المستخدم واحتفظ به مع جسم الطلب. إعادة الضغط أو انتهاء المهلة لنفس النية يعيدان نفس المفتاح والجسم. التعديل بعد رفض واضح عملية جديدة. أثناء انتظار رد مجهول أظهر «جارٍ التحقق» وتجنب إنشاء طلب ثانٍ.

السيرفر يحجز مفتاحًا فريدًا بحسب المجال والفاعل والنشاط والعملية والمسار الفعلي والمفتاح. استخدم بصمة للحمولة المعيارية دون تخزين الأسرار. في التسجيل العام اربط المفتاح ببصمة الهوية ولا تعد توكنات قديمة. بعد التحقق من الصلاحية، أعد نفس نتيجة العمل المكتملة عند تكرار نفس الطلب، مع إعادة حجب الحقول وفق الصلاحية الحالية. عند اختلاف الجسم أرجع `409 IDEMPOTENCY_CONFLICT`. أثناء التنفيذ انتظر مدة محدودة ثم أرجع `409 REQUEST_IN_PROGRESS`. يُحفظ الربط بالمستند المالي حتى بعد انتهاء كاش الرد. إجراء تعديل على مستند قائم يراجع `version` بعد فحص التكرار.

| HTTP | أمثلة code | سلوك الواجهة |
|---|---|---|
| 400 | `BAD_REQUEST` | راجع صيغة JSON والترويسات |
| 401 | `UNAUTHENTICATED` | جدّد مرة واحدة حسب قواعد الجلسة |
| 402 | `SUBSCRIPTION_EXPIRED` | القراءة شغالة؛ وجّه المالك للتجديد قبل الكتابة |
| 403 | `FORBIDDEN`، `PASSWORD_CHANGE_REQUIRED`، `FEATURE_DISABLED` | أعد تحميل صلاحيات العضو أو وجّه المالك للتجديد |
| 404 | `NOT_FOUND` | العنصر غير موجود في النطاق الحالي. لا تكشف وجوده عند تاجر آخر |
| 409 | `INSUFFICIENT_STOCK`، `STALE_VERSION`، `PREVIEW_EXPIRED`، `ALREADY_REVIEWED`، `DUPLICATE_REFERENCE` | حدّث الرصيد أو المستند وأعد المراجعة. لا تعِد الاعتماد تلقائيًا |
| 409 | `REQUEST_IN_PROGRESS`، `IDEMPOTENCY_CONFLICT` | أعد نفس الطلب بعد انتظار في الحالة الأولى. في الثانية راجع الطلب الأصلي قبل السماح بعملية جديدة |
| 422 | `VALIDATION_ERROR` | اعرض تفاصيل الحقول واحتفظ بالمدخلات |
| 429 | `RATE_LIMITED` | احترم `Retry-After` عند توفرها |
| 500، 503 أو مهلة | `INTERNAL_ERROR`، `UNAVAILABLE` أو غياب الرد | احتفظ بالمرجع إن وجد. أعد المحاولة بانتظار متزايد محدود، للقراءة أو الكتابة المحمية بنفس المفتاح |

## 5. رحلات تتطلب أكثر من عملية

### الفاتورة المتقدمة

1. أنشئ مسودة عبر `POST /sales-invoices` بجسم `SellDraft` أو `POST /purchase-invoices` بجسم `BuyDraft`. التعديل `PUT /…/{id}` بجسم `{version,draft}`. استعمل `data.header.id` و`data.header.version`. كل خصم مبلغ على السطر كله. كمية البونص بنفس وحدة السطر.
2. مرر نفس محتوى المسودة المحفوظة إلى `POST /sales-invoices/preview` أو `POST /purchase-invoices/preview` بدون غلاف التعديل. لا ترسل إجماليات محسوبة. اعرض `data.total` والتنبيهات، واحتفظ بـ`previewToken` مؤقتًا. يرتبط الإثبات بالمستخدم والنشاط ونوع العملية وبصمة المسودة ونسخ الأرصدة والأسعار. أي تعديل يبطل المعاينة.
3. `POST /sales-invoices/{id}/confirm` أو `POST /purchase-invoices/{id}/post` بجسم `{version,previewToken}`. داخل المعاملة أعد الحساب والتحقق. المستند ينتقل من `draft` إلى `posted`. التعديل اللاحق بمرتجع أو `void` مع سبب. لا ترسل عملية سريعة لنفس الفاتورة.
4. الاستحقاق الآجل يتطلب طرفًا. الفاتورة المتقدمة بطرف تبدأ بمستحق حتى تسجّل دفعة. البيع بلا طرف نقدي بالكامل بالخزنة الافتراضية. لو `freightPayee=carrier` فالنقل مدفوع للناقل من الخزنة، ولو `supplier` يضاف لمستحق المورد. عند تصحيح نقدي بلا طرف سوِّ المبلغ مرة واحدة بحركة خزنة عكسية مرتبطة. استخدم أسعار وتكلفة المستند الأصلي في مرتجع البيع.
5. في P1 افتح فاتورة الحركة السريعة من `documentId` في سجل المخزون أو من `invoiceId` في الرد. في P2 أضف قوائم الفواتير المتقدمة والطباعة. بعد الترحيل حدّث الفاتورة والأصناف والحركات والتقارير وأرصدة الأطراف والخزن المتأثرة.

### دفع عميل لدى المورّد

`POST /payments` يقبل `partyId` و`accountId` و`amount` و`type`. اختر `collection` لتحصيل عميل أو `vendor_payment` لسداد مورد. وزّع مبلغًا موجبًا على فواتير لنفس الطرف والجهة في `allocations` والباقي رصيد غير مخصص. في `customer_refund` أو `vendor_refund` يلزم `returnId` ولا ترسل توزيعات. العكس `POST /payments/{id}/reverse` يفك التوزيع مرة واحدة. لا تُستخدم هذه المسارات لتحصيل اشتراك المنصة.

### ملف خاص وطلب اشتراك

1. `POST /files/uploads` يرجع `id,uploadUrl,expiresAt`. ارفع البايتات بـPUT وContent-Type المطابق إلى الرابط الموقّع من غير Authorization الخاص بالمنصة. هذه الخطوة تخص التخزين الخارجي. بعدها `POST /files/{id}/complete` ثم `GET /files/{id}` حتى `ready` أو `rejected`. يراجع السيرفر الحجم والنوع الفعلي والملكية والغرض.
2. `POST /billing/requests` بجسم `Proof` مع `planVersion` وإثبات غرضه `receipt`. اعرض حالة الطلب كما رجعت. لا تعرض «تم التفعيل» بعد الرفع. لو طُلب تصحيح استخدم `/billing/requests/{id}/resubmit` بالإصدار الجديد.
3. المراجع يفتح `GET /admin/payments/{id}` ويطابق التحويل الفعلي عبر `POST /admin/payments/{id}/match` بجسم `{version,receivingEntryRef,amount,receivedAt}`. اعرض `data.start` و`data.end`. استخدم `data.row.request.version` المحدّث.
4. الاعتماد `POST /admin/payments/{id}/approve` بجسم `{version,expectedStart,expectedEnd}` يرجع `request,subscription,auditId`. لو اختلفت الفترة أو سبق القرار أعد قراءة الطلب. حدّث `/workspace` و`/billing/subscription` عند عودة المالك. لا تنقل ملاحظات المراجع للعميل.

### استيراد وتصدير

ارفع ملفًا بغرض `import`، واعرض نتائج `POST /imports/preview` قبل `POST /imports/{id}/commit`. الأخير و`POST /exports` يعيدان `202` مع `data.id` للمهمة. تابع `GET /jobs/{id}` بانتظار متزايد حتى `done` أو `failed`. لو ظهر `outputFileId` اطلب `GET /files/{id}/download`. مهام الإدارة في `/admin/jobs` لها صلاحيات مستقلة.

## 6. استخدام العقد في المشروع

ضع `api.d.ts` بجانب الكود التالي أو صدّره من حزمة العقود المشتركة. أنواع TypeScript توضّح الحقول أثناء التطوير. على Express فعّل أيضًا التحقق وقت التشغيل من مخطط الطلب، وراجع الردود في اختبارات التكامل قبل الدمج.

```ts
import type { operations, components } from './api'

type Sale = operations['postSales']
type Body = Sale['requestBody']['content']['application/json']
type Success = Sale['responses'][200]['content']['application/json']
type Failure = components['schemas']['ErrorResponse']

export function prepareSale(body: Body, token: string, key: string) {
  return {
    url: '/api/v1/sales',
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + token,
      'Content-Type': 'application/json',
      'Idempotency-Key': key
    },
    body: JSON.stringify(body)
  } as const
}

export type SaleResponse = Success | Failure
```

للتجربة من مجلد الحزمة، في بيئة Python معزولة ومع Node وnpm متاحين، شغّل الأوامر بالترتيب.

```bash
python -m pip install pyyaml jsonschema openapi-spec-validator
python -m openapi_spec_validator openapi.yaml
python verify.py
npx --yes openapi-typescript@7.13.0 openapi.yaml -o api.d.ts
npx --yes --package typescript@5.9.3 tsc --noEmit --strict client-example.ts
```

`verify.py` يختبر شكل الأمثلة والحقول الإلزامية ورفض مدخلات خاطئة وتغطية خريطة الإدارة. لا يشغّل Express أو PostgreSQL. قبل تعديل API غيّر المواصفة والأمثلة أولًا، أعد توليد الأنواع، واطلب مراجعة الطرفين. التغيير الذي يحذف حقلًا أو يغير نوعًا أو يفرض مدخلًا جديدًا على عميل منشور يحتاج إصدارًا جديدًا أو فترة توافق معلنة.
