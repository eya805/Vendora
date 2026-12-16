import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Search } from 'lucide-react';
import { api, apiMode, session } from '../api';
import type { Product, SaleResult } from '../api/types';
import { Button, EmptyState, ErrorState, Field, FormError, Loading, MoneyInput, ResponsiveDialog, Select, SpinnerLabel, TextInput, Toast, fieldErrors } from '../components/ui';
import { formatDecimalString, formatMoney, formatQuantity, isNegativeMoney, parseMoney, parseQuantity } from '../lib/numbers';
import { useIntent } from '../lib/intent';

type Dialog = { kind: 'add' } | { kind: 'purchase' | 'sale'; product: Product } | { kind: 'result'; product: Product; result: SaleResult; deliveryCost: string } | null;
const presets = ['قطعة', 'باكت', 'كرتونة', 'كيلو', 'لتر'];

export default function ProductsPage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [search, setSearch] = useState(''); const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true); const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<unknown>(null); const [dialog, setDialog] = useState<Dialog>(null);
  const [toast, setToast] = useState(''); const [toastWarning, setToastWarning] = useState(false); const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const requestSeq = useRef(0);

  const load = useCallback(async (term = search) => {
    const seq = ++requestSeq.current; setLoading(true);
    try {
      const r = await api.getProducts({ archived: false, limit: 25, ...(term.trim() ? { search: term.trim() } : {}) });
      if (seq !== requestSeq.current) return;
      setProducts(r.data); setCursor(r.meta.nextCursor ?? null); setError(null); setLastUpdated(new Date());
    } catch (e) { if (seq === requestSeq.current) setError(e); }
    finally { if (seq === requestSeq.current) setLoading(false); }
  }, [search]);

  useEffect(() => { const t = setTimeout(() => void load(search), 250); return () => clearTimeout(t); }, [search]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(''), 4000); return () => clearTimeout(t); }, [toast]);

  async function more() {
    if (!cursor || loading || loadingMore) return; const seq = requestSeq.current; setLoadingMore(true);
    try {
      const r = await api.getProducts({ archived: false, limit: 25, cursor, ...(search.trim() ? { search: search.trim() } : {}) });
      if (seq !== requestSeq.current) return;
      setProducts((p) => [...p, ...r.data.filter((x) => !p.some((y) => y.id === x.id))]); setCursor(r.meta.nextCursor ?? null); setLastUpdated(new Date());
    } catch (e) { setError(e); } finally { setLoadingMore(false); }
  }

  return <div className="min-h-dvh bg-white">
    <header className="border-b border-line">
      <div className="mx-auto flex max-w-[1200px] items-center justify-between gap-4 px-4 py-4 sm:px-6">
        <div><p dir="ltr" className="text-start text-sm font-bold tracking-wide text-primary">Vendora</p><h1 className="text-3xl font-bold leading-10">الأصناف</h1></div>
        <div className="flex items-center gap-2">{apiMode === 'mock' && <Link className="hidden min-h-12 items-center px-3 text-sm font-semibold text-muted hover:text-primary sm:inline-flex" to="/admin">إدارة المنصة</Link>}{session.supplierPermissions.includes('products.write') && <Button className="hidden sm:inline-flex" onClick={() => setDialog({ kind: 'add' })}><Plus />إضافة صنف</Button>}</div>
      </div>
    </header>
    <main className="mx-auto max-w-[1200px] px-4 pb-32 pt-6 sm:px-6 sm:pb-12">
      <div className="relative mb-5 max-w-xl">
        <Search className="pointer-events-none absolute start-4 top-1/2 -translate-y-1/2 text-muted" size={21} />
        <input aria-label="ابحث باسم الصنف" value={search} onChange={(e) => { setSearch(e.target.value); setCursor(null); requestSeq.current++; }} maxLength={240} type="search" placeholder="ابحث باسم الصنف…" className="min-h-12 w-full rounded-lg border border-line ps-12 pe-4 text-lg focus:border-primary" />
      </div>
      {error !== null && products.length > 0 && <div className="mb-5"><ErrorState error={error} retry={() => void load()} /></div>}
      {loading && products.length === 0 ? <Loading /> : error !== null && products.length === 0 ? <ErrorState error={error} retry={() => void load()} />
        : products.length === 0 ? search ? <EmptyState title="مفيش صنف بالاسم ده"><Button variant="outline" onClick={() => setSearch('')}>امسح البحث</Button></EmptyState>
          : <EmptyState title="لسه مفيش أصناف"><Button onClick={() => setDialog({ kind: 'add' })}><Plus />إضافة صنف</Button></EmptyState>
        : <>
          <div className="overflow-hidden rounded-xl border border-line">
            <div className="hidden grid-cols-[1fr_1fr_auto] gap-6 border-b border-line bg-admin px-6 py-4 font-medium sm:grid"><span>اسم الصنف</span><span>الكمية المتوفرة</span><span className="sr-only">إجراء</span></div>
            {products.map((p) => <article key={p.id} className="grid gap-4 border-b border-line px-4 py-5 last:border-0 sm:grid-cols-[1fr_1fr_auto] sm:items-center sm:gap-6 sm:px-6">
              <h2 className="break-words text-xl font-semibold">{p.name}</h2>
              <div><p className="tabular text-lg"><strong className="text-xl">{formatQuantity(p.available)}</strong> {p.unit}</p>
                {p.averageCost && <p className="mt-1 text-sm text-muted">متوسط تكلفة الوحدة ({p.unit}) {formatDecimalString(p.averageCost, false) + ' ج.م'}</p>}</div>
              <div className="flex gap-2">
                {session.supplierPermissions.includes('purchase.post') && <Button variant="outline" className="flex-1 sm:flex-none" onClick={() => setDialog({ kind: 'purchase', product: p })}>اشتريت</Button>}
                {session.supplierPermissions.includes('sales.confirm') && <Button variant="outline" className="flex-1 sm:flex-none" onClick={() => /^0(\.0+)?$/.test(p.available) ? (setToastWarning(true), setToast('مفيش مخزون للبيع من الصنف ده.')) : setDialog({ kind: 'sale', product: p })}>بعت</Button>}
              </div>
            </article>)}
          </div>
          {cursor && <div className="mt-6 text-center"><Button variant="outline" disabled={loadingMore} onClick={() => void more()}>{loadingMore ? <SpinnerLabel>جارٍ التحميل…</SpinnerLabel> : 'عرض المزيد'}</Button></div>}
          {lastUpdated && <p className="mt-5 text-sm text-muted">آخر تحديث {new Intl.DateTimeFormat('ar-EG', { timeStyle: 'short' }).format(lastUpdated)}</p>}
        </>}
    </main>
    {products.length > 0 && <div className="fixed inset-x-0 bottom-0 border-t border-line bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:hidden"><Button className="w-full" onClick={() => setDialog({ kind: 'add' })}><Plus />إضافة صنف</Button></div>}
    {toast && <Toast message={toast} warning={toastWarning} />}
    {dialog?.kind === 'add' && <AddProduct close={() => setDialog(null)} done={async () => { setDialog(null); setToast('تمت إضافة الصنف'); await load(''); setSearch(''); }} />}
    {dialog?.kind === 'purchase' && <Purchase product={dialog.product} close={() => setDialog(null)} done={async (msg) => { setDialog(null); setToast(msg); await load(); }} />}
    {dialog?.kind === 'sale' && <Sale product={dialog.product} close={() => setDialog(null)} done={async (result, deliveryCost) => { setDialog({ kind: 'result', product: dialog.product, result, deliveryCost }); await load(); }} />}
    {dialog?.kind === 'result' && <SaleResultDialog {...dialog} close={() => setDialog(null)} />}
  </div>;
}

