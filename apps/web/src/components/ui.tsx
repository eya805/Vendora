import { cloneElement, isValidElement, useEffect, useId, useRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { AlertCircle, CheckCircle2, LoaderCircle, PackageOpen, RotateCcw, X } from 'lucide-react';
import { ApiError } from '../api/types';

export function Button({ variant = 'primary', className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'outline' | 'ghost' | 'danger' }) {
  const styles = {
    primary: 'bg-primary text-white hover:bg-primary-dark border-primary',
    outline: 'bg-white text-primary-dark hover:bg-primary-soft/40 border-primary',
    ghost: 'bg-transparent text-ink border-transparent hover:bg-admin',
    danger: 'bg-white text-danger border-danger hover:bg-danger-soft/50',
  }[variant];
  return <button type={props.type ?? 'button'} className={`inline-flex min-h-12 items-center justify-center gap-2 rounded-lg border px-5 text-base font-semibold transition-colors ${styles} ${className}`} {...props} />;
}

export function Field({ label, error, hint, children }: { label: string; error?: string; hint?: string; children: ReactNode }) {
  const id = useId(); const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  const control = isValidElement(children) ? cloneElement(children as React.ReactElement<Record<string, unknown>>, { id, 'aria-describedby': describedBy, 'aria-invalid': !!error }) : children;
  return <div>
    <label htmlFor={id} className="mb-2 block text-base font-medium">{label}</label>{control}
    {hint && !error && <span id={`${id}-hint`} className="mt-1 block text-sm text-muted">{hint}</span>}
    {error && <span id={`${id}-error`} role="alert" className="mt-1 flex items-center gap-1 text-sm font-medium text-danger"><AlertCircle size={16} />{error}</span>}
  </div>;
}
const inputClass = 'min-h-12 w-full rounded-lg border border-line bg-white px-4 text-lg text-ink placeholder:text-muted focus:border-primary';
export function TextInput(props: InputHTMLAttributes<HTMLInputElement>) { return <input {...props} className={`${inputClass} ${props.className ?? ''}`} />; }
export function Select(props: SelectHTMLAttributes<HTMLSelectElement>) { return <select {...props} className={`${inputClass} ${props.className ?? ''}`} />; }
export function TextArea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) { return <textarea {...props} className={`${inputClass} min-h-28 py-3 text-base ${props.className ?? ''}`} />; }

export function ResponsiveDialog({ title, subtitle, onClose, busy = false, children }: { title: string; subtitle?: string; onClose: () => void; busy?: boolean; children: ReactNode }) {
  const closeRef = useRef(onClose); closeRef.current = onClose; const busyRef = useRef(busy); busyRef.current = busy;
  const ref = useRef<HTMLDivElement>(null); const titleId = useId();
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const node = ref.current;
    const focusable = () => [...(node?.querySelectorAll<HTMLElement>('button,input,select,textarea,a[href],[tabindex]:not([tabindex="-1"])') ?? [])].filter((e) => !e.hasAttribute('disabled'));
    focusable()[1]?.focus() ?? focusable()[0]?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busyRef.current) closeRef.current();
      if (e.key !== 'Tab') return;
      const items = focusable(); if (!items.length) return;
      const first = items[0]; const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = ''; previous?.focus(); };
  }, []);
  return <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/45 sm:items-center sm:p-6" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
    <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={titleId} className="rise max-h-[92dvh] w-full overflow-y-auto rounded-t-2xl bg-white p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:max-w-[520px] sm:rounded-2xl">
      <div className="mb-6 flex items-start justify-between gap-4">
        <div><h2 id={titleId} className="text-2xl font-bold leading-9">{title}</h2>{subtitle && <p className="mt-1 text-base text-muted">{subtitle}</p>}</div>
        <button aria-label="إغلاق" disabled={busy} onClick={onClose} className="grid size-12 shrink-0 place-items-center rounded-lg hover:bg-admin"><X /></button>
      </div>{children}
    </div>
  </div>;
}

export function Loading({ label = 'جارٍ التحميل…' }: { label?: string }) {
  return <div role="status" className="space-y-3 py-6" aria-label={label}>{[0,1,2].map((i) => <div key={i} className="h-20 animate-pulse rounded-xl border border-line bg-admin" />)}<span className="sr-only">{label}</span></div>;
}
export function ErrorState({ error, retry }: { error: unknown; retry?: () => void }) {
  const message = error instanceof Error ? error.message : 'حصلت مشكلة.';
  return <div role="alert" className="mx-auto max-w-lg rounded-xl border border-danger/40 bg-danger-soft/30 p-6 text-center">
    <AlertCircle className="mx-auto mb-3 text-danger" size={36} /><p className="text-lg font-semibold">{message}</p>
    {error instanceof ApiError && error.requestId && <p className="mt-2 text-sm text-muted">مرجع الطلب: <span dir="ltr">{error.requestId}</span></p>}
    {retry && <Button className="mt-5" variant="outline" onClick={retry}><RotateCcw size={19} />حاول تاني</Button>}
  </div>;
}
export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="flex min-h-[55dvh] flex-col items-center justify-center text-center"><PackageOpen size={52} strokeWidth={1.4} className="mb-5 text-muted" /><h2 className="mb-6 text-2xl font-semibold">{title}</h2>{children}</div>;
}
export function Toast({ message, warning = false }: { message: string; warning?: boolean }) {
  return <div role={warning ? 'alert' : 'status'} className="rise fixed bottom-24 start-4 z-[60] flex items-center gap-2 rounded-lg border border-line bg-white px-4 py-3 font-semibold sm:bottom-6">{warning ? <AlertCircle className="text-warning" /> : <CheckCircle2 className="text-primary" />}{message}</div>;
}
export function SpinnerLabel({ children }: { children: ReactNode }) { return <><LoaderCircle className="animate-spin" size={20} />{children}</>; }
export function FormError({ error }: { error: unknown }) {
  if (!error) return null;
  return <div role="alert" className="rounded-lg border border-danger/40 bg-danger-soft/30 p-4 font-medium text-danger"><p>{error instanceof Error ? error.message : 'حصلت مشكلة.'}</p>{error instanceof ApiError && error.requestId && <p className="mt-1 text-sm">مرجع الطلب: <span dir="ltr">{error.requestId}</span></p>}{error instanceof ApiError && error.retryAfter && <p className="mt-1 text-sm">حاول بعد {error.retryAfter}.</p>}</div>;
}
export const fieldErrors = (error: unknown) => error instanceof ApiError ? Object.fromEntries(error.details.map((d) => [d.field, d.message])) : {};

export function MoneyInput(props: InputHTMLAttributes<HTMLInputElement>) { return <span className="relative block"><TextInput {...props} inputMode="decimal" className="pe-14" /><span aria-hidden className="pointer-events-none absolute end-4 top-1/2 -translate-y-1/2 text-muted">ج.م</span></span>; }
