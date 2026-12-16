import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, ReceiptText, Search } from 'lucide-react';
import { apiMode, httpApi, session } from '../api';
import type { AdminAccountResult, AdminBusiness, AdminSubscription, Envelope, SubscriptionState, UserSummary } from '../api/types';
import { IndustrySelect, roleLabel } from '../auth';
import { Button, ErrorState, Field, FormError, Loading, ResponsiveDialog, Select, SpinnerLabel, TextArea, TextInput, fieldErrors } from '../components/ui';
import { useIntent } from '../lib/intent';
import { formatDate, formatDateTime } from '../lib/numbers';
import { AdminOverviewContent, AdminShell } from './Admin';
import { subscriptionLabel } from './Profile';

const can = (permission: string) => session.operatorPermissions.includes(permission);

/** Cursor list with loading/empty/error/retry handled by the caller. */
function useList<T extends { id: string }>(loadPage: (cursor?: string) => Promise<Envelope<T[]>>, key: string) {
  const [rows, setRows] = useState<T[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const seq = useRef(0);
  const loadRef = useRef(loadPage); loadRef.current = loadPage;
  const reload = useCallback(async () => {
    const n = ++seq.current; setLoading(true);
    try {
      const r = await loadRef.current();
      if (n === seq.current) { setRows(r.data); setCursor(r.meta.nextCursor ?? null); setError(null); }
    } catch (e) { if (n === seq.current) setError(e); }
    finally { if (n === seq.current) setLoading(false); }
  }, []);
  useEffect(() => { void reload(); }, [reload, key]);
  const more = useCallback(async () => {
    if (!cursor || loadingMore) return;
    const n = seq.current; setLoadingMore(true);
    try {
      const r = await loadRef.current(cursor);
      if (n === seq.current) {
        setRows((x) => [...x, ...r.data.filter((y) => !x.some((z) => z.id === y.id))]);
        setCursor(r.meta.nextCursor ?? null);
      }
    } catch (e) { if (n === seq.current) setError(e); }
    finally { setLoadingMore(false); }
  }, [cursor, loadingMore]);
  return { rows, cursor, loading, loadingMore, error, reload, more };
}

function useDebounced(value: string) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => { const t = setTimeout(() => setDebounced(value.trim()), 300); return () => clearTimeout(t); }, [value]);
  return debounced;
}

