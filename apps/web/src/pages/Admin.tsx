import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, NavLink, useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, ArrowRight, CheckCircle2, Clock3, ExternalLink, LayoutDashboard, LogOut, ReceiptText, ShieldCheck } from 'lucide-react';
import { api, apiMode, httpApi, session } from '../api';
import { ApiError, type Approved, type Overview, type PaymentChannel, type PaymentStatus, type Review, type ReviewRow } from '../api/types';
import { Button, ErrorState, Field, FormError, Loading, Select, SpinnerLabel, TextArea, TextInput, fieldErrors } from '../components/ui';
import { formatDate, formatDateTime, formatMoney, formatQuantity, parseMoney, relativeArabic } from '../lib/numbers';
import { useIntent } from '../lib/intent';

export const statusLabel: Record<PaymentStatus, string> = { pending: 'قيد المراجعة', correction: 'محتاج تصحيح', approved: 'معتمد', rejected: 'مرفوض' };
export const channelLabel: Record<PaymentChannel, string> = { instapay: 'إنستاباي', wallet: 'محفظة إلكترونية' };
const reviewerLabel = (r: ReviewRow) => !r.reviewerId ? 'غير معين' : r.reviewerId === session.operatorId ? 'معيّن لي' : 'معيّن لمراجع آخر';

