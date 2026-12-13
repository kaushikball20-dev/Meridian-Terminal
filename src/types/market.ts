export type Timeframe = '45m' | '1d';

export type Exchange = 'NSE' | 'BSE' | 'MCX';

export type ChartStyle = 'candlestick' | 'hollow' | 'heikin_ashi' | 'line' | 'area';

export type ChartPalette = 'emerald_crimson' | 'cobalt_amber';

export interface Candle {
  time: number; // Unix timestamp in seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface IndicatorConfig {
  superTrendEnabled: boolean;
  superTrendPeriod: number;
  superTrendMultiplier: number;
  macdEnabled: boolean;
  macdFast: number;
  macdSlow: number;
  macdSignal: number;
  rsiEnabled: boolean;
  rsiPeriod: number;
  rsiOverbought: number;
  rsiOversold: number;
  volumeEnabled: boolean;
  volumeMaPeriod: number;
  showBreakoutLevels: boolean;
  showGrid: boolean;
}

export interface EnrichedCandle extends Candle {
  haOpen: number;
  haHigh: number;
  haLow: number;
  haClose: number;
  superTrend: number | null;
  superTrendTrend: 1 | -1 | null;
  superTrendFlip: 'BULL' | 'BEAR' | null;
  macd: number | null;
  macdSignal: number | null;
  macdHistogram: number | null;
  macdCross: 'BULL' | 'BEAR' | null;
  rsi: number | null;
  volumeSma: number | null;
  rvol: number | null;
  resistance20: number | null;
  support20: number | null;
  signal: 'BREAKOUT' | 'BREAKDOWN' | null;
  signalReason: string | null;
}

export interface MarketQuote {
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

export interface ScannerSignal {
  id: string;
  symbol: string;
  name: string;
  exchange: Exchange;
  timeframe: Timeframe;
  type: 'BREAKOUT' | 'BREAKDOWN';
  price: number;
  triggerLevel: number;
  superTrendTrend: 1 | -1;
  macdState: 'BULLISH' | 'BEARISH';
  rvol: number;
  strength: 'Strong' | 'Confirmed';
  reason: string;
  candleTime: number;
}

export interface PortfolioHolding {
  id: string;
  symbol: string;
  shares: number;
  avgCost: number;
  purchasedAt: string;
  notes: string;
}

export type AlertCondition =
  | 'PRICE_ABOVE'
  | 'PRICE_BELOW'
  | 'BREAKOUT'
  | 'BREAKDOWN'
  | 'SUPERTREND_BULL'
  | 'SUPERTREND_BEAR'
  | 'MACD_BULL_CROSS'
  | 'MACD_BEAR_CROSS'
  | 'VOLUME_SPIKE';

export interface AlertRule {
  id: string;
  symbol: string;
  timeframe: Timeframe;
  condition: AlertCondition;
  threshold: number;
  isActive: boolean;
  triggerCount: number;
  createdAt: number;
  lastEvaluatedCandleTime?: number;
}

export interface AlertEvent {
  id: string;
  alertId: string;
  symbol: string;
  timeframe: Timeframe;
  condition: AlertCondition;
  price: number;
  message: string;
  acknowledged: boolean;
  triggeredAt: number;
}

export interface ChartResponse {
  symbol: string;
  name: string;
  exchange: Exchange;
  currency: 'INR' | 'USD';
  timeframe: Timeframe;
  source: 'Yahoo Finance' | 'Simulated Feed';
  quote: MarketQuote;
  candles: Candle[];
}