function SearchBox({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return <div className="relative mb-5 max-w-xl">
    <Search className="pointer-events-none absolute start-4 top-1/2 -translate-y-1/2 text-muted" size={21} />
    <input aria-label={label} type="search" value={value} maxLength={240} placeholder={`${label}…`}
      onChange={(e) => onChange(e.target.value)}
      className="min-h-12 w-full rounded-lg border border-line bg-white ps-12 pe-4 text-lg focus:border-primary" />
  </div>;
}
function Badge({ tone, children }: { tone: 'ok' | 'bad' | 'warn' | 'plain'; children: string }) {
  const c = { ok: 'bg-primary-soft text-primary-dark', bad: 'bg-danger-soft text-danger', warn: 'bg-warning-soft text-warning', plain: 'bg-admin text-ink' }[tone];
  return <span className={`inline-flex whitespace-nowrap rounded-md px-3 py-1 text-sm font-semibold ${c}`}>{children}</span>;
}
function ListStates<T extends { id: string }>({ list, empty, children }: {
  list: ReturnType<typeof useList<T>>; empty: string; children: (rows: T[]) => React.ReactNode;
}) {
  if (list.loading && list.rows.length === 0) return <Loading />;
  if (list.error !== null && list.rows.length === 0) return <ErrorState error={list.error} retry={() => void list.reload()} />;
  return <>
    {list.error !== null && <div className="mb-5"><ErrorState error={list.error} retry={() => void list.reload()} /></div>}
    {list.loading && <p role="status" className="mb-4 text-muted">جارٍ التحديث…</p>}
    {list.rows.length === 0
      ? <div className="rounded-xl border border-line bg-white p-10 text-center text-lg text-muted">{empty}</div>
      : children(list.rows)}
    {list.cursor && <div className="mt-6 text-center">
      <Button variant="outline" disabled={list.loadingMore} onClick={() => void list.more()}>
        {list.loadingMore ? <SpinnerLabel>جارٍ التحميل…</SpinnerLabel> : 'عرض المزيد'}</Button></div>}
  </>;
}

/** Confirmation dialog for a reasoned, idempotent operator action. */
function ReasonDialog({ title, subtitle, confirmLabel, danger = false, identity, action, close, done }: {
  title: string; subtitle: string; confirmLabel: string; danger?: boolean; identity: string;
  action: (reason: string, key: string) => Promise<unknown>; close: () => void; done: () => Promise<void>;
}) {
  const [reason, setReason] = useState(''); const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null); const [local, setLocal] = useState('');
  const intent = useIntent();
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!reason.trim()) { setLocal('اكتب سبب الإجراء.'); return; }
    setLocal(''); setBusy(true); setError(null);
    try {
      await intent(identity, { reason: reason.trim() }, (key) => action(reason.trim(), key));
      close(); await done();
    } catch (err) { setError(err); } finally { setBusy(false); }
  }
  return <ResponsiveDialog busy={busy} title={title} subtitle={subtitle} onClose={close}>
    <form onSubmit={submit} className="space-y-5" noValidate>
      {danger && <p className="flex items-start gap-2 rounded-lg bg-danger-soft/50 p-4 font-medium text-danger">
        <AlertTriangle className="mt-0.5 shrink-0" size={19} />ده إجراء إيقاف فعلي على السيرفر. راجع الاسم والسبب قبل التأكيد.</p>}
      <Field label="السبب" error={local || fieldErrors(error).reason} hint="مطلوب مع الإجراء، فاكتبه بوضوح.">
        <TextArea autoFocus value={reason} onChange={(e) => setReason(e.target.value)} maxLength={4000} />
      </Field>
      <FormError error={error} />
      <div className="flex flex-col gap-2 sm:items-center">
        <Button type="submit" variant={danger ? 'danger' : 'primary'} disabled={busy} className="w-full sm:w-auto">
          {busy ? <SpinnerLabel>جارٍ التحقق…</SpinnerLabel> : confirmLabel}</Button>
        <Button type="button" variant="ghost" disabled={busy} onClick={close}>إلغاء</Button>
      </div>
    </form>
  </ResponsiveDialog>;
}

/* ---------------- Create a supplier account ---------------- */