export function AdminShell({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const [loggingOut, setLoggingOut] = useState(false);
  const can = (permission: string) => session.operatorPermissions.includes(permission);
  const nav = [
    ['/admin', 'إدارة الموقع', LayoutDashboard],
    ...(can('review.read') ? [['/admin/payments', 'طلبات الدفع', ReceiptText] as const] : []),
  ] as const;
  async function logout() {
    setLoggingOut(true);
    try { await httpApi.adminLogout(); } catch { /* local operator session is cleared either way */ }
    navigate('/admin/login', { replace: true });
  }
  return <div className="min-h-dvh bg-admin lg:grid lg:grid-cols-[280px_1fr]">
    <aside className="border-b border-line bg-white lg:min-h-dvh lg:border-b-0 lg:border-e">
      <div className="flex items-center justify-between p-5"><div><p dir="ltr" className="text-start font-bold text-primary">Vendora</p><p className="font-bold">إدارة المنصة</p></div><span className="inline-flex items-center gap-1 rounded-lg bg-admin px-3 py-2 text-sm"><ShieldCheck size={17} />{{ owner: 'مالك المنصة', reviewer: 'مراجع', support: 'دعم' }[session.operatorRole] || session.operatorRole || 'مشغّل النظام'}</span></div>
      <nav aria-label="إدارة المنصة" className="flex gap-2 overflow-x-auto px-4 pb-4 lg:flex-col">
        {nav.map(([to, label, Icon]) => <NavLink key={to} end={to === '/admin'} to={to} className={({ isActive }) => `flex min-h-12 shrink-0 items-center gap-3 rounded-lg px-4 font-semibold ${isActive ? 'bg-primary-soft/60 text-primary-dark' : 'hover:bg-admin'}`}><Icon size={20} />{label}</NavLink>)}
        {apiMode === 'mock'
          ? <Link to="/app/products" className="flex min-h-12 shrink-0 items-center px-4 text-muted">أصناف المورّد</Link>
          : <button disabled={loggingOut} onClick={() => void logout()} className="flex min-h-12 shrink-0 items-center gap-3 rounded-lg px-4 font-semibold text-danger hover:bg-danger-soft/40"><LogOut size={20} />{loggingOut ? 'جارٍ الخروج…' : 'خروج المشغّل'}</button>}
      </nav>
      <p className="hidden px-5 pb-5 text-xs leading-6 text-muted lg:block">إخفاء الإجراءات هنا حسب صلاحيتك للتنظيم بس؛ الحماية الفعلية على السيرفر.</p>
    </aside>
    <main className="mx-auto w-full max-w-[1200px] p-4 sm:p-8">{children}</main>
  </div>;
}
function Badge({ status }: { status: PaymentStatus }) {
  const c = status === 'approved' ? 'bg-primary-soft text-primary-dark' : status === 'rejected' ? 'bg-danger-soft text-danger' : status === 'correction' ? 'bg-warning-soft text-warning' : 'bg-admin text-ink';
  return <span className={`inline-flex whitespace-nowrap rounded-md px-3 py-1 text-sm font-semibold ${c}`}>{statusLabel[status]}</span>;
}
function Duplicate() { return <p className="mt-2 flex items-center gap-2 rounded-lg bg-danger-soft/60 p-3 font-semibold text-danger"><AlertTriangle size={19} />تنبيه: مرجع مكرر</p>; }

export function AdminOverviewContent() {
  const today = new Date(); const start = new Date(today); start.setDate(today.getDate() - 30);
  const iso = (d: Date) => new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Cairo',year:'numeric',month:'2-digit',day:'2-digit'}).format(d);
  const from = iso(start); const to = iso(today); // API overview is a current snapshot; from/to kept for contract compatibility
  const [data, setData] = useState<Overview | null>(null); const [error, setError] = useState<unknown>(null); const [loading, setLoading] = useState(true);
  const seq = useRef(0);
  const load = useCallback(async () => { if (!from || !to || from > to) { setError(new Error('اختر فترة صحيحة.')); setLoading(false); return; } const n=++seq.current; setLoading(true); try { const r=await api.getAdminOverview(from,to); if(n===seq.current){setData(r.data);setError(null);} } catch(e){ if(n===seq.current)setError(e); } finally { if(n===seq.current)setLoading(false); } }, [from,to]);
  useEffect(() => { void load(); }, [load]);
  return <>
    <div className="mb-7 flex flex-wrap items-end justify-between gap-5"><div><h2 className="text-2xl font-bold">محتاج قرارك النهارده</h2><p className="mt-2 text-muted">متابعة طلبات الاشتراك والتحويلات المعلقة</p></div>
</div>
    {error !== null && data && <div className="mb-5"><ErrorState error={error} retry={() => void load()} /></div>}{loading && data && <p role="status" className="mb-4 text-muted">جارٍ التحديث…</p>}{loading && !data ? <Loading /> : error !== null && !data ? <ErrorState error={error} retry={() => void load()} /> : data && <>
      <section className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        {[['اشتراك نشط', data.activePaid], ['أنشطة قيد التجربة', data.trials], ['تحويلات للمراجعة', data.pending], ['قرب الانتهاء', data.expiring], ['تذاكر دعم مفتوحة', data.openTickets]].map(([label, value]) =>
          <div key={label} className="rounded-xl border border-line bg-white p-5"><p className="text-muted">{label}</p><p className="tabular mt-2 text-4xl font-bold">{formatQuantity(value as number)}</p></div>)}
      </section>
      <section className="mt-7 rounded-xl border border-line bg-white">
        <div className="flex items-center justify-between border-b border-line p-5"><h2 className="text-xl font-bold">تحويلات بانتظار المراجعة</h2><Link className="font-semibold text-primary" to="/admin/payments">كل الطلبات</Link></div>
        {data.queue.length === 0 ? <p className="p-8 text-center text-lg text-muted">لا توجد تحويلات معلقة حاليًا.</p> : data.queue.map((r) => <article key={r.request.id} className="grid gap-3 border-b border-line p-5 last:border-0 md:grid-cols-[1.4fr_1fr_1fr_1fr_auto] md:items-center">
          <div><h3 className="font-bold">{r.businessName}</h3><p dir="ltr" className="text-end text-sm text-muted md:text-start">{r.request.code}</p>{r.duplicate && <Duplicate />}</div>
          <p><span className="text-muted md:hidden">الباقة: </span>{r.request.planName}</p><p className="tabular font-bold"><span className="text-sm font-normal text-muted md:hidden">المبلغ: </span>{formatMoney(r.request.amount)}</p><p className="flex items-center gap-1 text-muted"><Clock3 size={17} />{relativeArabic(r.request.submittedAt)}</p>
          <Link to={`/admin/payments/${r.request.id}`} className="inline-flex min-h-12 items-center justify-center rounded-lg border border-primary bg-primary px-5 font-semibold text-white">مراجعة</Link>
        </article>)}
      </section>
    </>}
  </>;
}

export function AdminPaymentsPage() {
  const [status, setStatus] = useState<PaymentStatus | ''>('pending'); const [channel, setChannel] = useState<PaymentChannel | ''>('');
  const [order, setOrder] = useState<'oldest' | 'newest'>('oldest'); const [rows, setRows] = useState<ReviewRow[]>([]);
  const [cursor, setCursor] = useState<string | null>(null); const [loading, setLoading] = useState(true); const [loadingMore, setLoadingMore] = useState(false); const [error, setError] = useState<unknown>(null); const seq = useRef(0);
  const query = useCallback((c?: string) => ({ ...(status ? { status } : {}), ...(channel ? { channel } : {}), order, limit: 25, ...(c ? { cursor: c } : {}) }), [status, channel, order]);
  const load = useCallback(async () => { const n=++seq.current; setCursor(null); setLoading(true); try { const r=await api.getAdminPayments(query()); if(n===seq.current){setRows(r.data);setCursor(r.meta.nextCursor??null);setError(null);} } catch(e){if(n===seq.current)setError(e);} finally{if(n===seq.current)setLoading(false);} }, [query]);
  useEffect(() => { void load(); }, [load]);
  async function more() { if (!cursor || loading || loadingMore) return; const n=seq.current; setLoadingMore(true); try { const r=await api.getAdminPayments(query(cursor)); if(n===seq.current){setRows(x=>[...x,...r.data.filter(y=>!x.some(z=>z.request.id===y.request.id))]);setCursor(r.meta.nextCursor??null);} } catch(e){if(n===seq.current)setError(e);} finally{setLoadingMore(false);} }
  return <AdminShell>
    <h1 className="text-3xl font-bold">طلبات الدفع</h1><p className="mt-2 text-muted">مراجعة طلبات إنستاباي والمحافظ الإلكترونية</p>
    <div className="my-6 flex gap-2 overflow-x-auto pb-2" aria-label="حالة الطلب">
      {([['', 'الكل'], ['pending', 'قيد المراجعة'], ['approved', 'معتمد'], ['correction', 'محتاج تصحيح'], ['rejected', 'مرفوض']] as const).map(([value, label]) =>
        <button key={value} aria-pressed={status === value} onClick={() => setStatus(value)} className={`min-h-12 shrink-0 rounded-lg border px-5 font-semibold ${status === value ? 'border-primary bg-primary text-white' : 'border-line bg-white'}`}>{label}</button>)}
    </div>
    <div className="mb-6 grid gap-4 sm:grid-cols-2 sm:max-w-xl">
      <Field label="قناة الدفع"><Select value={channel} onChange={(e) => setChannel(e.target.value as PaymentChannel | '')}><option value="">كل القنوات</option><option value="instapay">إنستاباي</option><option value="wallet">محفظة إلكترونية</option></Select></Field>
      <Field label="الترتيب"><Select value={order} onChange={(e) => setOrder(e.target.value as 'oldest' | 'newest')}><option value="oldest">الأقدم أولًا</option><option value="newest">الأحدث أولًا</option></Select></Field>
    </div>
    {loading ? <Loading /> : error !== null ? <ErrorState error={error} retry={() => void load()} /> : rows.length === 0 ? <div className="rounded-xl border border-line bg-white p-10 text-center text-lg text-muted">لا توجد طلبات في هذه الحالة حاليًا.</div>
      : <section className="overflow-hidden rounded-xl border border-line bg-white">
        <div className="hidden grid-cols-[1.5fr_1fr_1fr_1fr_1.2fr_auto] gap-4 border-b border-line bg-admin px-5 py-4 font-medium lg:grid"><span>الطلب والنشاط</span><span>المبلغ</span><span>القناة</span><span>المراجع</span><span>التاريخ</span><span /></div>
        {rows.map((r) => <article key={r.request.id} className="grid gap-3 border-b border-line p-5 last:border-0 lg:grid-cols-[1.5fr_1fr_1fr_1fr_1.2fr_auto] lg:items-center lg:gap-4">
          <div><div className="flex flex-wrap items-center gap-2"><span dir="ltr" className="font-bold">{r.request.code}</span><Badge status={r.request.status} /></div><h2 className="mt-1 font-bold">{r.businessName}</h2><p className="text-sm text-muted">باقة {r.request.planName}</p>{r.duplicate && <Duplicate />}{r.request.reason && <p className="mt-2 text-sm text-muted">{r.request.reason}</p>}</div>
          <p className="tabular text-lg font-bold"><span className="text-sm font-normal text-muted lg:hidden">المبلغ: </span>{formatMoney(r.request.amount)}</p><p><span className="text-muted lg:hidden">القناة: </span>{channelLabel[r.channel]}</p><p><span className="text-muted lg:hidden">المراجع: </span>{reviewerLabel(r)}</p><p className="text-sm text-muted"><span className="lg:hidden">التاريخ: </span>{formatDateTime(r.request.submittedAt)}</p>
          <Link to={`/admin/payments/${r.request.id}`} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg border border-primary bg-white px-5 font-semibold text-primary-dark">فتح الطلب <ExternalLink size={18} /></Link>
        </article>)}
      </section>}
    {cursor && <div className="mt-6 text-center"><Button variant="outline" disabled={loadingMore} onClick={() => void more()}>{loadingMore ? 'جارٍ التحميل…' : 'عرض المزيد'}</Button></div>}
  </AdminShell>;
}

export function AdminPaymentReviewPage() { const { id = '' } = useParams(); return <PaymentReview key={id} id={id} />; }
function PaymentReview({ id }: { id: string }) { const navigate = useNavigate();
  const [review, setReview] = useState<Review | null>(null); const [approved, setApproved] = useState<Approved | null>(null);
  const [error, setError] = useState<unknown>(null); const [actionError, setActionError] = useState<unknown>(null); const [loading, setLoading] = useState(true); const [busy, setBusy] = useState('');
  const [proof, setProof] = useState<{url:string;expiresAt:string}|null>(null); const [entryRef, setEntryRef] = useState(''); const [amount, setAmount] = useState(''); const [receivedAt, setReceivedAt] = useState(''); const [attested, setAttested] = useState(false);
  const [decision, setDecision] = useState<'correction' | 'reject' | ''>(''); const [reason, setReason] = useState(''); const [note, setNote] = useState('');
  const assignIntent = useIntent(); const matchIntent = useIntent(); const approveIntent = useIntent(); const decisionIntent = useIntent();
  const load = useCallback(async () => { setLoading(true); try { setReview((await api.getAdminPaymentsId(id)).data); setError(null); } catch (e) { setError(e); } finally { setLoading(false); } }, [id]);
  useEffect(() => { void load(); }, [load]);
  async function act(name: string, fn: () => Promise<void>) {
    setBusy(name); setActionError(null);
    try { await fn(); } catch (e) { setActionError(e); if (e instanceof ApiError && e.status === 409 && !['REQUEST_IN_PROGRESS','IDEMPOTENCY_CONFLICT'].includes(e.code)) await load(); }
    finally { setBusy(''); }
  }
  if (loading && !review) return <AdminShell><Loading /></AdminShell>;
  if (!review) return <AdminShell><ErrorState error={error} retry={() => void load()} /></AdminShell>;
  const r = review.row; const canDecide = session.operatorPermissions.includes('review.decide');
  const errors = fieldErrors(actionError);
  async function submitMatch(e: FormEvent) {
    e.preventDefault(); const parsed = parseMoney(amount);
    if (!entryRef.trim() || !parsed || !receivedAt || !attested) { setActionError(new Error('كمّل مرجع قيد الاستلام والمبلغ والتاريخ، وأكّد المطابقة المستقلة.')); return; }
    const body = { version: r.request.version, receivingEntryRef: entryRef.trim(), amount: parsed, receivedAt: new Date(receivedAt).toISOString() };
    await act('match', async () => setReview((await matchIntent(`operator:match:${id}`, body, (key) => api.postAdminPaymentsIdMatch(id, body, key))).data));
  }
  async function submitDecision(e: FormEvent) {
    e.preventDefault(); if (!decision) return;
    const body = { version: r.request.version, customerReason: reason.trim(), ...(note.trim() ? { internalNote: note.trim() } : {}) };
    await act(decision, async () => {
      const result = await decisionIntent(`operator:${decision}:${id}`, body, (key) => decision === 'correction' ? api.postAdminPaymentsIdRequestCorrection(id, body, key) : api.postAdminPaymentsIdReject(id, body, key));
      setReview(result.data); setDecision('');
    });
  }
  return <AdminShell>
    <button onClick={() => navigate('/admin/payments')} className="mb-5 inline-flex min-h-12 items-center gap-2 font-semibold text-primary"><ArrowRight />العودة لطلبات الدفع</button>
    <div className="mb-7 flex flex-wrap items-center gap-3"><h1 className="text-3xl font-bold">مراجعة التحويل</h1><span dir="ltr" className="rounded-md border border-line bg-white px-3 py-1 font-bold">{r.request.code}</span><Badge status={r.request.status} /></div>
    <p className="mb-6 text-lg">{r.businessName} • باقة {r.request.planName}</p>
    {r.duplicate && <div className="mb-5"><Duplicate /></div>}
    <FormError error={actionError} />
    {approved && <div className="my-5 rounded-xl border border-primary bg-primary-soft/40 p-6"><h2 className="flex items-center gap-2 text-xl font-bold"><CheckCircle2 className="text-primary" />تم تفعيل الاشتراك</h2><p className="mt-2">ينتهي في {formatDate(approved.subscription.end)}.</p><p className="mt-1 text-sm text-muted">مرجع التدقيق: <span dir="ltr">{approved.auditId}</span></p></div>}
    <div className="mt-5 grid items-start gap-6 lg:grid-cols-2">
      <section className="rounded-xl border border-line bg-white p-6">
        <h2 className="mb-5 text-xl font-bold">مقارنة بيانات التحويل</h2>
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-lg bg-admin p-4"><p className="text-sm text-muted">المبلغ المتوقع</p><p className="tabular mt-1 text-2xl font-bold">{formatMoney(review.expected)}</p></div>
          <div className="rounded-lg bg-admin p-4"><p className="text-sm text-muted">المبلغ المرسل</p><p className={`tabular mt-1 text-2xl font-bold ${review.expected === r.request.amount ? 'text-primary-dark' : 'text-danger'}`}>{formatMoney(r.request.amount)}</p></div>
        </div>
        {review.expected !== r.request.amount && <p className="mt-3 font-semibold text-danger">المبلغ المرسل مختلف عن المتوقع.</p>}
        <dl className="mt-5 divide-y divide-line">
          {[['تاريخ التحويل', formatDateTime(review.paidAt)], ['تاريخ الإرسال', formatDateTime(r.request.submittedAt)], ['قناة الدفع', channelLabel[r.channel]], ['مرجع الإثبات', review.maskedReference], ['المراجع', reviewerLabel(r)], ['حالة مطابقة قيد الاستلام', review.matched ? 'تمت المطابقة' : 'لم تتم بعد']].map(([k, v]) => <div key={k} className="flex justify-between gap-5 py-4"><dt className="text-muted">{k}</dt><dd className="text-end font-semibold">{v}</dd></div>)}
        </dl>
        <div className="mt-5 flex flex-wrap gap-3">
          <Button variant="outline" disabled={busy === 'proof'} onClick={() => void act('proof', async () => setProof((await api.getAdminPaymentsIdProof(id)).data))}>معاينة الإيصال</Button>
          {proof && new Date(proof.expiresAt).getTime() > Date.now() && /^(https:|\/api\/|data:image\/)/.test(proof.url) && <a className="inline-flex min-h-12 items-center gap-2 font-semibold text-primary" href={proof.url} target="_blank" rel="noreferrer">فتح الإيصال <ExternalLink size={18} /></a>}
        </div>
        {review.start && review.end && <div className="mt-7 border-t border-line pt-5"><h3 className="mb-3 font-bold">فترة التجديد</h3><div className="grid grid-cols-2 gap-3"><div className="rounded-lg bg-admin p-4"><p className="text-sm text-muted">بداية الفترة</p><p className="font-bold">{formatDate(review.start)}</p></div><div className="rounded-lg bg-primary-soft/50 p-4"><p className="text-sm text-muted">نهاية الفترة</p><p className="font-bold">{formatDate(review.end)}</p></div></div></div>}
        {review.internalNotes.length > 0 && <div className="mt-7 border-t border-line pt-5"><h3 className="mb-3 font-bold">ملاحظات داخلية</h3><ul className="space-y-2">{review.internalNotes.map((n, i) => <li key={i} className="rounded-lg bg-admin p-3">{n}</li>)}</ul></div>}
        {r.request.reason && <p className="mt-6 rounded-lg bg-warning-soft/50 p-4"><strong>السبب الظاهر للعميل:</strong> {r.request.reason}</p>}
      </section>

      <section className="space-y-6">
        {r.request.status !== 'pending' || approved ? <div className="rounded-xl border border-line bg-white p-6 text-lg">هذا الطلب للقراءة فقط في حالته الحالية.</div>
        : !canDecide ? <div className="rounded-xl border border-line bg-white p-6">صلاحيتك تسمح بالقراءة فقط.</div>
        : <>
          {session.operatorId && r.reviewerId !== session.operatorId && <div className="rounded-xl border border-line bg-white p-6"><h2 className="mb-4 text-xl font-bold">التعيين</h2>
            <Button variant="outline" disabled={!!busy} onClick={() => void act('assign', async () => { const body = { version: r.request.version, reviewerId: session.operatorId }; setReview((await assignIntent(`operator:assign:${id}`, body, (key) => api.postAdminPaymentsIdAssign(id, body, key))).data); })}>عيّن الطلب لي</Button></div>}
          {!review.matched && <form onSubmit={submitMatch} className="space-y-5 rounded-xl border border-line bg-white p-6" noValidate>
            <h2 className="text-xl font-bold">مطابقة قيد الاستلام</h2>
            <p className="rounded-lg bg-admin p-4 text-sm">الإيصال وحده ليس إثباتًا كافيًا. تحقق يدويًا من وصول المبلغ في كشف حساب الاستقبال.</p>
            <Field label="مرجع قيد الاستلام" error={errors.receivingEntryRef}><TextInput dir="ltr" className="text-end" value={entryRef} onChange={(e) => setEntryRef(e.target.value)} /></Field>
            <Field label="المبلغ المستلم فعليًا" error={errors.amount}><TextInput inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
            <Field label="تاريخ ووقت الاستلام" error={errors.receivedAt}><TextInput type="datetime-local" value={receivedAt} onChange={(e) => setReceivedAt(e.target.value)} /></Field>
            <label className="flex min-h-12 cursor-pointer items-start gap-3 rounded-lg border border-line p-4"><input type="checkbox" className="mt-1 size-5 accent-[#0f766e]" checked={attested} onChange={(e) => setAttested(e.target.checked)} /><span>أؤكد مطابقة المبلغ والمرجع بشكل مستقل في حساب الاستقبال.</span></label>
            <Button className="w-full" disabled={!!busy}>{busy === 'match' ? <SpinnerLabel>جارٍ التحقق…</SpinnerLabel> : 'تسجيل المطابقة'}</Button>
          </form>}
          {review.matched && review.start && review.end && <div className="rounded-xl border border-line bg-white p-6"><h2 className="mb-3 text-xl font-bold">اعتماد وتفعيل الاشتراك</h2><p className="mb-5 text-muted">راجع الفترة قبل التفعيل.</p>
            <Button className="w-full" disabled={!!busy} onClick={() => void act('approve', async () => { const body = { version: r.request.version, expectedStart: review.start!, expectedEnd: review.end! }; const result = await approveIntent(`operator:approve:${id}`, body, (key) => api.postAdminPaymentsIdApprove(id, body, key)); setApproved(result.data); setReview({ ...review, row: { ...r, request: result.data.request } }); })}>{busy === 'approve' ? <SpinnerLabel>جارٍ التحقق…</SpinnerLabel> : 'تفعيل الاشتراك'}</Button></div>}
          <div className="rounded-xl border border-line bg-white p-6"><h2 className="mb-4 text-xl font-bold">تصحيح أو رفض</h2>
            <div className="mb-5 flex flex-wrap gap-2"><Button aria-pressed={decision==='correction'} variant={decision === 'correction' ? 'primary' : 'outline'} onClick={() => setDecision('correction')}>طلب تصحيح</Button><Button aria-pressed={decision==='reject'} variant="danger" onClick={() => setDecision('reject')}>رفض الطلب</Button></div>
            {decision && <form onSubmit={submitDecision} className="space-y-5" noValidate>
              <Field label="السبب الظاهر للعميل" error={errors.customerReason}><TextArea required maxLength={4000} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="اكتب السبب بوضوح…" /></Field>
              <Field label="ملاحظة داخلية اختيارية" error={errors.internalNote} hint="لا تظهر للعميل. بحد أقصى ٢٤٠ حرفًا."><TextArea maxLength={240} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
              <Button className="w-full" variant={decision === 'reject' ? 'danger' : 'primary'} disabled={!!busy || !reason.trim()}>{busy ? <SpinnerLabel>جارٍ التحقق…</SpinnerLabel> : decision === 'correction' ? 'إرسال طلب التصحيح' : 'تأكيد الرفض'}</Button>
            </form>}
          </div>
        </>}
      </section>
    </div>
  </AdminShell>;
}
