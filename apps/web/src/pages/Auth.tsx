import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import { apiMode, httpApi, session } from '../api';
import type { Business, Me } from '../api/types';
import { CreateBusinessForm, IndustrySelect, MockNotice, TenantChooser } from '../auth';
import { Button, Field, FormError, SpinnerLabel, TextInput, fieldErrors } from '../components/ui';
import { useIntent } from '../lib/intent';

function AuthShell({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return <div className="min-h-dvh bg-gradient-to-b from-primary-soft/40 to-white px-4 py-8 sm:py-14">
    <div className="rise mx-auto max-w-[520px]">
      <p className="mb-6 text-center"><Link to="/" dir="ltr" className="text-2xl font-bold tracking-wide text-primary">Vendora</Link></p>
      <main className="rounded-2xl border border-line bg-white p-6 shadow-[0_18px_50px_-30px_rgba(15,118,110,.5)] sm:p-8">
        <h1 className="text-3xl font-bold">{title}</h1>
        {subtitle && <p className="mt-2 leading-8 text-muted">{subtitle}</p>}
        <div className="mt-7">{children}</div>
      </main>
    </div>
  </div>;
}

const passwordError = (password: string) => password.length < 10 ? 'كلمة السر لازم تكون ١٠ حروف على الأقل.' : '';

export function LoginPage() {
  const navigate = useNavigate();
  const [identifier, setIdentifier] = useState(''); const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false); const [error, setError] = useState<unknown>(null);
  const [local, setLocal] = useState<Record<string, string>>({});
  const [next, setNext] = useState<{ kind: 'create' } | { kind: 'choose'; me: Me } | null>(null);
  if (apiMode === 'mock') return <MockNotice what="تسجيل الدخول" />;

  async function submit(e: FormEvent) {
    e.preventDefault();
    const errors: Record<string, string> = {};
    if (!identifier.trim()) errors.identifier = 'اكتب بريدك الإلكتروني أو رقم موبايلك.';
    if (!password) errors.password = 'اكتب كلمة السر.';
    setLocal(errors); if (Object.keys(errors).length) return;
    setBusy(true); setError(null);
    try {
      await httpApi.login({ identifier: identifier.trim(), password });
      const me = (await httpApi.getMe()).data;
      if (me.mustChangePassword) { navigate('/app/profile', { replace: true }); return; }
      if (session.supplierTenantId && me.memberships.some((m) => m.tenantId === session.supplierTenantId)) {
        navigate('/app/products', { replace: true }); return;
      }
      if (me.memberships.length === 0) setNext({ kind: 'create' });
      else if (me.memberships.length === 1) {
        await httpApi.switchTenant(me.memberships[0].tenantId);
        navigate('/app/products', { replace: true });
      } else setNext({ kind: 'choose', me });
    } catch (err) { setError(err); } finally { setBusy(false); }
  }

  if (next?.kind === 'create') return <AuthShell title="إنشاء نشاطك" subtitle="دخلت حسابك، ولسه مفيش نشاط مربوط بيه. اعمل نشاطك عشان تبدأ.">
    <CreateBusinessForm onCreated={async (b) => { await httpApi.switchTenant(b.id); navigate('/app/products', { replace: true }); }} />
  </AuthShell>;
  if (next?.kind === 'choose') return <AuthShell title="اختر النشاط" subtitle="حسابك مربوط بأكتر من نشاط. هتشتغل على أنهي واحد دلوقتي؟">
    <TenantChooser memberships={next.me.memberships} onChoose={async (id) => { await httpApi.switchTenant(id); navigate('/app/products', { replace: true }); }} />
  </AuthShell>;

  const errors = { ...local, ...fieldErrors(error) };
  return <AuthShell title="أهلًا بيك تاني" subtitle="دخّل بياناتك عشان تشوف بضاعتك ومكسبك.">
    <form onSubmit={submit} className="space-y-5" noValidate>
      <Field label="البريد الإلكتروني أو رقم الموبايل" error={errors.identifier}>
        <TextInput autoFocus value={identifier} onChange={(e) => setIdentifier(e.target.value)} autoComplete="username" maxLength={240} />
      </Field>
      <Field label="كلمة السر" error={errors.password}>
        <TextInput type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
      </Field>
      <FormError error={error} />
      <Button type="submit" className="w-full" disabled={busy}>{busy ? <SpinnerLabel>جارٍ التحقق…</SpinnerLabel> : 'دخول'}</Button>
    </form>
    <p className="mt-6 text-center text-muted">لسه معندكش حساب؟ <Link className="font-bold text-primary" to="/register">إنشاء حساب</Link></p>
  </AuthShell>;
}

