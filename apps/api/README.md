# Vendora — الباك إند

Express + TypeScript + PostgreSQL. العقد في `docs/openapi.yaml` (نسخة من
`packages/contracts/openapi.yaml`) وفيه **182 عملية** (P0 = 4، P1 = 128، P2 = 50)،
ولكل عملية handler حقيقي مربوط بقاعدة البيانات، بالإضافة إلى `GET /health`
ومسارين موقّعين لنقل الملفات. ده عدد مسارات، مش ادعاء إن كل نظام فرعي مكتمل
أو إن كل عملية عندها اختبار تكامل — التفصيلة الصادقة في `docs/COVERAGE.md`
وقسم «فجوات مفتوحة» تحت.

## الحقيقة عن التخزين

- جداول حقيقية بقيود: `users, sessions, tenants, memberships, products,
  inventory_balances, stock_movements, invoices, invoice_lines,
  idempotency_keys, audit_log, operators, operator_sessions, rate_limits`.
  الفلوس قروش `bigint`، والكميات ملي-وحدة، وحركة المخزون داخل معاملة مع قفل
  صف الرصيد.
- الذيل الطويل (اشتراكات، طلبات دفع، باقات، أطراف، دفعات، خزن، تذاكر، ملفات،
  مهام، إعدادات، leads، آراء، أعلام ميزات، دعوات، إشعارات...) وثائق JSONB في
  جدول `entities`، معزولة بالنشاط أو المنصة، وبتعديل مقفول بالإصدار.
- Drizzle بيعرّف أشكال الجداول في `src/db/schema.ts` بس؛ الاستعلامات وقت
  التشغيل SQL مُمَعلمة عبر `pg` (وPGlite في الاختبارات)، مش query builder.
- `src/db/migrations.ts` SQL تأسيس/ترقية idempotent (`IF NOT EXISTS` +
  `ADD COLUMN IF NOT EXISTS`)، مش سجل migrations مرقّم.

## التشغيل

```bash
npm install            # من جذر الريبو عادة
cp .env.example .env   # واملأ DATABASE_URL وJWT_SECRET
npm run db:migrate
ADMIN_EMAIL=... ADMIN_NAME=... ADMIN_PASSWORD=... npm run db:bootstrap-admin
npm run dev
```

للإنتاج: `npm run build` ثم `npm start`. السيرفر بيرفض يقوم من غير
`DATABASE_URL` أو `JWT_SECRET` عشوائي 32 حرف على الأقل — مفيش قيم احتياطية
في الكود. `db:seed` بيحط بيانات مرجعية بس (قطاعات وباقات وإعدادات): مفيش
حسابات تجريبية ولا كلمات سر افتراضية ولا أسرار بتتطبع.

### أول مشغّل منصة

`db:bootstrap-admin` بيقرأ `ADMIN_EMAIL` و`ADMIN_NAME` و`ADMIN_PASSWORD`
(14 حرف على الأقل) من البيئة بس، وبيرفض القيم الناقصة/الضعيفة، و**بيرفض
تمامًا لو فيه أي مشغّل موجود** — فمش بيصفّر كلمة سر أدمن ولا بيضيف واحد
بصمت. شيل `ADMIN_PASSWORD` من البيئة بعد ما ينجح.

## متغيرات البيئة

| المتغير | مطلوب؟ | المعنى |
|---|---|---|
| `DATABASE_URL` | نعم | اتصال Postgres؛ في الإنتاج استخدم عنوان الـpooler |
| `JWT_SECRET` | نعم | عشوائي ≥ 32 حرف؛ تدويره يبطل توكنات الوصول وبصمات عدم التكرار |
| `PORT` | لا | افتراضيًا 3000 |
| `NODE_ENV` | لا | `production` بيخلي الكوكيز Secure افتراضيًا |
| `CORS_ORIGINS` | عند اختلاف الأصل | أصول دقيقة مفصولة بفواصل؛ `*` مرفوضة لأن الكوكيز بتتبعت |
| `COOKIE_SAME_SITE` | لا | `Lax` (افتراضي) أو `Strict` أو `None` عبر مواقع مختلفة |
| `COOKIE_SECURE` | لا | غيابه = Secure في الإنتاج بس؛ `None` تفرض Secure |
| `UPLOAD_DIR` | لا | ديسك محلي للملفات، افتراضيًا `./uploads` |
| `DATABASE_POOL_MAX` | لا | افتراضيًا 10، بحد 1–50 |
| `DATABASE_SSL` | لا | `true` تفرض TLS مع تحقق الشهادة |
| `TRUST_PROXY` | خلف بروكسي | `true` أو رقم، عشان حد المعدل يشوف IP العميل |
| `MIGRATE_ON_START` | لا | `false` في serverless/نسخ متعددة، وشغّل `db:migrate` مرة في النشر |
| `ADMIN_EMAIL/NAME/PASSWORD` | للـbootstrap بس | أول مشغّل فقط |

