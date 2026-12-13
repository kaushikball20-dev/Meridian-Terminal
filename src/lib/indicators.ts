import type { Candle, EnrichedCandle, Exchange, IndicatorConfig, ScannerSignal, Timeframe } from '../types/market';

function calculateEMA(values: (number | null)[], period: number): (number | null)[] {
  const result: (number | null)[] = new Array(values.length).fill(null);
  if (period <= 0 || values.length < period) return result;

  const k = 2 / (period + 1);
  let firstValidIdx = -1;
  let sum = 0;
  let count = 0;

  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v === null || Number.isNaN(v)) {
      sum = 0;
      count = 0;
      continue;
    }
    sum += v;
    count++;
    if (count === period) {
      firstValidIdx = i;
      result[i] = sum / period;
      break;
    }
  }

  if (firstValidIdx === -1) return result;

  for (let i = firstValidIdx + 1; i < values.length; i++) {
    const v = values[i];
    const prev = result[i - 1];
    if (v !== null && prev !== null) {
      result[i] = v * k + prev * (1 - k);
    }
  }

  return result;
}

export function enrichCandles(
  candles: Candle[],
  config: IndicatorConfig
): EnrichedCandle[] {
  const n = candles.length;
  if (n === 0) return [];

  const atrPeriod = Math.max(2, Math.min(50, config.superTrendPeriod || 10));
  const multiplier = Math.max(0.5, Math.min(10, config.superTrendMultiplier || 3));
  const fastPeriod = Math.max(2, Math.min(50, config.macdFast || 12));
  const slowPeriod = Math.max(fastPeriod + 1, Math.min(100, config.macdSlow || 26));
  const signalPeriod = Math.max(2, Math.min(50, config.macdSignal || 9));
  const rsiPeriod = Math.max(2, Math.min(50, config.rsiPeriod || 14));
  const volMaPeriod = Math.max(5, Math.min(100, config.volumeMaPeriod || 20));

  // 1. True Range & Wilder ATR
  const tr: number[] = new Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    const c = candles[i];
    if (i === 0) {
      tr[i] = c.high - c.low;
    } else {
      const prevClose = candles[i - 1].close;
      tr[i] = Math.max(
        c.high - c.low,
        Math.abs(c.high - prevClose),
        Math.abs(c.low - prevClose)
      );
    }
  }

  const atr: (number | null)[] = new Array(n).fill(null);
  if (n >= atrPeriod) {
    let trSum = 0;
    for (let i = 0; i < atrPeriod; i++) trSum += tr[i];
    atr[atrPeriod - 1] = trSum / atrPeriod;
    for (let i = atrPeriod; i < n; i++) {
      const prevAtr = atr[i - 1]!;
      atr[i] = (prevAtr * (atrPeriod - 1) + tr[i]) / atrPeriod;
    }
  }

  // 2. SuperTrend
  const superTrend: (number | null)[] = new Array(n).fill(null);
  const superTrendTrend: (1 | -1 | null)[] = new Array(n).fill(null);
  const superTrendFlip: ('BULL' | 'BEAR' | null)[] = new Array(n).fill(null);
  const finalUpper: (number | null)[] = new Array(n).fill(null);
  const finalLower: (number | null)[] = new Array(n).fill(null);

  for (let i = 0; i < n; i++) {
    const a = atr[i];
    if (a === null) continue;
    const c = candles[i];
    const hl2 = (c.high + c.low) / 2;
    const basicUpper = hl2 + multiplier * a;
    const basicLower = hl2 - multiplier * a;

    if (i === 0 || finalUpper[i - 1] === null || finalLower[i - 1] === null) {
      finalUpper[i] = basicUpper;
      finalLower[i] = basicLower;
      const initialTrend: 1 | -1 = c.close >= hl2 ? 1 : -1;
      superTrendTrend[i] = initialTrend;
      superTrend[i] = initialTrend === 1 ? finalLower[i] : finalUpper[i];
      continue;
    }

    const prevClose = candles[i - 1].close;
    const prevUpper = finalUpper[i - 1]!;
    const prevLower = finalLower[i - 1]!;
    const prevTrend = superTrendTrend[i - 1]!;

    const fub = basicUpper < prevUpper || prevClose > prevUpper ? basicUpper : prevUpper;
    const flb = basicLower > prevLower || prevClose < prevLower ? basicLower : prevLower;

    finalUpper[i] = fub;
    finalLower[i] = flb;

    let currentTrend: 1 | -1 = prevTrend;
    if (prevTrend === 1 && c.close < flb) {
      currentTrend = -1;
    } else if (prevTrend === -1 && c.close > fub) {
      currentTrend = 1;
    }

    superTrendTrend[i] = currentTrend;
    superTrend[i] = currentTrend === 1 ? flb : fub;

    if (currentTrend !== prevTrend) {
      superTrendFlip[i] = currentTrend === 1 ? 'BULL' : 'BEAR';
    }
  }

  // 3. MACD
  const closes = candles.map((c) => c.close);
  const emaFast = calculateEMA(closes, fastPeriod);
  const emaSlow = calculateEMA(closes, slowPeriod);
  const macdLine: (number | null)[] = closes.map((_, i) =>
    emaFast[i] !== null && emaSlow[i] !== null ? emaFast[i]! - emaSlow[i]! : null
  );
  const signalLine = calculateEMA(macdLine, signalPeriod);
  const histogram: (number | null)[] = macdLine.map((m, i) =>
    m !== null && signalLine[i] !== null ? m - signalLine[i]! : null
  );
  const macdCross: ('BULL' | 'BEAR' | null)[] = new Array(n).fill(null);

  for (let i = 1; i < n; i++) {
    const prevH = histogram[i - 1];
    const currH = histogram[i];
    if (prevH !== null && currH !== null) {
      if (prevH <= 0 && currH > 0) macdCross[i] = 'BULL';
      else if (prevH >= 0 && currH < 0) macdCross[i] = 'BEAR';
    }
  }

  // 3b. Relative Strength Index (Wilder's RSI)
  const rsi: (number | null)[] = new Array(n).fill(null);
  if (n > rsiPeriod) {
    let gainSum = 0;
    let lossSum = 0;
    for (let i = 1; i <= rsiPeriod; i++) {
      const diff = closes[i] - closes[i - 1];
      if (diff >= 0) gainSum += diff;
      else lossSum += Math.abs(diff);
    }
    let avgGain = gainSum / rsiPeriod;
    let avgLoss = lossSum / rsiPeriod;
    rsi[rsiPeriod] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);

    for (let i = rsiPeriod + 1; i < n; i++) {
      const diff = closes[i] - closes[i - 1];
      const gain = diff > 0 ? diff : 0;
      const loss = diff < 0 ? Math.abs(diff) : 0;
      avgGain = (avgGain * (rsiPeriod - 1) + gain) / rsiPeriod;
      avgLoss = (avgLoss * (rsiPeriod - 1) + loss) / rsiPeriod;
      rsi[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
    }
  }

  // 4. Volume SMA & RVOL
  const volumeSma: (number | null)[] = new Array(n).fill(null);
  const rvol: (number | null)[] = new Array(n).fill(null);
  let volWindowSum = 0;
  for (let i = 0; i < n; i++) {
    volWindowSum += candles[i].volume;
    if (i >= volMaPeriod) {
      volWindowSum -= candles[i - volMaPeriod].volume;
    }
    const denom = Math.min(i + 1, volMaPeriod);
    const avg = volWindowSum / denom;
    volumeSma[i] = avg;
    rvol[i] = avg > 0 ? candles[i].volume / avg : 1;
  }

  // 5. Rolling 20-bar Donchian High/Low + Heikin-Ashi + Breakout/Breakdown Signals
  const lookback = 20;
  const enriched: EnrichedCandle[] = [];
  let lastSignalBar = -10;

  for (let i = 0; i < n; i++) {
    const c = candles[i];

    // Heikin-Ashi
    const haClose = (c.open + c.high + c.low + c.close) / 4;
    const haOpen =
      i === 0
        ? (c.open + c.close) / 2
        : (enriched[i - 1].haOpen + enriched[i - 1].haClose) / 2;
    const haHigh = Math.max(c.high, haOpen, haClose);
    const haLow = Math.min(c.low, haOpen, haClose);

    // Prior 20-bar Resistance / Support (excluding current bar for true breakout test)
    let resistance20: number | null = null;
    let support20: number | null = null;
    if (i >= 5) {
      const start = Math.max(0, i - lookback);
      let maxH = -Infinity;
      let minL = Infinity;
      for (let j = start; j < i; j++) {
        if (candles[j].high > maxH) maxH = candles[j].high;
        if (candles[j].low < minL) minL = candles[j].low;
      }
      resistance20 = maxH;
      support20 = minL;
    }

    let signal: 'BREAKOUT' | 'BREAKDOWN' | null = null;
    let signalReason: string | null = null;

    if (
      i >= lookback &&
      i - lastSignalBar >= 3 &&
      resistance20 !== null &&
      support20 !== null
    ) {
      const prevClose = candles[i - 1].close;
      const stTrend = superTrendTrend[i];
      const stFlip = superTrendFlip[i];
      const mVal = macdLine[i];
      const sVal = signalLine[i];
      const hVal = histogram[i];
      const relVol = rvol[i] ?? 1;

      const macdBullish = mVal !== null && sVal !== null ? mVal >= sVal || (hVal !== null && hVal > 0) : true;
      const macdBearish = mVal !== null && sVal !== null ? mVal <= sVal || (hVal !== null && hVal < 0) : true;

      // Breakout condition
      const priceBreakout = c.close > resistance20 && prevClose <= resistance20 * 1.002;
      const stBreakout = stFlip === 'BULL' && c.close >= resistance20 * 0.992 && relVol >= 1.1;

      if ((priceBreakout || stBreakout) && stTrend === 1 && macdBullish && relVol >= 1.05) {
        signal = 'BREAKOUT';
        signalReason = priceBreakout
          ? `Closed above ${lookback}-bar resistance (${resistance20.toFixed(2)}) with SuperTrend bullish & ${relVol.toFixed(2)}x volume`
          : `SuperTrend bullish flip near resistance (${resistance20.toFixed(2)}) with ${relVol.toFixed(2)}x volume`;
        lastSignalBar = i;
      } else {
        // Breakdown condition
        const priceBreakdown = c.close < support20 && prevClose >= support20 * 0.998;
        const stBreakdown = stFlip === 'BEAR' && c.close <= support20 * 1.008 && relVol >= 1.1;

        if ((priceBreakdown || stBreakdown) && stTrend === -1 && macdBearish && relVol >= 1.05) {
          signal = 'BREAKDOWN';
          signalReason = priceBreakdown
            ? `Closed below ${lookback}-bar support (${support20.toFixed(2)}) with SuperTrend bearish & ${relVol.toFixed(2)}x volume`
            : `SuperTrend bearish flip near support (${support20.toFixed(2)}) with ${relVol.toFixed(2)}x volume`;
          lastSignalBar = i;
        }
      }
    }

    enriched.push({
      ...c,
      haOpen,
      haHigh,
      haLow,
      haClose,
      superTrend: superTrend[i],
      superTrendTrend: superTrendTrend[i],
      superTrendFlip: superTrendFlip[i],
      macd: macdLine[i],
      macdSignal: signalLine[i],
      macdHistogram: histogram[i],
      macdCross: macdCross[i],
      rsi: rsi[i],
      volumeSma: volumeSma[i],
      rvol: rvol[i],
      resistance20,
      support20,
      signal,
      signalReason,
    });
  }

  return enriched;
}