function CreateAccount() {
  const [name, setName] = useState(''); const [identifier, setIdentifier] = useState(''); const [temporaryPassword, setTemporaryPassword] = useState('');
  const [businessName, setBusinessName] = useState(''); const [industrySlug, setIndustrySlug] = useState('');
  const [busy, setBusy] = useState(false); const [error, setError] = useState<unknown>(null);
  const [local, setLocal] = useState<Record<string, string>>({}); const [result, setResult] = useState<AdminAccountResult | null>(null);
  const intent = useIntent();
  async function submit(e: FormEvent) {
    e.preventDefault();
    const errors: Record<string, string> = {};
    if (!name.trim()) errors.name = 'اكتب اسم المورّد.';
    if (!identifier.trim()) errors.identifier = 'اكتب بريده أو رقم موبايله.';
    if (temporaryPassword.length < 10) errors.temporaryPassword = 'كلمة السر المؤقتة لازم تكون ١٠ حروف على الأقل.';
    if (!businessName.trim()) errors.businessName = 'اكتب اسم النشاط.';
    if (!industrySlug) errors.industrySlug = 'اختر القطاع.';
    setLocal(errors); if (Object.keys(errors).length) return;
    const body = { name: name.trim(), identifier: identifier.trim(), temporaryPassword, businessName: businessName.trim(), industrySlug };
    setBusy(true); setError(null); setResult(null);
    try {
      const r = await intent('operator:POST /admin/accounts', body, (key) => httpApi.createAdminAccount(body, key));
      setResult(r.data);
      setName(''); setIdentifier(''); setTemporaryPassword(''); setBusinessName(''); setIndustrySlug('');
    } catch (err) { setError(err); } finally { setBusy(false); }
  }
  const errors = { ...local, ...fieldErrors(error) };
  return <div className="max-w-[640px]">
    <p className="mb-6 leading-8 text-muted">اعمل حساب مورّد ونشاطه في خطوة واحدة، مثلًا لعميل بيبدأ معاك في مكالمة.</p>
    {result && <div role="status" className="mb-6 rounded-xl border border-primary bg-primary-soft/40 p-6">
      <h3 className="flex items-center gap-2 text-xl font-bold"><CheckCircle2 className="text-primary" />اتعمل الحساب والنشاط</h3>
      <dl className="mt-4 space-y-2">
        <div className="flex justify-between gap-4"><dt className="text-muted">المورّد</dt><dd className="font-bold">{result.name}</dd></div>
        <div className="flex justify-between gap-4"><dt className="text-muted">معرّف الدخول</dt><dd className="break-all font-bold">{result.identifier}</dd></div>
        <div className="flex justify-between gap-4"><dt className="text-muted">النشاط</dt><dd className="font-bold">{result.business.name}</dd></div>
        <div className="flex justify-between gap-4"><dt className="text-muted">الاشتراك</dt>
          <dd className="font-bold">{subscriptionLabel[result.subscription.state] ?? result.subscription.state} حتى {formatDate(result.subscription.end)}</dd></div>
      </dl>
      <p className="mt-4 leading-8">سلّم كلمة السر المؤقتة للمورّد <strong>خارج النظام</strong>، وهيتطلب منه يغيّرها أول ما يدخل قبل ما يشتغل على النشاط.</p>
    </div>}
    <form onSubmit={submit} className="space-y-5 rounded-xl border border-line bg-white p-6" noValidate>
      <Field label="اسم المورّد" error={errors.name}><TextInput value={name} onChange={(e) => setName(e.target.value)} maxLength={240} /></Field>
      <Field label="البريد الإلكتروني أو رقم الموبايل" error={errors.identifier} hint="ده معرّف دخوله.">
        <TextInput value={identifier} onChange={(e) => setIdentifier(e.target.value)} maxLength={240} /></Field>
      <Field label="كلمة سر مؤقتة" error={errors.temporaryPassword}
        hint="١٠ حروف على الأقل. تُسلّم للمورّد خارج النظام، وهيغيّرها بنفسه أول دخول.">
        <TextInput type="password" value={temporaryPassword} onChange={(e) => setTemporaryPassword(e.target.value)} autoComplete="new-password" /></Field>
      <Field label="اسم النشاط" error={errors.businessName}><TextInput value={businessName} onChange={(e) => setBusinessName(e.target.value)} maxLength={240} /></Field>
      <IndustrySelect value={industrySlug} onChange={setIndustrySlug} error={errors.industrySlug} />
      <FormError error={error} />
      <Button type="submit" className="w-full" disabled={busy}>{busy ? <SpinnerLabel>جارٍ التحقق…</SpinnerLabel> : 'إنشاء الحساب والنشاط'}</Button>
    </form>
  </div>;
}

/* ---------------- Users ---------------- */