## شكل الـAPI والجلسات

- الأساس `/api/v1`، والرد `{data, meta:{requestId}}` أو
  `{error:{code,message,requestId,details}}`. أخطاء 500 مش بتسرّب تفاصيل.
- كل طلبات الويب تبعت `credentials` و`X-Vendora-Client: web`. نفس الأصل
  شغال دايمًا؛ اختلاف الأصل بقائمة `CORS_ORIGINS` الدقيقة، مع preflight
  وترويسات `Authorization, Content-Type, Idempotency-Key, X-CSRF-Token,
  X-Vendora-Client`.
- refresh/logout تتطلب ترويسة العميل، وتتحقق من `Origin` عند وجوده ومن
  `X-CSRF-Token` إذا أُرسلت. التجديد بيدوّر الجلسة ذرّيًا والكوكي القديمة
  بتموت. توكن الوصول مربوط بجلسة بتتفحص في القاعدة كل طلب، فالخروج والإلغاء
  وإيقاف المستخدم يسري فورًا مش عند انتهاء التوكن.
- دخول المشغّل `POST /admin/auth/login` بيرجّع `OperatorSession` مباشرة.
  مفيش قناة OTP، فمفيش أكواد تجريبية أو ثابتة أو مطبوعة؛ النشر الحساس بيطلب
  إعادة إدخال كلمة السر عبر `/admin/auth/step-up`. MFA الحقيقية فجوة مفتوحة.
- `GET/PATCH /me`، وحساب الأدمن المنشأ `mustChangePassword` لحد ما يغيّر
  كلمة السر المؤقتة (`403 PASSWORD_CHANGE_REQUIRED` على عمليات النشاط).
- إدارة: `POST /admin/accounts`، `POST /admin/users/{id}/status`،
  `POST /admin/subscriptions/{id}/adjust`، وطابور `/admin/overview` هو
  `ReviewRow[]` حقيقية لأحدث طلبات دفع معلّقة (≤ 10).
- التحقق وقت التشغيل من مخططات OpenAPI الكاملة في `src/contracts/schemas.json`
  (أنواع، enums، patterns، أطوال، صيغ، كائنات متداخلة) + فحوص handlers
  للتواريخ الفعلية والمراجع والملكية.
- عدم التكرار: 85 عملية كتابة تتطلب `Idempotency-Key` UUID. بصمة الجسم HMAC
  بسر السيرفر، وتوكنات الوصول وروابط الرفع الموقّعة **مش بتتخزن** — إعادة
  الطلب بتصنع اعتمادًا جديدًا بعد إعادة التحقق.
- حد المعدل DB-backed (نافذة دقيقة، IP+عملية) لمسارات auth والعامة والملفات،
  فبيتشارك بين النسخ. ترويسات أمان و`Cache-Control: no-store` على الـAPI.
- الملفات: قائمة أنواع حسب الغرض، 20MiB، توكن رفع منتهي وأحادي الاستخدام،
  حجم ومحتوى مطابقان للحجز، magic bytes عند الإتمام، أسماء تخزين من السيرفر
  جوه `UPLOAD_DIR` بس، تنزيل بتوكن منتهي وصلاحية حسب الغرض. مفيش أنتي فايرس.

## الاختبارات

```bash
npm run typecheck
npm test        # PGlite مضمّنة، من غير Postgres خارجية
npm run build
```

