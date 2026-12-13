import type { Exchange } from '../types/market';

const MCX_BARE_SYMBOLS = new Set([
  'GOLD',
  'GOLDM',
  'SILVER',
  'SILVERM',
  'CRUDEOIL',
  'NATURALGAS',
  'COPPER',
  'ZINC',
  'ALUMINIUM',
  'LEAD',
]);

export function inferExchange(symbol: string): Exchange {
  const s = symbol.trim().toUpperCase();
  if (s.endsWith('.BO') || s === '^BSESN' || s.startsWith('BSE:')) return 'BSE';
  if (s.endsWith('.MCX') || s.startsWith('MCX:') || MCX_BARE_SYMBOLS.has(s)) return 'MCX';
  return 'NSE';
}

export function formatMoney(value: number, currency: 'INR' | 'USD' = 'INR'): string {
  const prefix = currency === 'USD' ? '$' : '₹';
  const locale = currency === 'USD' ? 'en-US' : 'en-IN';
  const absFormatted = Math.abs(value).toLocaleString(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return value < 0 ? `-${prefix}${absFormatted}` : `${prefix}${absFormatted}`;
}

export function formatSignedMoney(value: number, currency: 'INR' | 'USD' = 'INR'): string {
  const prefix = currency === 'USD' ? '$' : '₹';
  const locale = currency === 'USD' ? 'en-US' : 'en-IN';
  const absFormatted = Math.abs(value).toLocaleString(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${value >= 0 ? '+' : '-'}${prefix}${absFormatted}`;
}

export function formatTickerInput(
  raw: string,
  suffixMode: 'NSE' | 'BSE' | 'MCX' | 'RAW' = 'NSE'
): string {
  const sym = raw.trim().toUpperCase();
  if (!sym) return '';
  if (sym.startsWith('NSE:')) return `${sym.slice(4)}.NS`;
  if (sym.startsWith('BSE:')) return `${sym.slice(4)}.BO`;
  if (sym.startsWith('MCX:')) return `${sym.slice(4)}.MCX`;
  if (MCX_BARE_SYMBOLS.has(sym)) return `${sym}.MCX`;
  if (sym.startsWith('^') || sym.includes('.') || sym.includes('=')) return sym;
  if (suffixMode === 'NSE') return `${sym}.NS`;
  if (suffixMode === 'BSE') return `${sym}.BO`;
  if (suffixMode === 'MCX') return `${sym}.MCX`;
  return sym;
}
