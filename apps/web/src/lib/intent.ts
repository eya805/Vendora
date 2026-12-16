import { useRef } from 'react';
import { ApiError } from '../api/types';

export class IntentStore {
  private pending: { identity: string; fingerprint: string; key: string } | null = null;
  async run<T>(identity: string, body: unknown, call: (key: string) => Promise<T>): Promise<T> {
    const fingerprint = JSON.stringify(body);
    if (this.pending && (this.pending.identity !== identity || this.pending.fingerprint !== fingerprint)) {
      throw new ApiError(409, 'REQUEST_IN_PROGRESS', 'نتيجة الطلب السابق لسه غير مؤكدة. أعد نفس الطلب قبل أي تعديل أو قرار آخر.');
    }
    this.pending ??= { identity, fingerprint, key: crypto.randomUUID() };
    try { const result = await call(this.pending.key); this.pending = null; return result; }
    catch (error) { if (!(error instanceof ApiError && error.unknownOutcome)) this.pending = null; throw error; }
  }
}
export function useIntent() {
  const store = useRef(new IntentStore());
  return <T,>(identity: string, body: unknown, call: (key: string) => Promise<T>) => store.current.run(identity, body, call);
}
