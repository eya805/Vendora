import { createContext, useCallback, useContext, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, Navigate, NavLink } from 'react-router-dom';
import { Building2, Package, UserRound } from 'lucide-react';
import { apiMode, httpApi, session } from './api';
import { ApiError, type Access, type Business, type Industry, type Me, type Workspace } from './api/types';
import { Button, ErrorState, Field, FormError, Loading, Select, SpinnerLabel, TextInput, fieldErrors } from './components/ui';
import { useIntent } from './lib/intent';

/* ---------------- Shared industry / business pieces ---------------- */

export function IndustrySelect({ value, onChange, error, disabled = false }: {
  value: string; onChange: (slug: string) => void; error?: string; disabled?: boolean;
}) {
  const [industries, setIndustries] = useState<Industry[] | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const load = useCallback(async () => {
    setLoadError(null);
    try { setIndustries((await httpApi.getIndustries()).data.filter((i) => i && i.slug)); }
    catch (e) { setLoadError(e); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const selected = industries?.find((i) => i.slug === value);
  if (loadError !== null) return <div>
    <p className="mb-2 text-base font-medium">قطاع النشاط</p>
    <div className="rounded-lg border border-danger/40 bg-danger-soft/30 p-4">
      <p className="font-medium text-danger">{loadError instanceof Error ? loadError.message : 'مش قادرين نجيب القطاعات.'}</p>
      <Button variant="outline" className="mt-3 min-h-10" onClick={() => void load()}>حاول تاني</Button>
    </div>
  </div>;
  return <Field label="قطاع النشاط" error={error} hint={selected?.summary || undefined}>
    <Select value={value} disabled={disabled || industries === null} onChange={(e) => onChange(e.target.value)}>
      <option value="">{industries === null ? 'جارٍ تحميل القطاعات…' : industries.length ? 'اختر القطاع' : 'مفيش قطاعات متاحة دلوقتي'}</option>
      {(industries ?? []).map((i) => <option key={i.slug} value={i.slug}>{i.name || i.slug}</option>)}
    </Select>
  </Field>;
}

/**
 * Create a business, then hand it to the caller (usually switch-tenant).
 * If creation succeeded but the follow-up failed, retrying only repeats the
 * follow-up, never creates a second business.
 */
export function CreateBusinessForm({ onCreated, submitLabel = 'إنشاء النشاط والبدء' }: {
  onCreated: (business: Business) => Promise<void>; submitLabel?: string;
}) {
  const [name, setName] = useState(''); const [industrySlug, setIndustrySlug] = useState('');
  const [created, setCreated] = useState<Business | null>(null);
  const [busy, setBusy] = useState(false); const [error, setError] = useState<unknown>(null);
  const [local, setLocal] = useState<Record<string, string>>({}); const intent = useIntent();
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!created) {
      const errors: Record<string, string> = {};
      if (!name.trim()) errors.name = 'اكتب اسم النشاط.';
      if (!industrySlug) errors.industrySlug = 'اختر قطاع النشاط.';
      setLocal(errors); if (Object.keys(errors).length) return;
    }
    setBusy(true); setError(null);
    try {
      let business = created;
      if (!business) {
        const body = { name: name.trim(), industrySlug };
        business = (await intent('supplier:POST /businesses', body, (key) => httpApi.createBusiness(body, key))).data;
        setCreated(business);
      }
      await onCreated(business);
    } catch (err) { setError(err); } finally { setBusy(false); }
  }
  const errors = { ...local, ...fieldErrors(error) };
  return <form onSubmit={submit} className="space-y-5" noValidate>
    <Field label="اسم النشاط" error={errors.name} hint="الاسم اللي شغلك معروف بيه.">
      <TextInput value={name} disabled={!!created} onChange={(e) => setName(e.target.value)} maxLength={240} autoComplete="organization" />
    </Field>
    <IndustrySelect value={industrySlug} onChange={setIndustrySlug} error={errors.industrySlug} disabled={!!created} />
    {created && <p className="rounded-lg bg-primary-soft/50 p-4 font-medium">النشاط «{created.name}» اتعمل. فاضل ندخّلك عليه.</p>}
    <FormError error={error} />
    <Button type="submit" className="w-full" disabled={busy}>{busy ? <SpinnerLabel>جارٍ التحقق…</SpinnerLabel> : created ? 'الدخول على النشاط' : submitLabel}</Button>
  </form>;
}

export function TenantChooser({ memberships, onChoose }: { memberships: Access[]; onChoose: (tenantId: string) => Promise<void> }) {
  const [busyId, setBusyId] = useState(''); const [error, setError] = useState<unknown>(null);
  async function choose(id: string) {
    setBusyId(id); setError(null);
    try { await onChoose(id); } catch (e) { setError(e); } finally { setBusyId(''); }
  }
  return <div className="space-y-3">
    {memberships.map((m) => <button key={m.membershipId} disabled={!!busyId} onClick={() => void choose(m.tenantId)}
      className="flex min-h-16 w-full items-center gap-3 rounded-xl border border-line bg-white px-5 text-start hover:border-primary">
      <Building2 className="shrink-0 text-primary" />
      <span className="flex-1"><span className="block text-lg font-bold">{m.businessName}</span>
        <span className="text-sm text-muted">{roleLabel(m.role)}</span></span>
      {busyId === m.tenantId && <SpinnerLabel>جارٍ الدخول…</SpinnerLabel>}
    </button>)}
    <FormError error={error} />
  </div>;
}

export const roleLabel = (role: string) => ({ owner: 'مالك النشاط', admin: 'مدير', member: 'عضو في الفريق', staff: 'عضو في الفريق', viewer: 'مشاهدة فقط' } as Record<string, string>)[role] ?? role;

/* ---------------- Supplier session ---------------- */

interface SupplierState {
  me: Me | null;
  workspace: Workspace | null;
  workspaceError: unknown;
  reload: () => Promise<void>;
  chooseTenant: (tenantId: string) => Promise<void>;
}
const SupplierContext = createContext<SupplierState>({ me: null, workspace: null, workspaceError: null, reload: async () => {}, chooseTenant: async () => {} });
export const useSupplier = () => useContext(SupplierContext);

const is401 = (e: unknown) => e instanceof ApiError && e.status === 401;

export function SupplierProvider({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<'loading' | 'anon' | 'error' | 'ready'>(apiMode === 'mock' ? 'ready' : 'loading');
  const [fatal, setFatal] = useState<unknown>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [workspaceError, setWorkspaceError] = useState<unknown>(null);
  const started = useRef(false);

  const loadWorkspace = useCallback(async () => {
    const w = (await httpApi.getWorkspace()).data;
    session.supplierPermissions = w.permissions ?? [];
    setWorkspace(w); setWorkspaceError(null);
    return w;
  }, []);

  const resolve = useCallback(async (identity: Me) => {
    setWorkspace(null); setWorkspaceError(null);
    if (identity.mustChangePassword || identity.memberships.length === 0) return;
    const current = identity.memberships.find((m) => m.tenantId === session.supplierTenantId);
    const target = current ?? (identity.memberships.length === 1 ? identity.memberships[0] : undefined);
    if (!target) return; // several businesses: the user picks one explicitly
    try {
      if (session.supplierTenantId !== target.tenantId) await httpApi.switchTenant(target.tenantId);
      await loadWorkspace();
    } catch (e) {
      if (e instanceof ApiError && e.code === 'PASSWORD_CHANGE_REQUIRED') setMe({ ...identity, mustChangePassword: true });
      else setWorkspaceError(e);
    }
  }, [loadWorkspace]);

  const reload = useCallback(async () => {
    const identity = (await httpApi.getMe()).data;
    setMe(identity);
    await resolve(identity);
  }, [resolve]);

  const init = useCallback(async () => {
    setPhase('loading'); setFatal(null);
    try {
      if (!session.supplierToken) await httpApi.refreshSupplier();
      await reload();
      setPhase('ready');
    } catch (e) {
      if (is401(e)) setPhase('anon');
      else { setFatal(e); setPhase('error'); }
    }
  }, [reload]);

  useEffect(() => {
    if (apiMode === 'mock' || started.current) return;
    started.current = true;
    void init();
  }, [init]);

  const chooseTenant = useCallback(async (tenantId: string) => {
    await httpApi.switchTenant(tenantId);
    await loadWorkspace();
  }, [loadWorkspace]);

  if (phase === 'loading') return <main className="mx-auto max-w-[720px] px-4 py-10"><Loading label="جارٍ التحقق من جلستك…" /></main>;
  if (phase === 'anon') return <Navigate to="/login" replace />;
  if (phase === 'error') return <main className="mx-auto max-w-[720px] px-4 py-10"><ErrorState error={fatal} retry={() => void init()} /></main>;
  return <SupplierContext.Provider value={{ me, workspace, workspaceError, reload, chooseTenant }}>{children}</SupplierContext.Provider>;
}

/** /app pages that need an active business: password change, create, or pick first. */
export function RequireWorkspace({ children }: { children: ReactNode }) {
  const { me, workspace, workspaceError, reload, chooseTenant } = useSupplier();
  if (apiMode === 'mock' || workspace) return <>{children}</>;
  if (!me) return <main className="mx-auto max-w-[720px] px-4 py-10"><Loading /></main>;
  if (me.mustChangePassword) return <Navigate to="/app/profile" replace />;
  return <div className="min-h-dvh bg-white">
    <SupplierHeader title={me.memberships.length === 0 ? 'إنشاء نشاطك' : 'اختر النشاط'} />
    <main className="mx-auto max-w-[560px] px-4 py-8">
      {workspaceError !== null ? <>
        <ErrorState error={workspaceError} retry={() => void reload()} />
        <p className="mt-5 text-center"><Link className="font-bold text-primary" to="/app/profile">الذهاب لحسابي</Link></p>
      </> : me.memberships.length === 0 ? <>
        <p className="mb-6 text-lg text-muted">حسابك جاهز، ولسه مفيش نشاط مربوط بيه. اعمل نشاطك عشان تبدأ تسجّل بضاعتك.</p>
        <CreateBusinessForm onCreated={async (b) => { await chooseTenant(b.id); await reload(); }} />
      </> : <>
        <p className="mb-6 text-lg text-muted">حسابك مربوط بأكتر من نشاط. هتشتغل على أنهي واحد دلوقتي؟</p>
        <TenantChooser memberships={me.memberships} onChoose={chooseTenant} />
      </>}
    </main>
  </div>;
}

export function SupplierHeader({ title, children }: { title: string; children?: ReactNode }) {
  const { workspace } = useSupplier();
  const linkClass = ({ isActive }: { isActive: boolean }) =>
    `inline-flex min-h-12 items-center gap-2 rounded-lg px-3 font-semibold sm:px-4 ${isActive ? 'bg-primary-soft/60 text-primary-dark' : 'text-muted hover:text-primary'}`;
  return <header className="border-b border-line">
    <div className="mx-auto max-w-[1200px] px-4 pt-4 sm:px-6">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <Link to="/" dir="ltr" className="text-base font-bold tracking-wide text-primary">Vendora</Link>
          {workspace && <span className="hidden truncate text-sm text-muted sm:inline">{workspace.tenant.name}</span>}
        </div>
        <nav aria-label="حساب المورّد" className="flex shrink-0 items-center gap-1">
          <NavLink to="/app/products" className={linkClass}><Package size={19} />بضاعتي</NavLink>
          <NavLink to="/app/profile" className={linkClass}><UserRound size={19} />حسابي</NavLink>
        </nav>
      </div>
      <div className="flex items-center justify-between gap-4 py-4">
        <h1 className="text-3xl font-bold leading-10">{title}</h1>
        {children}
      </div>
    </div>
  </header>;
}

/* ---------------- Operator session (separate tokens) ---------------- */

export function OperatorProvider({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<'loading' | 'anon' | 'error' | 'ready'>(apiMode === 'mock' ? 'ready' : 'loading');
  const [fatal, setFatal] = useState<unknown>(null);
  const started = useRef(false);
  const init = useCallback(async () => {
    setPhase('loading'); setFatal(null);
    try {
      if (!session.operatorToken) await httpApi.refreshOperator();
      setPhase('ready');
    } catch (e) {
      if (is401(e)) setPhase('anon');
      else { setFatal(e); setPhase('error'); }
    }
  }, []);
  useEffect(() => {
    if (apiMode === 'mock' || started.current) return;
    started.current = true;
    void init();
  }, [init]);
  if (phase === 'loading') return <main className="mx-auto max-w-[720px] px-4 py-10"><Loading label="جارٍ التحقق من جلسة المشغّل…" /></main>;
  if (phase === 'anon') return <Navigate to="/admin/login" replace />;
  if (phase === 'error') return <main className="mx-auto max-w-[720px] px-4 py-10"><ErrorState error={fatal} retry={() => void init()} /></main>;
  return <>{children}</>;
}

export function MockNotice({ what }: { what: string }) {
  return <main className="mx-auto max-w-[560px] px-4 py-12 text-center">
    <h1 className="text-2xl font-bold">{what} محتاج السيرفر الحقيقي</h1>
    <p className="mt-4 text-lg text-muted">الوضع التجريبي المحلي بيغطي الأصناف ومراجعة المدفوعات بس، ومفيهوش حسابات أو جلسات حقيقية. شغّل الوضع الحقيقي عشان تستخدم الصفحة دي.</p>
    <Link to="/app/products" className="mt-6 inline-block font-bold text-primary">العودة للبيانات التجريبية</Link>
  </main>;
}
