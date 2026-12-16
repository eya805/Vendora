const arabicIndic = '٠١٢٣٤٥٦٧٨٩';
const eastern = '۰۱۲۳۴۵۶۷۸۹';

export function normalizeDigits(input: string): string {
  return input.replace(/[٠-٩۰-۹]/g, (d) => {
    const a = arabicIndic.indexOf(d);
    return String(a >= 0 ? a : eastern.indexOf(d));
  });
}

/** Parse user money without binary floating point. Returns canonical contract string or null. */
export function parseMoney(input: string): string | null {
  let s = normalizeDigits(input).trim().replace(/[٬,\s_]/g, '').replace('٫', '.');
  if (!s) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const [rawWhole, rawFraction = ''] = s.split('.');
  const whole = rawWhole.replace(/^0+(?=\d)/, '');
  if (whole.length > 12) return null;
  return `${whole}.${rawFraction.padEnd(2, '0')}`;
}

export function parseQuantity(input: string): number | null {
  const s = normalizeDigits(input).trim().replace(/[٬,\s_]/g, '');
  if (!/^\d+$/.test(s)) return null;
  const n = Number(s);
  return Number.isSafeInteger(n) && n >= 1 && n <= 99999999 ? n : null;
}

export function moneyToPiasters(money: string): bigint {
  const negative = money.startsWith('-');
  const [whole, fraction] = money.replace('-', '').split('.');
  const value = BigInt(whole) * 100n + BigInt(fraction);
  return negative ? -value : value;
}
export function piastersToMoney(value: bigint): string {
  const negative = value < 0n;
  const abs = negative ? -value : value;
  return `${negative && abs !== 0n ? '-' : ''}${abs / 100n}.${String(abs % 100n).padStart(2, '0')}`;
}
/** Average EGP per unit to six decimals, nearest and halves away from zero (nonnegative here). */
export function averageCost(stockPiasters: bigint, quantity: number): string {
  if (quantity === 0) throw new Error('average cost unavailable at zero stock');
  const scaledNumerator = stockPiasters * 10000n; // piasters -> EGP * 1e6
  const q = BigInt(quantity);
  let scaled = scaledNumerator / q;
  if ((scaledNumerator % q) * 2n >= q) scaled += 1n;
  return `${scaled / 1000000n}.${String(scaled % 1000000n).padStart(6, '0')}`;
}
export function proportionalCost(stockPiasters: bigint, sold: number, available: number): bigint {
  if (sold === available) return stockPiasters;
  const numerator = stockPiasters * BigInt(sold);
  const denominator = BigInt(available);
  let result = numerator / denominator;
  if ((numerator % denominator) * 2n >= denominator) result += 1n;
  return result;
}

function toArabicIndic(s: string): string {
  return s.replace(/\d/g, (d) => arabicIndic[Number(d)]).replace(/,/g, '٬').replace(/\./g, '٫');
}
export function formatDecimalString(value: string, trimZeros = true): string {
  const negative = value.startsWith('-');
  const [whole, rawFraction = ''] = value.replace('-', '').split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const fraction = trimZeros ? rawFraction.replace(/0+$/, '') : rawFraction;
  return `${negative ? '−' : ''}${toArabicIndic(fraction ? `${grouped}.${fraction}` : grouped)}`;
}
export const formatMoney = (value: string) => `${formatDecimalString(value)} ج.م`;
export const formatQuantity = (value: string | number) => formatDecimalString(String(value));
export const isNegativeMoney = (value: string) => value.startsWith('-') && moneyToPiasters(value) !== 0n;

export function formatDateTime(iso: string): string {
  return new Intl.DateTimeFormat('ar-EG', {
    timeZone: 'Africa/Cairo', day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit',
  }).format(new Date(iso));
}
export function formatDate(iso: string): string {
  return new Intl.DateTimeFormat('ar-EG', { timeZone: 'Africa/Cairo', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(iso));
}
export function relativeArabic(iso: string, now = Date.now()): string {
  const minutes = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60000));
  if (minutes < 1) return 'الآن';
  if (minutes < 60) return `منذ ${formatQuantity(minutes)} دقيقة`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `منذ ${formatQuantity(hours)} ساعة`;
  return `منذ ${formatQuantity(Math.floor(hours / 24))} يوم`;
}