function Users() {
  const [search, setSearch] = useState(''); const term = useDebounced(search);
  const [target, setTarget] = useState<UserSummary | null>(null);
  const list = useList<UserSummary>(
    (cursor) => httpApi.getAdminUsers({ limit: 25, ...(term ? { search: term } : {}), ...(cursor ? { cursor } : {}) }),
    `users:${term}`,
  );
  return <>
    <SearchBox label="ابحث بالاسم أو معرّف الدخول" value={search} onChange={setSearch} />
    <ListStates list={list} empty={term ? 'مفيش مستخدم مطابق للبحث ده.' : 'لسه مفيش مستخدمين.'}>
      {(rows) => <section className="overflow-hidden rounded-xl border border-line bg-white">
        {rows.map((u) => <article key={u.id} className="grid gap-3 border-b border-line p-5 last:border-0 lg:grid-cols-[1.3fr_1.4fr_1fr_auto] lg:items-center lg:gap-5">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-lg font-bold">{u.name || u.code}</h3>
              <Badge tone={u.active ? 'ok' : 'bad'}>{u.active ? 'مفعّل' : 'موقوف'}</Badge>
              {u.mustChangePassword && <Badge tone="warn">كلمة سر مؤقتة</Badge>}
            </div>
            <p className="mt-1 text-sm text-muted"><span dir="ltr">{u.code}</span> · {u.maskedContact}</p>
          </div>
          <p className="text-sm leading-7">
            {u.memberships.length === 0 ? <span className="text-muted">من غير نشاط</span>
              : u.memberships.map((m) => `${m.businessName} (${roleLabel(m.role)}${m.active ? '' : '، عضوية موقوفة'})`).join(' · ')}
          </p>
          <p className="text-sm text-muted">{u.lastLogin ? `آخر دخول ${formatDateTime(u.lastLogin)}` : 'لسه ما دخلش'}</p>
          {can('user.manage') && <Button variant={u.active ? 'danger' : 'outline'} onClick={() => setTarget(u)}>
            {u.active ? 'إيقاف الحساب' : 'تفعيل الحساب'}</Button>}
        </article>)}
      </section>}
    </ListStates>
    {target && <ReasonDialog
      title={target.active ? 'إيقاف حساب المورّد' : 'تفعيل حساب المورّد'}
      subtitle={`${target.name || target.code} · ${target.maskedContact}`}
      confirmLabel={target.active ? 'تأكيد الإيقاف' : 'تفعيل الحساب'}
      danger={target.active}
      identity={`operator:user-status:${target.id}:${target.active ? 'off' : 'on'}`}
      action={(reason, key) => httpApi.setAdminUserStatus(target.id, { active: !target.active, reason }, key)}
      close={() => setTarget(null)} done={list.reload} />}
  </>;
}

/* ---------------- Businesses ---------------- */

function Businesses() {
  const [search, setSearch] = useState(''); const term = useDebounced(search);
  const [target, setTarget] = useState<AdminBusiness | null>(null);
  const list = useList<AdminBusiness>(
    (cursor) => httpApi.getAdminBusinesses({ limit: 25, ...(term ? { search: term } : {}), ...(cursor ? { cursor } : {}) }),
    `businesses:${term}`,
  );
  return <>
    <SearchBox label="ابحث باسم النشاط" value={search} onChange={setSearch} />
    <ListStates list={list} empty={term ? 'مفيش نشاط مطابق للبحث ده.' : 'لسه مفيش أنشطة.'}>
      {(rows) => <section className="overflow-hidden rounded-xl border border-line bg-white">
        {rows.map((b) => <article key={b.id} className="grid gap-3 border-b border-line p-5 last:border-0 lg:grid-cols-[1.3fr_1fr_1.2fr_auto] lg:items-center lg:gap-5">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-lg font-bold">{b.name}</h3>
              <Badge tone={b.status === 'suspended' ? 'bad' : 'ok'}>{b.status === 'suspended' ? 'موقوف' : 'شغّال'}</Badge>
            </div>
            <p className="mt-1 text-sm text-muted"><span dir="ltr">{b.code}</span>{b.ownerMasked ? ` · المالك ${b.ownerMasked}` : ''}</p>
          </div>
          <p className="text-sm"><span className="text-muted">القطاع: </span><span dir="ltr">{b.industrySlug}</span></p>
          <p className="text-sm text-muted">{b.subscription
            ? `الاشتراك ${subscriptionLabel[b.subscription.state] ?? b.subscription.state} حتى ${formatDate(b.subscription.end)}`
            : 'من غير اشتراك ظاهر'}</p>
          {can('org.manage') && <Button variant={b.status === 'suspended' ? 'outline' : 'danger'} onClick={() => setTarget(b)}>
            {b.status === 'suspended' ? 'استعادة النشاط' : 'إيقاف النشاط'}</Button>}
        </article>)}
      </section>}
    </ListStates>
    {target && <ReasonDialog
      title={target.status === 'suspended' ? 'استعادة النشاط' : 'إيقاف النشاط'}
      subtitle={target.name}
      confirmLabel={target.status === 'suspended' ? 'استعادة النشاط' : 'تأكيد الإيقاف'}
      danger={target.status !== 'suspended'}
      identity={`operator:business:${target.id}:${target.version}:${target.status === 'suspended' ? 'restore' : 'suspend'}`}
      action={(reason, key) => target.status === 'suspended'
        ? httpApi.restoreAdminBusiness(target.id, { version: target.version, reason }, key)
        : httpApi.suspendAdminBusiness(target.id, { version: target.version, reason }, key)}
      close={() => setTarget(null)} done={list.reload} />}
  </>;
}