export function RegisterPage() {
  const navigate = useNavigate();
  const [name, setName] = useState(''); const [identifier, setIdentifier] = useState(''); const [password, setPassword] = useState('');
  const [businessName, setBusinessName] = useState(''); const [industrySlug, setIndustrySlug] = useState('');
  const [registered, setRegistered] = useState(false); const [created, setCreated] = useState<Business | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<{ stage: 'account' | 'business' | 'switch'; error: unknown } | null>(null);
  const [local, setLocal] = useState<Record<string, string>>({});
  const registerIntent = useIntent(); const businessIntent = useIntent();
  if (apiMode === 'mock') return <MockNotice what="إنشاء الحساب" />;

  async function submit(e: FormEvent) {
    e.preventDefault();
    const errors: Record<string, string> = {};
    if (!registered) {
      if (!name.trim()) errors.name = 'اكتب اسمك.';
      if (!identifier.trim()) errors.identifier = 'اكتب بريدك الإلكتروني أو رقم موبايلك.';
      if (passwordError(password)) errors.password = passwordError(password);
    }
    if (!created) {
      if (!businessName.trim()) errors.businessName = 'اكتب اسم النشاط.';
      if (!industrySlug) errors.industrySlug = 'اختر قطاع النشاط.';
    }
    setLocal(errors); if (Object.keys(errors).length) return;
    setBusy(true); setFailure(null);
    let stage: 'account' | 'business' | 'switch' = registered ? 'business' : 'account';
    try {
      if (!registered) {
        const body = { name: name.trim(), identifier: identifier.trim(), password };
        await registerIntent('supplier:POST /auth/register', body, (key) => httpApi.register(body, key));
        setRegistered(true);
      }
      let business = created;
      if (!business) {
        stage = 'business';
        const body = { name: businessName.trim(), industrySlug };
        business = (await businessIntent('supplier:POST /businesses', body, (key) => httpApi.createBusiness(body, key))).data;
        setCreated(business);
      }
      stage = 'switch';
      await httpApi.switchTenant(business.id);
      navigate('/app/products', { replace: true });
    } catch (error) { setFailure({ stage, error }); } finally { setBusy(false); }
  }

  const server = fieldErrors(failure?.error);
  const errors: Record<string, string | undefined> = {
    ...local,
    ...(failure?.stage === 'account' ? server : {}),
    ...(failure?.stage === 'business' ? { ...server, businessName: server.name ?? local.businessName, name: local.name } : {}),
  };
  return <AuthShell title="إنشاء حسابك ونشاطك" subtitle="حسابك الشخصي الأول، وبعده اسم شغلك وقطاعه. مفيش إعدادات معقدة.">
    <form onSubmit={submit} className="space-y-7" noValidate>
      <fieldset className="space-y-5">
        <legend className="mb-1 text-lg font-bold">حسابك</legend>
        <Field label="اسمك" error={errors.name}>
          <TextInput autoFocus value={name} disabled={registered} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={240} />
        </Field>
        <Field label="البريد الإلكتروني أو رقم الموبايل" error={errors.identifier} hint="ده اللي هتدخل بيه بعد كده.">
          <TextInput value={identifier} disabled={registered} onChange={(e) => setIdentifier(e.target.value)} autoComplete="username" maxLength={240} />
        </Field>
        <Field label="كلمة السر" error={errors.password} hint="١٠ حروف على الأقل.">
          <TextInput type="password" value={password} disabled={registered} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
        </Field>
        {registered && <p className="rounded-lg bg-primary-soft/50 p-4 font-medium">حسابك اتعمل. فاضل نشاطك.</p>}
      </fieldset>
      <fieldset className="space-y-5 border-t border-line pt-6">
        <legend className="mb-1 text-lg font-bold">نشاطك</legend>
        <Field label="اسم النشاط" error={errors.businessName} hint="الاسم اللي شغلك معروف بيه.">
          <TextInput value={businessName} disabled={!!created} onChange={(e) => setBusinessName(e.target.value)} autoComplete="organization" maxLength={240} />
        </Field>
        <IndustrySelect value={industrySlug} onChange={setIndustrySlug} error={errors.industrySlug} disabled={!!created} />
      </fieldset>
      <FormError error={failure?.error} />
      <Button type="submit" className="w-full" disabled={busy}>
        {busy ? <SpinnerLabel>جارٍ التحقق…</SpinnerLabel> : created ? 'الدخول على النشاط' : registered ? 'إنشاء النشاط والبدء' : 'إنشاء الحساب والنشاط'}
      </Button>
    </form>
    <p className="mt-6 text-center text-muted">عندك حساب بالفعل؟ <Link className="font-bold text-primary" to="/login">دخول</Link></p>
  </AuthShell>;
}

export function AdminLoginPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false); const [error, setError] = useState<unknown>(null);
  const [local, setLocal] = useState<Record<string, string>>({});
  if (apiMode === 'mock') return <MockNotice what="دخول المشغّل" />;
  async function submit(e: FormEvent) {
    e.preventDefault();
    const errors: Record<string, string> = {};
    if (!email.trim()) errors.email = 'اكتب بريد المشغّل.';
    if (!password) errors.password = 'اكتب كلمة السر.';
    setLocal(errors); if (Object.keys(errors).length) return;
    setBusy(true); setError(null);
    try {
      await httpApi.adminLogin({ email: email.trim(), password });
      navigate('/admin', { replace: true });
    } catch (err) { setError(err); } finally { setBusy(false); }
  }
  const errors = { ...local, ...fieldErrors(error) };
  return <AuthShell title="إدارة المنصة" subtitle="دخول مشغّلي Vendora بس. جلسة المشغّل منفصلة تمامًا عن حسابات المورّدين.">
    <p className="mb-6 flex items-center gap-2 rounded-lg bg-admin p-4 font-medium"><ShieldCheck className="text-primary" size={20} />منطقة داخلية للمشغّلين فقط.</p>
    <form onSubmit={submit} className="space-y-5" noValidate>
      <Field label="البريد الإلكتروني" error={errors.email}>
        <TextInput autoFocus type="email" dir="ltr" className="text-end" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" maxLength={240} />
      </Field>
      <Field label="كلمة السر" error={errors.password}>
        <TextInput type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
      </Field>
      <FormError error={error} />
      <Button type="submit" className="w-full" disabled={busy}>{busy ? <SpinnerLabel>جارٍ التحقق…</SpinnerLabel> : 'دخول المشغّل'}</Button>
    </form>
  </AuthShell>;
}
