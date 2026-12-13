import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

type Timeframe = '45m' | '1d';
type Exchange = 'NSE' | 'BSE' | 'MCX';

interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

interface MarketQuote {
  symbol: string;
  name: string;
  exchange: Exchange;
  currency: 'INR' | 'USD';
  price: number;
  previousClose: number;
  change: number;
  changePercent: number;
  dayHigh: number;
  dayLow: number;
  volume: number;
  avgVolume: number;
  rvol: number;
  source: 'Yahoo Finance' | 'Simulated Feed';
  updatedAt: number;
}

interface CachedChart {
  symbol: string;
  name: string;
  exchange: Exchange;
  currency: 'INR' | 'USD';
  timeframe: Timeframe;
  source: 'Yahoo Finance' | 'Simulated Feed';
  quote: MarketQuote;
  candles: Candle[];
  fetchedAt: number;
}

interface McxSpec {
  name: string;
  yahooUnderlying: string;
  unitFactor: number;
  fallbackInrPrice: number;
  vol: number;
  avgVol: number;
}

const MCX_CONTRACTS: Record<string, McxSpec> = {
  'GOLD.MCX': {
    name: 'MCX Gold (10g)',
    yahooUnderlying: 'GC=F',
    unitFactor: (10 / 31.1035) * 1.06,
    fallbackInrPrice: 77450,
    vol: 0.011,
    avgVol: 14500,
  },
  'GOLDM.MCX': {
    name: 'MCX Gold Mini (10g)',
    yahooUnderlying: 'GC=F',
    unitFactor: (10 / 31.1035) * 1.06,
    fallbackInrPrice: 77420,
    vol: 0.011,
    avgVol: 21000,
  },
  'SILVER.MCX': {
    name: 'MCX Silver (1kg)',
    yahooUnderlying: 'SI=F',
    unitFactor: (1000 / 31.1035) * 1.06,
    fallbackInrPrice: 91800,
    vol: 0.019,
    avgVol: 28000,
  },
  'SILVERM.MCX': {
    name: 'MCX Silver Mini (1kg)',
    yahooUnderlying: 'SI=F',
    unitFactor: (1000 / 31.1035) * 1.06,
    fallbackInrPrice: 91760,
    vol: 0.019,
    avgVol: 34000,
  },
  'CRUDEOIL.MCX': {
    name: 'MCX Crude Oil (bbl)',
    yahooUnderlying: 'CL=F',
    unitFactor: 1.0,
    fallbackInrPrice: 5980,
    vol: 0.024,
    avgVol: 62000,
  },
  'NATURALGAS.MCX': {
    name: 'MCX Natural Gas (MMBtu)',
    yahooUnderlying: 'NG=F',
    unitFactor: 1.0,
    fallbackInrPrice: 274.5,
    vol: 0.036,
    avgVol: 112000,
  },
  'COPPER.MCX': {
    name: 'MCX Copper (1kg)',
    yahooUnderlying: 'HG=F',
    unitFactor: 2.20462,
    fallbackInrPrice: 814.2,
    vol: 0.016,
    avgVol: 18500,
  },
  'ZINC.MCX': {
    name: 'MCX Zinc (1kg)',
    yahooUnderlying: '',
    unitFactor: 1.0,
    fallbackInrPrice: 278.4,
    vol: 0.015,
    avgVol: 9800,
  },
  'ALUMINIUM.MCX': {
    name: 'MCX Aluminium (1kg)',
    yahooUnderlying: '',
    unitFactor: 1.0,
    fallbackInrPrice: 243.6,
    vol: 0.014,
    avgVol: 8200,
  },
  'LEAD.MCX': {
    name: 'MCX Lead (1kg)',
    yahooUnderlying: '',
    unitFactor: 1.0,
    fallbackInrPrice: 181.9,
    vol: 0.012,
    avgVol: 5400,
  },
};

const REFERENCE_INDIAN_EQUITIES: Record<
  string,
  { name: string; exchange: Exchange; price: number; vol: number; avgVol: number }