/* ---------------- Subscriptions ---------------- */

function AdjustDialog({ row, businessName, close, done }: {
  row: AdminSubscription; businessName: string; close: () => void; done: () => Promise<void>;
}) {
  const [state, setState] = useState<SubscriptionState>(row.state);
  const [end, setEnd] = useState(/^\d{4}-\d{2}-\d{2}/.test(row.end) ? row.end.slice(0, 10) : '');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false); const [error, setError] = useState<unknown>(null);
  const [local, setLocal] = useState<Record<string, string>>({}); const intent = useIntent();
  async function submit(e: FormEvent) {
    e.preventDefault();
    const errors: Record<string, string> = {};
    if (!/^\d{4}-\d{2}-\d{2}$/.test(end)) errors.end = 'اختر تاريخ انتهاء صحيح.';
    if (!reason.trim()) errors.reason = 'اكتب سبب التعديل.';
    setLocal(errors); if (Object.keys(errors).length) return;
    const body = { version: row.version, state, end, reason: reason.trim() };
    setBusy(true); setError(null);
    try {
      await intent(`operator:subscription-adjust:${row.id}:${row.version}`, body, (key) => httpApi.adjustAdminSubscription(row.id, body, key));
      close(); await done();
    } catch (err) { setError(err); } finally { setBusy(false); }
  }
  const errors = { ...local, ...fieldErrors(error) };
  return <ResponsiveDialog busy={busy} title="تعديل الاشتراك" subtitle={businessName} onClose={close}>
    <form onSubmit={submit} className="space-y-5" noValidate>
      <Field label="حالة الاشتراك" error={errors.state}>
        <Select value={state} onChange={(e) => setState(e.target.value as SubscriptionState)}>
          {(Object.keys(subscriptionLabel) as SubscriptionState[]).map((s) => <option key={s} value={s}>{subscriptionLabel[s]}</option>)}
        </Select>
      </Field>
      <Field label="تاريخ الانتهاء" error={errors.end}>
        <TextInput type="date" value={end} onChange={(e) => setEnd(e.target.value)} />
      </Field>
      <Field label="السبب" error={errors.reason} hint="مطلوب مع التعديل، فاكتبه بوضوح.">
        <TextArea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={4000} />
      </Field>
      <FormError error={error} />
      <div className="flex flex-col gap-2 sm:items-center">
        <Button type="submit" disabled={busy} className="w-full sm:w-auto">{busy ? <SpinnerLabel>جارٍ التحقق…</SpinnerLabel> : 'حفظ التعديل'}</Button>
        <Button type="button" variant="ghost" disabled={busy} onClick={close}>إلغاء</Button>
      </div>
    </form>
  </ResponsiveDialog>;
}