function Actions({ busy, label, close }: { busy: boolean; label: string; close: () => void }) {
  return <div className="flex flex-col gap-2 pt-2 sm:items-center"><Button type="submit" disabled={busy} className="w-full sm:w-auto">{busy ? <SpinnerLabel>جارٍ التحقق…</SpinnerLabel> : label}</Button><Button type="button" variant="ghost" disabled={busy} onClick={close}>إلغاء</Button></div>;
}

function AddProduct({ close, done }: { close: () => void; done: () => Promise<void> }) {
  const [name, setName] = useState(''); const [unit, setUnit] = useState(''); const [custom, setCustom] = useState('');
  const [busy, setBusy] = useState(false); const [error, setError] = useState<unknown>(null); const [local, setLocal] = useState<Record<string,string>>({});
  const intent = useIntent();
  async function submit(e: FormEvent) {
    e.preventDefault(); const finalUnit = unit === '__custom' ? custom.trim() : unit;
    const errors: Record<string,string> = {};
    if (!name.trim()) errors.name = 'اكتب اسم الصنف.';
    if (!finalUnit) errors.unit = 'اختر الوحدة أو اكتبها.';
    setLocal(errors); if (Object.keys(errors).length) return;
    const body = { name: name.trim(), unit: finalUnit }; setBusy(true); setError(null);
    try { await intent('supplier:POST /products', body, (key) => api.postProducts(body, key)); await done(); }
    catch (err) { setError(err); } finally { setBusy(false); }
  }
  const errors = { ...local, ...fieldErrors(error) };
  return <ResponsiveDialog busy={busy} title="إضافة صنف" onClose={close}><form onSubmit={submit} className="space-y-5" noValidate>
    <Field label="اسم الصنف" error={errors.name}><TextInput autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="مثال: أكواب ورق ٨ أونصة" maxLength={240} /></Field>
    <Field label="الوحدة" error={errors.unit}><Select value={unit} onChange={(e) => setUnit(e.target.value)}><option value="">اختر الوحدة</option>{presets.map((u) => <option key={u}>{u}</option>)}<option value="__custom">وحدة تانية…</option></Select></Field>
    {unit === '__custom' && <Field label="اكتب الوحدة"><TextInput value={custom} onChange={(e) => setCustom(e.target.value)} maxLength={240} /></Field>}
    <FormError error={error} /><Actions busy={busy} label="حفظ الصنف" close={close} />
  </form></ResponsiveDialog>;
}