28 اختبار تكامل: مسار P0 بالحرف (شراء 200 بـ4800+200، بيع 30×29 بتوصيل 90
= باقي 170 ومكسب بعد التوصيل 30.00، رفض بيع 171 من غير تغيير)، تزامن آخر
قطعة، عزل حسابين، إخفاء تكلفة/ربح، تدوير refresh وإعادة الاستخدام، فواتير
ومرتجعات وأطراف ودفعات، ملفات واستيراد وتصدير، دورة دفع يدوية واعتماد،
bootstrap ودخول أدمن، إنشاء حساب لغيره وmust-change، إيقاف وإبطال جلسة،
تعديل اشتراك، فصل توكنات، CORS وتحقق وعدم تكرار. أغلب عمليات الإدارة
طويلة الذيل لسه من غير اختبار مخصص، وPGlite مش بديل عن تجربة Postgres
حقيقية (pool وTLS وlocks تحت حمل فعلي).

## فجوات مفتوحة — بصراحة

- **لا بريد/SMS**: استعادة كلمة السر والدعوات بتسجل توكنات hashed منتهية
  لكن مفيش مزوّد يوصلها، ومش بتتطبع في اللوجز. **لا MFA** للمشغّلين.
- **PDF**: مسارا الفواتير بيولّدوا HTML قابل للطباعة، مش PDF.
- **تخزين الملفات ديسك محلي**، من غير أنتي فايرس أو تخزين كائنات.
- **مفيش عامل خلفي**: الاستيراد/التصدير جوه الطلب، وإعادة مهمة فاشلة
  بتعلمها `queued` بس. الاستيراد CSV/JSON بسيط (مش xlsx، وCSV من غير
  حقول مقتبسة معقدة)، وتصدير الربح ملاحظة توجيهية.
- تحليلات الإدارة `byIndustry` فاضية، صحة النسخ الاحتياطي `unknown`،
  أعلام الميزات من غير فرض نسبة انتشار، الإشعارات جوه التطبيق بس.
- القوائم والبحث والفلترة في الذاكرة بعد جلب نطاق النشاط/المنصة، والـcursor
  إزاحة — كفاية لحجم صغير، مش لملايين الصفوف. أكواد المستندات `count+1`
  ممكن تتكرر تحت تزامن عالٍ (مفيش قيد فريد عليها).
- مفيش RLS في Postgres؛ العزل في طبقة التطبيق. scrypt بمعاملات Node
  الافتراضية. سجل التدقيق مش بيخزن قبل/بعد كاملين لكل عملية.

## ملاحظات Vercel / serverless

الكود ده سيرفر Express طويل العمر (`src/server.ts`)، مش دالة Vercel جاهزة:

- **الملفات هتضيع**: `UPLOAD_DIR` على ديسك مؤقت، وحدود جسم الطلب في
  المنصة أقل من 20MiB. الإيصالات محتاجة تخزين كائنات (S3/R2/Blob) قبل
  الاعتماد عليها في الإنتاج.
- **Migrations**: حط `MIGRATE_ON_START=false` وشغّل `db:migrate` مرة في
  خطوة النشر، مش في كل استدعاء بارد.
- **Pool**: كل نسخة بتعمل pool خاص؛ استخدم pooler مزوّد القاعدة وقلّل
  `DATABASE_POOL_MAX` (1–3) في serverless.
- حد المعدل DB-backed فبيشتغل عبر النسخ، بس كل طلب auth بيضيف كتابة قاعدة.
  `TRUST_PROXY` لازم يتضبط صح وإلا كل العملاء هيتشاركوا IP البروكسي.
- scrypt والاستيراد/التصدير المتزامن ممكن يصطدموا بمهلات الدوال. الأفضل
  عمليًا: واجهة على Vercel وباك طويل العمر (Railway/Render/VPS) مع
  `CORS_ORIGINS` و`COOKIE_SAME_SITE=None` و`COOKIE_SECURE=true`، أو نفس
  الأصل عبر rewrite.

## الهيكل

```text
src/app.ts          راوتر من العقد + CORS/أمان + مصادقة جلسات + عدم تكرار + ملفات موقّعة
src/contracts/      operations.json وschemas.json مشتقة من OpenAPI
src/db/             عميل pg/PGlite، schema، migrations، seed مرجعي، bootstrap أدمن
src/modules/        identity / inventory / commerce / platform / admin / store
scripts/            bootstrap-admin، list-routes، smoke
tests/              P0 ومنصة وأدمن/سيكيورتي على PGlite
```
