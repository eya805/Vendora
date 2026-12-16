import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, LogOut } from 'lucide-react';
import { apiMode, httpApi, session } from '../api';
import type { UserSession } from '../api/types';
import { MockNotice, SupplierHeader, roleLabel, useSupplier } from '../auth';
import { Button, ErrorState, Field, FormError, Loading, SpinnerLabel, TextInput, fieldErrors } from '../components/ui';
import { formatDate, formatDateTime } from '../lib/numbers';

export const subscriptionLabel: Record<string, string> = { trial: 'فترة تجربة', active: 'نشط', expired: 'منتهي', cancelled: 'ملغي' };

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section className="rounded-2xl border border-line bg-white p-6">
    <h2 className="mb-5 text-xl font-bold">{title}</h2>{children}
  </section>;
}
function Done({ children }: { children: ReactNode }) {
  return <p role="status" className="flex items-center gap-2 rounded-lg bg-primary-soft/50 p-4 font-semibold text-primary-dark"><CheckCircle2 size={20} />{children}</p>;
}

export default function ProfilePage() {
  const { me, workspace, reload, chooseTenant } = useSupplier();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [nameBusy, setNameBusy] = useState(false); const [nameError, setNameError] = useState<unknown>(null); const [nameDone, setNameDone] = useState(false);
  const [currentPassword, setCurrentPassword] = useState(''); const [newPassword, setNewPassword] = useState(''); const [confirm, setConfirm] = useState('');
  const [passwordBusy, setPasswordBusy] = useState(false); const [passwordError, setPasswordError] = useState<unknown>(null);
  const [passwordLocal, setPasswordLocal] = useState<Record<string, string>>({}); const [passwordDone, setPasswordDone] = useState(false);
  const [switchBusy, setSwitchBusy] = useState(''); const [switchError, setSwitchError] = useState<unknown>(null);
  const [sessions, setSessions] = useState<UserSession[] | null>(null); const [sessionsError, setSessionsError] = useState<unknown>(null);
  const [revokeBusy, setRevokeBusy] = useState(''); const [loggingOut, setLoggingOut] = useState(false);

  useEffect(() => { if (me) setName(me.name); }, [me?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const loadSessions = useCallback(async () => {
    setSessionsError(null);
    try { setSessions((await httpApi.getSessions()).data); } catch (e) { setSessionsError(e); }
  }, []);
  useEffect(() => { if (apiMode === 'real') void loadSessions(); }, [loadSessions]);

  if (apiMode === 'mock') return <MockNotice what="حسابك" />;
  if (!me) return <main className="mx-auto max-w-[720px] px-4 py-10"><Loading /></main>;

  async function submitName(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) { setNameError(new Error('اكتب اسمك.')); return; }
    setNameBusy(true); setNameError(null); setNameDone(false);
    try { await httpApi.patchMe({ name: name.trim() }); await reload(); setNameDone(true); }
    catch (err) { setNameError(err); } finally { setNameBusy(false); }
  }
  async function submitPassword(e: FormEvent) {
    e.preventDefault();
    const errors: Record<string, string> = {};
    if (!currentPassword) errors.currentPassword = 'اكتب كلمة السر الحالية.';
    if (newPassword.length < 10) errors.newPassword = 'كلمة السر الجديدة لازم تكون ١٠ حروف على الأقل.';
    else if (newPassword === currentPassword) errors.newPassword = 'اختار كلمة سر مختلفة عن الحالية.';
    if (confirm !== newPassword) errors.confirm = 'التأكيد مش زي كلمة السر الجديدة.';
    setPasswordLocal(errors); if (Object.keys(errors).length) return;
    setPasswordBusy(true); setPasswordError(null); setPasswordDone(false);
    try {
      await httpApi.changePassword({ currentPassword, newPassword });
      setCurrentPassword(''); setNewPassword(''); setConfirm('');
      await reload(); await loadSessions();
      setPasswordDone(true);
    } catch (err) { setPasswordError(err); } finally { setPasswordBusy(false); }
  }
  async function logout() {
    setLoggingOut(true);
    try { await httpApi.logout(); } catch { /* local session is cleared either way */ }
    navigate('/', { replace: true });
  }

  const nameErrors = fieldErrors(nameError);
  const passwordErrors = { ...passwordLocal, ...fieldErrors(passwordError) };
  const currentTenantId = workspace?.tenant.id ?? session.supplierTenantId;

  return <div className="min-h-dvh bg-white">
    <SupplierHeader title="حسابي" />
    <main className="mx-auto max-w-[820px] space-y-6 px-4 py-8 sm:px-6">
      {me.mustChangePassword && <div role="alert" className="flex items-start gap-3 rounded-2xl border border-warning/40 bg-warning-soft/50 p-6">
        <AlertTriangle className="mt-1 shrink-0 text-warning" />
        <div><h2 className="text-xl font-bold">غيّر كلمة السر المؤقتة الأول</h2>
          <p className="mt-1 leading-8">كلمة السر الحالية مؤقتة ولازم تتغيّر قبل ما تشتغل على النشاط. اختار كلمة سر جديدة من قسم «كلمة السر» تحت.</p></div>
      </div>}

      <Section title="بياناتك">
        <dl className="mb-6 grid gap-4 sm:grid-cols-2">
          <div className="rounded-lg bg-admin p-4"><dt className="text-sm text-muted">الاسم</dt><dd className="mt-1 text-lg font-bold">{me.name}</dd></div>
          <div className="rounded-lg bg-admin p-4"><dt className="text-sm text-muted">معرّف الدخول</dt><dd className="mt-1 break-all text-lg font-bold">{me.identifier}</dd></div>
        </dl>
        <form onSubmit={submitName} className="space-y-4" noValidate>
          <Field label="تعديل الاسم" error={nameErrors.name}>
            <TextInput value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={240} />
          </Field>
          <FormError error={nameError} />
          {nameDone && <Done>اتحفظ اسمك.</Done>}
          <Button type="submit" variant="outline" disabled={nameBusy || name.trim() === me.name}>{nameBusy ? <SpinnerLabel>جارٍ الحفظ…</SpinnerLabel> : 'حفظ الاسم'}</Button>
        </form>
      </Section>

      <Section title="أنشطتك">
        {me.memberships.length === 0
          ? <p className="leading-8 text-muted">لسه مفيش نشاط مربوط بحسابك. <Link className="font-bold text-primary" to="/app/products">اعمل نشاطك من هنا</Link>.</p>
          : <div className="space-y-3">
            {me.memberships.map((m) => <div key={m.membershipId} className="flex flex-wrap items-center gap-3 rounded-xl border border-line px-5 py-4">
              <div className="min-w-0 flex-1">
                <p className="text-lg font-bold">{m.businessName}</p>
                <p className="text-sm text-muted">{roleLabel(m.role)}{workspace && m.tenantId === workspace.tenant.id
                  ? ` · الاشتراك: ${subscriptionLabel[workspace.subscription.state] ?? workspace.subscription.state} حتى ${formatDate(workspace.subscription.end)}` : ''}</p>
              </div>
              {m.tenantId === currentTenantId && workspace
                ? <span className="rounded-md bg-primary-soft px-3 py-1 text-sm font-bold text-primary-dark">النشاط الحالي</span>
                : <Button variant="outline" disabled={!!switchBusy || me.mustChangePassword}
                    onClick={() => { setSwitchBusy(m.tenantId); setSwitchError(null); void chooseTenant(m.tenantId).catch(setSwitchError).finally(() => setSwitchBusy('')); }}>
                    {switchBusy === m.tenantId ? <SpinnerLabel>جارٍ الدخول…</SpinnerLabel> : 'التبديل لهذا النشاط'}</Button>}
            </div>)}
            <FormError error={switchError} />
          </div>}
      </Section>

      <Section title="كلمة السر">
        <form onSubmit={submitPassword} className="space-y-5" noValidate>
          <Field label={me.mustChangePassword ? 'كلمة السر المؤقتة' : 'كلمة السر الحالية'} error={passwordErrors.currentPassword}>
            <TextInput type="password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} autoComplete="current-password" />
          </Field>
          <Field label="كلمة السر الجديدة" error={passwordErrors.newPassword} hint="١٠ حروف على الأقل.">
            <TextInput type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} autoComplete="new-password" />
          </Field>
          <Field label="تأكيد كلمة السر الجديدة" error={passwordErrors.confirm}>
            <TextInput type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" />
          </Field>
          <FormError error={passwordError} />
          {passwordDone && <Done>اتغيّرت كلمة السر. <Link className="underline" to="/app/products">الذهاب لبضاعتي</Link></Done>}
          <Button type="submit" disabled={passwordBusy}>{passwordBusy ? <SpinnerLabel>جارٍ التحقق…</SpinnerLabel> : 'تغيير كلمة السر'}</Button>
        </form>
      </Section>

      <Section title="جلساتك">
        <p className="mb-5 leading-8 text-muted">الأجهزة اللي حسابك مفتوح عليها. لو شفت جلسة مش بتاعتك، انهيها وغيّر كلمة السر.</p>
        {sessionsError !== null ? <ErrorState error={sessionsError} retry={() => void loadSessions()} />
          : sessions === null ? <Loading label="جارٍ تحميل الجلسات…" />
          : sessions.length === 0 ? <p className="text-muted">مفيش جلسات ظاهرة.</p>
          : <div className="space-y-3">{sessions.map((s) => <div key={s.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-line px-5 py-4">
              <div className="min-w-0 flex-1">
                <p className="truncate font-bold" title={s.device}>{s.device || 'متصفح ويب'}</p>
                <p className="text-sm text-muted">آخر نشاط {formatDateTime(s.lastSeenAt)}</p>
              </div>
              {s.current
                ? <span className="rounded-md bg-primary-soft px-3 py-1 text-sm font-bold text-primary-dark">الجلسة الحالية</span>
                : <Button variant="danger" disabled={!!revokeBusy}
                    onClick={() => { setRevokeBusy(s.id); void httpApi.revokeSession(s.id).then(loadSessions).catch(setSessionsError).finally(() => setRevokeBusy('')); }}>
                    {revokeBusy === s.id ? <SpinnerLabel>جارٍ الإنهاء…</SpinnerLabel> : 'إنهاء الجلسة'}</Button>}
            </div>)}</div>}
      </Section>

      <Section title="الخروج">
        <p className="mb-5 leading-8 text-muted">الخروج بينهي جلسة الجهاز ده بس.</p>
        <Button variant="danger" disabled={loggingOut} onClick={() => void logout()}>
          {loggingOut ? <SpinnerLabel>جارٍ الخروج…</SpinnerLabel> : <><LogOut size={19} />خروج</>}
        </Button>
      </Section>
    </main>
  </div>;
}
