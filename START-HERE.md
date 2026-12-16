# Vendora | بدء الشغل محليًا

منصة عربية RTL لموردين صغيرين في مصر: بضاعة ومشتريات ومبيعات ومكسب حقيقي
بعد التوصيل، كل نشاط معزول عن التاني، وصاحب الموقع عنده أدمن يدّي منه
حسابات ويدير الاشتراكات. النشر في [DEPLOY.md](DEPLOY.md)، والصورة الكاملة
في [README.md](README.md).

المتطلبات: Node.js 24 وnpm، وDocker Compose لقاعدة البيانات المحلية.

## أول مرة

```bash
npm ci

# كلمة سر القاعدة المحلية: في .env في الجذر (مش بيترفع)، مش في أي ملف متتبع
echo "POSTGRES_PASSWORD=$(openssl rand -hex 16)" > .env
npm run db:up

# إعدادات الـAPI
cp apps/api/.env.example apps/api/.env
# افتح apps/api/.env وحط:
#   DATABASE_URL بنفس كلمة السر اللي في .env الجذر، على الشكل
#     postgresql://supplier:<كلمة السر>@127.0.0.1:5432/supplier
#   JWT_SECRET عشوائي 32 حرف على الأقل: openssl rand -hex 32

npm run db:migrate
npm run dev
```

`npm run dev` بيشغّل الـAPI على 3000 والواجهة على
[127.0.0.1:5173](http://127.0.0.1:5173)، وVite بيمرر `/api` للـAPI فتفضل
الكوكيز same-origin. فحص الصحة [127.0.0.1:3000/health](http://127.0.0.1:3000/health).
Ctrl+C بيوقّف الاتنين، و`npm run db:down` بيقفل القاعدة مع الاحتفاظ
بالبيانات.

السيرفر بيرفض يقوم من غير `DATABASE_URL` و`JWT_SECRET` قوي، ومفيش حسابات
تجريبية ولا كلمات سر افتراضية. أول أدمن موقع:

```bash
# حط ADMIN_EMAIL وADMIN_NAME وADMIN_PASSWORD (14 حرف على الأقل)
# في apps/api/.env أو في الشل، وبعدين:
npm run db:bootstrap-admin
# وشيل ADMIN_PASSWORD بعد ما ينجح. بيرفض لو فيه أي مشغّل موجود أصلًا.
```

بعدها: `/` الهوم، و`/register` و`/login` للمورد، و`/app/products`
البضاعة، و`/app/profile` البروفايل، و`/admin/login` ثم `/admin` لإدارة
الموقع وإنشاء حسابات لغيرك.

## التحقق

```bash
npm run verify   # أنواع العقد + typecheck الكل + اختبارات الباك والفرونت + build
```

اختبارات الباك على PGlite مضمّنة، فمش محتاجة Postgres خارجية، بس دي مش
بديل عن تجربة Postgres حقيقية قبل الإطلاق.

الوضع الطبيعي للواجهة هو الـAPI الحقيقي دائمًا. الـmock صريح بس
بـ`VITE_API_MODE=mock` وللأصناف ومراجعة المدفوعات فقط، ببيانات مختلقة
محلية؛ ما تدخلش فيه بيانات حقيقية.

## تقسيم الشغل

- `apps/web` واجهة React 19 وVite وTailwind. اقرأ `apps/web/README.md`.
- `apps/api` سيرفر Express وPostgreSQL؛ الحسابات والتكلفة والربح على
  السيرفر. اقرأ `apps/api/README.md` و`apps/api/docs/COVERAGE.md` قبل ما
  تصدّق أي عدد عمليات.
- `packages/contracts` العقد والمعمارية، وهي المرجع عند التعارض:
  [المعمارية](packages/contracts/ARCHITECTURE.md) و
  [الاتفاق](packages/contracts/CONTRACT.md) و
  [أول 4 عمليات](packages/contracts/openapi-p0.yaml). `api.d.ts` مولّد من
  `openapi.yaml` بـ`npm run contracts`؛ عدّل المصدر مش المولّد.
- ما تستخدمش بيانات تاجر حقيقية قبل نسخ احتياطي مجرّب وقناة استرجاع
  حسابات. الحدود المعروفة في آخر [DEPLOY.md](DEPLOY.md).