> = {
  'RELIANCE.NS': { name: 'Reliance Industries', exchange: 'NSE', price: 1284.5, vol: 0.015, avgVol: 14200000 },
  'TCS.NS': { name: 'Tata Consultancy Services', exchange: 'NSE', price: 4182.0, vol: 0.013, avgVol: 2450000 },
  'HDFCBANK.NS': { name: 'HDFC Bank Ltd.', exchange: 'NSE', price: 1796.4, vol: 0.014, avgVol: 16800000 },
  'INFY.NS': { name: 'Infosys Limited', exchange: 'NSE', price: 1938.2, vol: 0.016, avgVol: 7100000 },
  'ICICIBANK.NS': { name: 'ICICI Bank Ltd.', exchange: 'NSE', price: 1324.8, vol: 0.015, avgVol: 11500000 },
  'SBIN.NS': { name: 'State Bank of India', exchange: 'NSE', price: 848.6, vol: 0.018, avgVol: 18400000 },
  'TATAMOTORS.NS': { name: 'Tata Motors Ltd.', exchange: 'NSE', price: 794.3, vol: 0.022, avgVol: 13600000 },
  'BHARTIARTL.NS': { name: 'Bharti Airtel Ltd.', exchange: 'NSE', price: 1642.5, vol: 0.015, avgVol: 6200000 },
  'LT.NS': { name: 'Larsen & Toubro', exchange: 'NSE', price: 3812.0, vol: 0.016, avgVol: 2900000 },
  'ITC.NS': { name: 'ITC Limited', exchange: 'NSE', price: 472.4, vol: 0.012, avgVol: 14900000 },
  '^NSEI': { name: 'NIFTY 50 Index', exchange: 'NSE', price: 24610.0, vol: 0.009, avgVol: 280000000 },
  '^NSEBANK': { name: 'NIFTY Bank Index', exchange: 'NSE', price: 52840.0, vol: 0.011, avgVol: 140000000 },
  'RELIANCE.BO': { name: 'Reliance Industries (BSE)', exchange: 'BSE', price: 1284.1, vol: 0.015, avgVol: 920000 },
  'TCS.BO': { name: 'TCS Ltd. (BSE)', exchange: 'BSE', price: 4180.5, vol: 0.013, avgVol: 195000 },
  'HDFCBANK.BO': { name: 'HDFC Bank (BSE)', exchange: 'BSE', price: 1795.9, vol: 0.014, avgVol: 840000 },
  'INFY.BO': { name: 'Infosys (BSE)', exchange: 'BSE', price: 1937.6, vol: 0.016, avgVol: 410000 },
  'SBIN.BO': { name: 'State Bank of India (BSE)', exchange: 'BSE', price: 848.2, vol: 0.018, avgVol: 1250000 },
  '^BSESN': { name: 'BSE SENSEX Index', exchange: 'BSE', price: 81425.0, vol: 0.009, avgVol: 12000000 },
};

const chartCache = new Map<string, CachedChart>();
const liveQuotes = new Map<string, MarketQuote>();
let cachedUsdInr = { rate: 84.85, fetchedAt: 0 };

function isValidSymbol(symbol: string): boolean {
  return /^[A-Z0-9.\-^=:]{1,20}$/.test(symbol);
}

function normalizeSymbol(raw: string): string {
  const sym = raw.trim().toUpperCase();
  if (sym.startsWith('MCX:')) {
    return `${sym.slice(4)}.MCX`;
  }
  if (sym.startsWith('NSE:')) {
    return `${sym.slice(4)}.NS`;
  }
  if (sym.startsWith('BSE:')) {
    return `${sym.slice(4)}.BO`;
  }
  if (['GOLD', 'GOLDM', 'SILVER', 'SILVERM', 'CRUDEOIL', 'NATURALGAS', 'COPPER', 'ZINC', 'ALUMINIUM', 'LEAD'].includes(sym)) {
    return `${sym}.MCX`;
  }
  return sym;
}