function Purchase({ product, close, done }: { product: Product; close: () => void; done: (m: string) => Promise<void> }) {
  const [quantity, setQuantity] = useState(''); const [goods, setGoods] = useState(''); const [freight, setFreight] = useState('');
  const [busy, setBusy] = useState(false); const [error, setError] = useState<unknown>(null); const [local, setLocal] = useState<Record<string,string>>({}); const intent = useIntent();
  async function submit(e: FormEvent) {
    e.preventDefault(); const q = parseQuantity(quantity); const g = parseMoney(goods); const f = parseMoney(freight || '0');
    const errors: Record<string,string> = {};
    if (!q) errors.quantity = 'اكتب كمية صحيحة أكبر من صفر.';
    if (!g) errors.goodsTotal = 'اكتب إجمالي الشراء.';
    if (!f) errors.inboundFreight = 'اكتب مبلغ النقل أو صفر.';
    setLocal(errors); if (!q || !g || !f) return;
    const body = { productId: product.id, quantity: q, goodsTotal: g, inboundFreight: f }; setBusy(true); setError(null);
    try { const r = await intent(`supplier:POST /purchases:${product.id}`, body, (key) => api.postPurchases(body, key)); await done(`تم الشراء. فاضل ${formatQuantity(r.data.available)} ${product.unit}.`); }
    catch (err) { setError(err); } finally { setBusy(false); }
  }
  const errors = { ...local, ...fieldErrors(error) };
  return <ResponsiveDialog busy={busy} title="تسجيل شراء" subtitle={`${product.name} — ${product.unit}`} onClose={close}><form onSubmit={submit} className="space-y-5" noValidate>
    <Field label={`الكمية (${product.unit})`} error={errors.quantity}><TextInput autoFocus inputMode="numeric" value={quantity} onChange={(e) => setQuantity(e.target.value)} /></Field>
    <Field label="إجمالي الشراء بعد الخصم" error={errors.goodsTotal} hint="بالجنيه، من غير نقل المخزن."><MoneyInput value={goods} onChange={(e) => setGoods(e.target.value)} /></Field>
    <Field label="نقل للمخزن" error={errors.inboundFreight} hint="سيبه فاضي لو مفيش نقل."><MoneyInput value={freight} onChange={(e) => setFreight(e.target.value)} /></Field>
    <FormError error={error} /><Actions busy={busy} label="تسجيل الشراء" close={close} />
  </form></ResponsiveDialog>;
}