function Subscriptions() {
  const [state, setState] = useState<SubscriptionState | ''>('');
  const [target, setTarget] = useState<AdminSubscription | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const list = useList<AdminSubscription>(
    (cursor) => httpApi.getAdminSubscriptions({ limit: 25, ...(state ? { state } : {}), ...(cursor ? { cursor } : {}) }),
    `subscriptions:${state}`,
  );
  useEffect(() => {
    if (!can('org.read')) return;
    let cancelled = false;
    // Subscription rows carry tenantId only, so page through businesses for names.
    (async () => {
      const map: Record<string, string> = {};
      let cursor: string | undefined;
      do {
        const r = await httpApi.getAdminBusinesses({ limit: 100, ...(cursor ? { cursor } : {}) });
        r.data.forEach((b) => { map[b.id] = b.name; });
        cursor = r.meta.nextCursor ?? undefined;
      } while (cursor && !cancelled);
      if (!cancelled) setNames(map);
    })().catch(() => { /* names are a display aid only; rows still show their tenant code */ });
    return () => { cancelled = true; };
  }, []);
  const nameOf = (row: AdminSubscription) => row.businessName || names[row.tenantId] || `نشاط ${row.tenantId.slice(0, 8).toUpperCase()}`;
  return <>
    <div className="mb-5 max-w-xs">
      <Field label="حالة الاشتراك">
        <Select value={state} onChange={(e) => setState(e.target.value as SubscriptionState | '')}>
          <option value="">كل الحالات</option>
          {(Object.keys(subscriptionLabel) as SubscriptionState[]).map((s) => <option key={s} value={s}>{subscriptionLabel[s]}</option>)}
        </Select>
      </Field>
    </div>
    <ListStates list={list} empty="مفيش اشتراكات في الحالة دي.">
      {(rows) => <section className="overflow-hidden rounded-xl border border-line bg-white">
        {rows.map((row) => <article key={row.id} className="grid gap-3 border-b border-line p-5 last:border-0 lg:grid-cols-[1.3fr_1fr_1.3fr_auto] lg:items-center lg:gap-5">
          <h3 className="text-lg font-bold">{nameOf(row)}</h3>
          <Badge tone={row.state === 'active' ? 'ok' : row.state === 'trial' ? 'plain' : 'bad'}>{subscriptionLabel[row.state] ?? row.state}</Badge>
          <p className="text-sm text-muted">من {formatDate(row.start)} حتى {formatDate(row.end)}</p>
          {can('subscription.manage') && <Button variant="outline" onClick={() => setTarget(row)}>تعديل الاشتراك</Button>}
        </article>)}
      </section>}
    </ListStates>
    {target && <AdjustDialog row={target} businessName={nameOf(target)} close={() => setTarget(null)} done={list.reload} />}
  </>;
}

/* ---------------- /admin ---------------- */

export default function AdminSitePage() {
  const tabs = [
    ...(can('overview.read') ? [{ id: 'overview', label: 'نظرة عامة' }] : []),
    ...(can('user.manage') ? [{ id: 'create', label: 'حساب مورّد جديد' }] : []),
    ...(can('user.read') ? [{ id: 'users', label: 'المستخدمين' }] : []),
    ...(can('org.read') ? [{ id: 'businesses', label: 'الأنشطة' }] : []),
    ...(can('subscription.read') ? [{ id: 'subscriptions', label: 'الاشتراكات' }] : []),
  ];
  const [tab, setTab] = useState(tabs[0]?.id ?? '');
  const active = tabs.some((t) => t.id === tab) ? tab : tabs[0]?.id;
  return <AdminShell>
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-3xl font-bold">إدارة الموقع</h1>
        <p className="mt-2 text-muted">حسابات المورّدين وأنشطتهم واشتراكاتهم، ومراجعة مدفوعاتهم.</p>
      </div>
      {can('review.read') && <Link to="/admin/payments"
        className="inline-flex min-h-12 items-center gap-2 rounded-lg border border-primary bg-white px-5 font-semibold text-primary-dark hover:bg-primary-soft/40">
        <ReceiptText size={19} />مراجعة المدفوعات</Link>}
    </div>
    {apiMode === 'mock' && <p className="mb-6 rounded-xl border border-warning/40 bg-warning-soft/50 p-4 font-medium">
      الوضع التجريبي بيغطي النظرة العامة ومراجعة المدفوعات ببيانات مختلقة بس؛ إدارة الحسابات والأنشطة والاشتراكات محتاجة السيرفر الحقيقي.</p>}
    {tabs.length === 0
      ? <div className="rounded-xl border border-line bg-white p-10 text-center text-lg text-muted">صلاحيات جلستك مش بتغطي أي قسم هنا. كلّم مالك المنصة.</div>
      : <>
        <div className="mb-7 flex gap-2 overflow-x-auto pb-2" aria-label="أقسام إدارة الموقع">
          {tabs.map((t) => <button key={t.id} aria-pressed={active === t.id} onClick={() => setTab(t.id)}
            className={`min-h-12 shrink-0 rounded-lg border px-5 font-semibold ${active === t.id ? 'border-primary bg-primary text-white' : 'border-line bg-white'}`}>{t.label}</button>)}
        </div>
        {active === 'overview' && <AdminOverviewContent />}
        {active === 'create' && <CreateAccount />}
        {active === 'users' && <Users />}
        {active === 'businesses' && <Businesses />}
        {active === 'subscriptions' && <Subscriptions />}
      </>}
  </AdminShell>;
}