function detectExchange(symbol: string): Exchange {
  if (symbol.endsWith('.BO') || symbol === '^BSESN') return 'BSE';
  if (symbol.endsWith('.MCX') || symbol in MCX_CONTRACTS) return 'MCX';
  return 'NSE';
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function createPrng(seed: number): () => number {
  let state = (seed % 2147483646) + 1;
  return () => {
    state = (state * 16807) % 2147483647;
    return (state - 1) / 2147483646;
  };
}

async function getUsdInrRate(): Promise<number> {
  if (Date.now() - cachedUsdInr.fetchedAt < 600_000) {
    return cachedUsdInr.rate;
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch('https://query1.finance.yahoo.com/v8/finance/chart/USDINR=X?interval=1d&range=5d', {
      headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (res.ok) {
      const json = await res.json();
      const price = json?.chart?.result?.[0]?.meta?.regularMarketPrice;
      if (typeof price === 'number' && price > 50 && price < 150) {
        cachedUsdInr = { rate: price, fetchedAt: Date.now() };
        return price;
      }
    }
  } catch {
    // Keep cached rate
  }
  return cachedUsdInr.rate;
}

function mergeBarsTo45m(bars: Candle[]): Candle[] {
  if (bars.length === 0) return [];
  const out: Candle[] = [];
  let group: Candle[] = [];
  let activeDay = '';

  const flushGroup = () => {
    if (group.length === 0) return;
    let hi = group[0].high;
    let lo = group[0].low;
    let vol = 0;
    for (const item of group) {
      if (item.high > hi) hi = item.high;
      if (item.low < lo) lo = item.low;
      vol += item.volume;
    }
    out.push({
      time: group[0].time,
      open: group[0].open,
      high: hi,
      low: lo,
      close: group[group.length - 1].close,
      volume: vol,
    });
    group = [];
  };

  for (const bar of bars) {
    const dt = new Date(bar.time * 1000);
    const istMs = dt.getTime() + 19800 * 1000;
    const istDate = new Date(istMs);
    const dayKey = `${istDate.getUTCFullYear()}-${istDate.getUTCMonth()}-${istDate.getUTCDate()}`;
    if (activeDay && dayKey !== activeDay) {
      flushGroup();
    }
    activeDay = dayKey;
    group.push(bar);
    if (group.length === 3) {
      flushGroup();
    }
  }
  flushGroup();
  return out;
}

function buildSimulatedChart(symbol: string, timeframe: Timeframe): CachedChart {
  const exchange = detectExchange(symbol);
  const mcx = MCX_CONTRACTS[symbol];
  const ref = REFERENCE_INDIAN_EQUITIES[symbol];
  const seed = hashSeed(`${symbol}:${timeframe}`);
  const rand = createPrng(seed);

  const name = mcx?.name ?? ref?.name ?? `${symbol.replace(/\.(NS|BO|MCX)$/, '')} (${exchange})`;
  const basePrice = mcx?.fallbackInrPrice ?? ref?.price ?? 250 + (seed % 2400);
  const dailyVol = mcx?.vol ?? ref?.vol ?? 0.018;
  const avgDailyVol = mcx?.avgVol ?? ref?.avgVol ?? 3200000;

  const count = timeframe === '45m' ? 140 : 180;
  const stepSec = timeframe === '45m' ? 2700 : 86400;
  const stepVol = timeframe === '45m' ? dailyVol * 0.36 : dailyVol;
  const baseVol = timeframe === '45m' ? avgDailyVol / 8.5 : avgDailyVol;

  const nowSec = Math.floor(Date.now() / 1000);
  const endSec = nowSec - (nowSec % stepSec);
  const candles: Candle[] = [];

  let price = basePrice * (0.93 + rand() * 0.09);
  const isBullishBias = seed % 2 === 0;

  for (let i = 0; i < count; i++) {
    const time = endSec - (count - 1 - i) * stepSec;
    let drift = isBullishBias ? 0.0006 : -0.0004;
    let volMult = 0.75 + rand() * 0.65;

    if (i > count - 34 && i < count - 9) {
      drift = (rand() - 0.5) * 0.002;
      volMult = 0.65 + rand() * 0.35;
    } else if (i >= count - 9) {
      drift = isBullishBias ? 0.005 : -0.0047;
      volMult = 1.28 + rand() * 0.72;
    }

    const shock = (rand() - 0.49) * stepVol * 1.4;
    const open = price;
    const close = Math.max(1.5, open * (1 + drift + shock));
    const upperWick = Math.abs(rand() * stepVol * 0.7) * open;
    const lowerWick = Math.abs(rand() * stepVol * 0.7) * open;
    const high = Math.max(open, close) + upperWick;
    const low = Math.max(0.5, Math.min(open, close) - lowerWick);
    const volume = Math.round(baseVol * volMult);

    candles.push({
      time,
      open: Number(open.toFixed(2)),
      high: Number(high.toFixed(2)),
      low: Number(low.toFixed(2)),
      close: Number(close.toFixed(2)),
      volume,
    });
    price = close;
  }

  const last = candles[candles.length - 1];
  const prev = candles[candles.length - 2] ?? last;
  const change = last.close - prev.close;
  const changePercent = prev.close > 0 ? (change / prev.close) * 100 : 0;
  const recent = candles.slice(-20);
  const avgVol = recent.reduce((sum, bar) => sum + bar.volume, 0) / recent.length;

  const quote: MarketQuote = {
    symbol,
    name,
    exchange,
    currency: 'INR',
    price: last.close,
    previousClose: prev.close,
    change: Number(change.toFixed(2)),
    changePercent: Number(changePercent.toFixed(2)),
    dayHigh: Number(Math.max(...candles.slice(-8).map((c) => c.high)).toFixed(2)),
    dayLow: Number(Math.min(...candles.slice(-8).map((c) => c.low)).toFixed(2)),
    volume: last.volume,
    avgVolume: Math.round(avgVol),
    rvol: avgVol > 0 ? Number((last.volume / avgVol).toFixed(2)) : 1,
    source: 'Simulated Feed',
    updatedAt: Date.now(),
  };

  return {
    symbol,
    name,
    exchange,
    currency: 'INR',
    timeframe,
    source: 'Simulated Feed',
    quote,
    candles,
    fetchedAt: Date.now(),
  };
}

async function fetchChartData(rawSymbol: string, timeframe: Timeframe): Promise<CachedChart> {
  const symbol = normalizeSymbol(rawSymbol);
  const exchange = detectExchange(symbol);
  const key = `${symbol}:${timeframe}`;
  const cached = chartCache.get(key);
  const ttlMs = timeframe === '45m' ? 45000 : 120000;
  if (cached && Date.now() - cached.fetchedAt < ttlMs) {
    return cached;
  }

  const mcxSpec = MCX_CONTRACTS[symbol];
  if (mcxSpec && !mcxSpec.yahooUnderlying) {
    const fallback = buildSimulatedChart(symbol, timeframe);
    chartCache.set(key, fallback);
    if (!liveQuotes.has(symbol)) liveQuotes.set(symbol, fallback.quote);
    return fallback;
  }

  const yahooSymbol = mcxSpec ? mcxSpec.yahooUnderlying : symbol;
  const interval = timeframe === '45m' ? '15m' : '1d';
  const range = timeframe === '45m' ? '1mo' : '1y';
  const endpoint = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSymbol)}?interval=${interval}&range=${range}&includePrePost=false`;

  try {
    const usdInr = mcxSpec ? await getUsdInrRate() : 1;
    const priceMultiplier = mcxSpec ? mcxSpec.unitFactor * usdInr : 1;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(endpoint, {
      headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' },
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

    const json = await res.json();
    const result = json?.chart?.result?.[0];
    if (!result || !Array.isArray(result.timestamp) || !result.indicators?.quote?.[0]) {
      throw new Error('Malformed chart response');
    }

    const meta = result.meta ?? {};
    const timestamps: number[] = result.timestamp;
    const q = result.indicators.quote[0];
    const parsed: Candle[] = [];

    for (let i = 0; i < timestamps.length; i++) {
      const o = q.open?.[i];
      const h = q.high?.[i];
      const l = q.low?.[i];
      const c = q.close?.[i];
      const v = q.volume?.[i] ?? 0;
      if (
        typeof o === 'number' &&
        typeof h === 'number' &&
        typeof l === 'number' &&
        typeof c === 'number' &&
        Number.isFinite(o) &&
        Number.isFinite(c)
      ) {
        parsed.push({
          time: timestamps[i],
          open: Number((o * priceMultiplier).toFixed(2)),
          high: Number((h * priceMultiplier).toFixed(2)),
          low: Number((l * priceMultiplier).toFixed(2)),
          close: Number((c * priceMultiplier).toFixed(2)),
          volume: Math.round(v),
        });
      }
    }

    const candles = timeframe === '45m' ? mergeBarsTo45m(parsed) : parsed;
    if (candles.length < 25) {
      throw new Error('Not enough candles');
    }

    const latest = candles[candles.length - 1];
    const prev = candles[candles.length - 2] ?? latest;
    const price =
      typeof meta.regularMarketPrice === 'number'
        ? Number((meta.regularMarketPrice * priceMultiplier).toFixed(2))
        : latest.close;

    let fallbackPrevClose = prev.close;
    if (timeframe === '45m') {
      const latestDay = new Date(latest.time * 1000 + 19800 * 1000).toISOString().slice(0, 10);
      for (let i = candles.length - 2; i >= 0; i--) {
        const d = new Date(candles[i].time * 1000 + 19800 * 1000).toISOString().slice(0, 10);
        if (d !== latestDay) {
          fallbackPrevClose = candles[i].close;
          break;
        }
      }
    }

    const previousClose =
      typeof meta.previousClose === 'number'
        ? Number((meta.previousClose * priceMultiplier).toFixed(2))
        : fallbackPrevClose;
    const change = price - previousClose;
    const changePercent = previousClose > 0 ? (change / previousClose) * 100 : 0;

    const volSlice = candles.slice(-20);
    const avgVolume = Math.round(volSlice.reduce((sum, b) => sum + b.volume, 0) / volSlice.length);

    const displayName =
      mcxSpec?.name ||
      REFERENCE_INDIAN_EQUITIES[symbol]?.name ||
      meta.shortName ||
      meta.longName ||
      symbol;

    const currency: 'INR' | 'USD' =
      mcxSpec || exchange === 'NSE' || exchange === 'BSE' || meta.currency === 'INR'
        ? 'INR'
        : 'USD';

    const quote: MarketQuote = {
      symbol,
      name: displayName,
      exchange,
      currency,
      price,
      previousClose,
      change: Number(change.toFixed(2)),
      changePercent: Number(changePercent.toFixed(2)),
      dayHigh:
        typeof meta.regularMarketDayHigh === 'number'
          ? Number((meta.regularMarketDayHigh * priceMultiplier).toFixed(2))
          : latest.high,
      dayLow:
        typeof meta.regularMarketDayLow === 'number'
          ? Number((meta.regularMarketDayLow * priceMultiplier).toFixed(2))
          : latest.low,
      volume: typeof meta.regularMarketVolume === 'number' ? Math.round(meta.regularMarketVolume) : latest.volume,
      avgVolume,
      rvol: avgVolume > 0 ? Number((latest.volume / avgVolume).toFixed(2)) : 1,
      source: 'Yahoo Finance',
      updatedAt: Date.now(),
    };

    const entry: CachedChart = {
      symbol,
      name: quote.name,
      exchange,
      currency,
      timeframe,
      source: 'Yahoo Finance',
      quote,
      candles,
      fetchedAt: Date.now(),
    };

    chartCache.set(key, entry);
    liveQuotes.set(symbol, quote);
    return entry;
  } catch {
    const fallback = buildSimulatedChart(symbol, timeframe);
    chartCache.set(key, fallback);
    if (!liveQuotes.has(symbol)) {
      liveQuotes.set(symbol, fallback.quote);
    }
    return fallback;
  }
}

async function getQuotes(symbols: string[]): Promise<MarketQuote[]> {
  const clean = symbols.map(normalizeSymbol).filter(isValidSymbol).slice(0, 30);
  return Promise.all(
    clean.map(async (sym) => {
      const existing = liveQuotes.get(sym);
      if (existing && Date.now() - existing.updatedAt < 15000) {
        return existing;
      }
      const chart = await fetchChartData(sym, '1d');
      return chart.quote;
    })
  );
}

function tickQuote(quote: MarketQuote): MarketQuote {
  const deltaPct = (Math.random() - 0.495) * 0.0022;
  const price = Math.max(0.5, Number((quote.price * (1 + deltaPct)).toFixed(2)));
  const change = Number((price - quote.previousClose).toFixed(2));
  const changePercent = quote.previousClose > 0 ? Number(((change / quote.previousClose) * 100).toFixed(2)) : 0;
  const volDelta = Math.max(1, Math.round((quote.avgVolume / 380) * (0.4 + Math.random())));
  const volume = quote.volume + volDelta;

  const updated: MarketQuote = {
    ...quote,
    price,
    change,
    changePercent,
    dayHigh: Math.max(quote.dayHigh, price),
    dayLow: Math.min(quote.dayLow, price),
    volume,
    rvol: quote.avgVolume > 0 ? Number((volume / quote.avgVolume).toFixed(2)) : quote.rvol,
    updatedAt: Date.now(),
  };
  liveQuotes.set(quote.symbol, updated);
  return updated;
}

async function main() {
  const app = express();
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, timestamp: Date.now() });
  });

  app.get('/api/market/candles', async (req, res) => {
    const symbol = normalizeSymbol(String(req.query.symbol ?? 'RELIANCE.NS'));
    const tfRaw = String(req.query.timeframe ?? '45m').trim().toLowerCase();
    if (!isValidSymbol(symbol)) {
      res.status(400).json({ error: 'Invalid ticker symbol.' });
      return;
    }
    const timeframe: Timeframe = tfRaw === '1d' ? '1d' : '45m';
    const data = await fetchChartData(symbol, timeframe);
    res.json({
      symbol: data.symbol,
      name: data.name,
      exchange: data.exchange,
      currency: data.currency,
      timeframe: data.timeframe,
      source: data.source,
      quote: liveQuotes.get(data.symbol) ?? data.quote,
      candles: data.candles,
    });
  });

  app.get('/api/market/quotes', async (req, res) => {
    const raw = String(
      req.query.symbols ?? 'RELIANCE.NS,TCS.NS,HDFCBANK.NS,^NSEI,RELIANCE.BO,^BSESN,GOLD.MCX,SILVER.MCX,CRUDEOIL.MCX'
    );
    const symbols = raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const quotes = await getQuotes(symbols);
    res.json({ quotes });
  });

  app.get('/api/market/stream', async (req, res) => {
    const raw = String(
      req.query.symbols ?? 'RELIANCE.NS,TCS.NS,HDFCBANK.NS,^NSEI,RELIANCE.BO,^BSESN,GOLD.MCX,SILVER.MCX,CRUDEOIL.MCX'
    );
    const symbols = raw
      .split(',')
      .map(normalizeSymbol)
      .filter(isValidSymbol)
      .slice(0, 30);

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const snapshot = await getQuotes(symbols);
    res.write(`data: ${JSON.stringify({ type: 'snapshot', quotes: snapshot })}\n\n`);

    const timer = setInterval(() => {
      const updates: MarketQuote[] = [];
      for (const sym of symbols) {
        const q = liveQuotes.get(sym);
        if (q) {
          updates.push(tickQuote(q));
        }
      }
      if (updates.length > 0) {
        res.write(`data: ${JSON.stringify({ type: 'tick', quotes: updates })}\n\n`);
      }
    }, 2500);

    req.on('close', () => {
      clearInterval(timer);
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT ?? 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${port}`);
  });
}

main().catch((err) => {
  console.error('Fatal server error:', err);
  process.exit(1);
});