function Sale({ product, close, done }: { product: Product; close: () => void; done: (r: SaleResult, d: string) => Promise<void> }) {
  const [quantity, setQuantity] = useState(''); const [price, setPrice] = useState(''); const [delivery, setDelivery] = useState('');
  const [busy, setBusy] = useState(false); const [error, setError] = useState<unknown>(null); const [local, setLocal] = useState<Record<string,string>>({}); const intent = useIntent();
  async function submit(e: FormEvent) {
    e.preventDefault(); const q = parseQuantity(quantity); const p = parseMoney(price); const d = parseMoney(delivery || '0');
    const errors: Record<string,string> = {};
    if (!q) errors.quantity = 'اكتب كمية صحيحة أكبر من صفر.';
    if (!p) errors.unitPrice = 'اكتب سعر الوحدة.';
    if (!d) errors.deliveryCost = 'اكتب تكلفة التوصيل أو صفر.';
    setLocal(errors); if (!q || !p || !d) return;
    const body = { productId: product.id, quantity: q, unitPrice: p, deliveryCost: d }; setBusy(true); setError(null);
    try { const r = await intent(`supplier:POST /sales:${product.id}`, body, (key) => api.postSales(body, key)); await done(r.data, d); }
    catch (err) { setError(err); } finally { setBusy(false); }
  }
  const errors = { ...local, ...fieldErrors(error) };
  return <ResponsiveDialog busy={busy} title="تسجيل بيعة" subtitle={`${product.name} — المتاح ${formatQuantity(product.available)} ${product.unit}`} onClose={close}><form onSubmit={submit} className="space-y-5" noValidate>
    <Field label={`الكمية (${product.unit})`} error={errors.quantity}><TextInput autoFocus inputMode="numeric" value={quantity} onChange={(e) => setQuantity(e.target.value)} /></Field>
    <Field label={`سعر الوحدة بعد الخصم (${product.unit})`} error={errors.unitPrice}><MoneyInput value={price} onChange={(e) => setPrice(e.target.value)} /></Field>
    <Field label="التوصيل اللي دفعته من جيبك" error={errors.deliveryCost} hint="سيبه فاضي لو مفيش توصيل."><MoneyInput value={delivery} onChange={(e) => setDelivery(e.target.value)} /></Field>
    <FormError error={error} /><Actions busy={busy} label="تسجيل البيعة" close={close} />
  </form></ResponsiveDialog>;
}

function SaleResultDialog({ product, result, deliveryCost, close }: { product: Product; result: SaleResult; deliveryCost: string; close: () => void }) {
  const rows: [string, string | undefined][] = [['إجمالي البيع', result.salesTotal], ['تكلفة البضاعة', result.costOfGoods], ['مجمل الربح', result.grossProfit], ['التوصيل', deliveryCost]];
  const loss = result.afterDelivery ? isNegativeMoney(result.afterDelivery) : false;
  return <ResponsiveDialog title="تم تسجيل البيعة" subtitle={product.name} onClose={close}>
    <dl className="space-y-4 text-lg">{rows.filter(([, v]) => v !== undefined).map(([label, value]) => <div key={label} className="flex justify-between gap-6"><dt>{label}</dt><dd className="tabular font-medium">{formatMoney(value!)}</dd></div>)}</dl>
    {result.afterDelivery !== undefined ? <div className="mt-6 border-t border-line pt-5">
      <div className={`flex justify-between gap-6 text-xl font-bold ${loss ? 'text-danger' : 'text-primary-dark'}`}><span>{loss ? 'الخسارة بعد التوصيل' : 'المتبقي بعد التوصيل'}</span><span className="tabular">{formatMoney(loss ? result.afterDelivery.replace('-', '') : result.afterDelivery)}</span></div>
      <p className="mt-2 text-sm text-muted">قبل مصاريف تشغيل النشاط.</p></div>
      : <p className="mt-6 border-t border-line pt-5 text-muted">أرقام التكلفة والمكسب مش متاحة بصلاحيتك.</p>}
    <p className="mt-4 text-lg">فاضل <strong className="tabular">{formatDecimalString(result.available)}</strong> {product.unit}</p>
    <Button className="mt-8 w-full" onClick={close}>تم</Button>
  </ResponsiveDialog>;
}