export function extractLatestSignal(
  symbol: string,
  name: string,
  exchange: Exchange,
  timeframe: Timeframe,
  enriched: EnrichedCandle[]
): ScannerSignal | null {
  if (enriched.length < 25) return null;

  // Look for an explicit breakout/breakdown in the last 5 bars first
  for (let i = enriched.length - 1; i >= Math.max(0, enriched.length - 5); i--) {
    const bar = enriched[i];
    if (bar.signal) {
      const macdBull = (bar.macd ?? 0) >= (bar.macdSignal ?? 0);
      return {
        id: `${symbol}-${timeframe}-${bar.time}`,
        symbol,
        name,
        exchange,
        timeframe,
        type: bar.signal,
        price: bar.close,
        triggerLevel: bar.signal === 'BREAKOUT' ? (bar.resistance20 ?? bar.high) : (bar.support20 ?? bar.low),
        superTrendTrend: bar.superTrendTrend ?? (bar.signal === 'BREAKOUT' ? 1 : -1),
        macdState: macdBull ? 'BULLISH' : 'BEARISH',
        rvol: bar.rvol ?? 1,
        strength: (bar.rvol ?? 1) >= 1.4 ? 'Confirmed' : 'Strong',
        reason: bar.signalReason ?? '',
        candleTime: bar.time,
      };
    }
  }

  // Otherwise check if latest candle is testing / pressing near breakout or breakdown
  const latest = enriched[enriched.length - 1];
  if (latest.resistance20 && latest.support20 && latest.superTrendTrend) {
    const macdBull = (latest.macd ?? 0) >= (latest.macdSignal ?? 0);
    if (latest.superTrendTrend === 1 && latest.close >= latest.resistance20 * 0.996 && macdBull) {
      return {
        id: `${symbol}-${timeframe}-watch-${latest.time}`,
        symbol,
        name,
        exchange,
        timeframe,
        type: 'BREAKOUT',
        price: latest.close,
        triggerLevel: latest.resistance20,
        superTrendTrend: 1,
        macdState: 'BULLISH',
        rvol: latest.rvol ?? 1,
        strength: 'Strong',
        reason: `Testing 20-bar resistance (${latest.resistance20.toFixed(2)}) in SuperTrend uptrend`,
        candleTime: latest.time,
      };
    }
    if (latest.superTrendTrend === -1 && latest.close <= latest.support20 * 1.004 && !macdBull) {
      return {
        id: `${symbol}-${timeframe}-watch-${latest.time}`,
        symbol,
        name,
        exchange,
        timeframe,
        type: 'BREAKDOWN',
        price: latest.close,
        triggerLevel: latest.support20,
        superTrendTrend: -1,
        macdState: 'BEARISH',
        rvol: latest.rvol ?? 1,
        strength: 'Strong',
        reason: `Pressing 20-bar support (${latest.support20.toFixed(2)}) in SuperTrend downtrend`,
        candleTime: latest.time,
      };
    }
  }

  return null;
}
