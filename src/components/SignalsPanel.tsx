import React, { useMemo, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, Download, RefreshCw, Search } from 'lucide-react';
import { downloadCsv } from '../lib/csv';
import { formatMoney } from '../lib/format';
import type { Exchange, ScannerSignal, Timeframe } from '../types/market';

interface SignalsPanelProps {
  signals: ScannerSignal[];
  scanning: boolean;
  onRefreshScan: () => void;
  onSelectSignal: (symbol: string, timeframe: Timeframe) => void;
  activeSymbol: string;
  activeTimeframe: Timeframe;
}

export const SignalsPanel: React.FC<SignalsPanelProps> = ({
  signals,
  scanning,
  onRefreshScan,
  onSelectSignal,
  activeSymbol,
  activeTimeframe,
}) => {
  const [exchangeFilter, setExchangeFilter] = useState<'ALL' | Exchange>('ALL');
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'BREAKOUT' | 'BREAKDOWN'>('ALL');
  const [tfFilter, setTfFilter] = useState<'ALL' | '45m' | '1d'>('ALL');
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toUpperCase();
    return signals.filter((s) => {
      if (exchangeFilter !== 'ALL' && s.exchange !== exchangeFilter) return false;
      if (typeFilter !== 'ALL' && s.type !== typeFilter) return false;
      if (tfFilter !== 'ALL' && s.timeframe !== tfFilter) return false;
      if (q && !s.symbol.includes(q) && !s.name.toUpperCase().includes(q)) return false;
      return true;
    });
  }, [signals, exchangeFilter, typeFilter, tfFilter, query]);

  const handleExportCsv = () => {
    const headers = [
      'Symbol',
      'Exchange',
      'Instrument',
      'Timeframe',
      'Signal',
      'PriceINR',
      'TriggerLevelINR',
      'SuperTrend',
      'MACD',
      'RelativeVolume',
      'Strength',
      'Reason',
      'CandleTimeISO',
    ];
    const rows = filtered.map((s) => [
      s.symbol,
      s.exchange,
      s.name,
      s.timeframe === '45m' ? '45m' : '1D',
      s.type,
      s.price.toFixed(2),
      s.triggerLevel.toFixed(2),
      s.superTrendTrend === 1 ? 'Bullish' : 'Bearish',
      s.macdState,
      `${s.rvol.toFixed(2)}x`,
      s.strength,
      s.reason,
      new Date(s.candleTime * 1000).toISOString(),
    ]);
    downloadCsv(`meridian-in-signals-${new Date().toISOString().slice(0, 10)}.csv`, headers, rows);
  };

  const breakoutCount = filtered.filter((s) => s.type === 'BREAKOUT').length;
  const breakdownCount = filtered.filter((s) => s.type === 'BREAKDOWN').length;

  return (
    <section className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2 className="text-base font-semibold font-display text-slate-900 dark:text-slate-100">
            NSE, BSE & MCX Breakout Scanner
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            <span>{breakoutCount} breakouts</span>
            <span className="mx-1.5" aria-hidden="true">·</span>
            <span>{breakdownCount} breakdowns</span>
            <span className="mx-1.5" aria-hidden="true">·</span>
            <span>45m & 1D multi-factor SuperTrend, MACD & volume confirmation</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter symbol..."
              className="pl-8 pr-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-sky-500 w-36"
            />
          </div>

          <div className="flex items-center p-0.5 bg-slate-100 dark:bg-slate-900 rounded-md border border-slate-200 dark:border-slate-800">
            {(['ALL', 'NSE', 'BSE', 'MCX'] as const).map((ex) => (
              <button
                key={ex}
                type="button"
                onClick={() => setExchangeFilter(ex)}
                className={`px-2 py-1 text-xs font-medium rounded whitespace-nowrap shrink-0 transition-colors ${
                  exchangeFilter === ex
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {ex === 'ALL' ? 'All' : ex}
              </button>
            ))}
          </div>

          <div className="flex items-center p-0.5 bg-slate-100 dark:bg-slate-900 rounded-md border border-slate-200 dark:border-slate-800">
            {(['ALL', 'BREAKOUT', 'BREAKDOWN'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTypeFilter(t)}
                className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap shrink-0 transition-colors ${
                  typeFilter === t
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {t === 'ALL' ? 'Signals' : t === 'BREAKOUT' ? 'Breakouts' : 'Breakdowns'}
              </button>
            ))}
          </div>

          <div className="flex items-center p-0.5 bg-slate-100 dark:bg-slate-900 rounded-md border border-slate-200 dark:border-slate-800">
            {(['ALL', '45m', '1d'] as const).map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => setTfFilter(tf)}
                className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap shrink-0 transition-colors ${
                  tfFilter === tf
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {tf === 'ALL' ? 'Both' : tf === '45m' ? '45m' : '1D'}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onRefreshScan}
            disabled={scanning}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`} />
            <span>{scanning ? 'Scanning' : 'Rescan'}</span>
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filtered.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-slate-900 text-white dark:bg-sky-600 hover:bg-slate-800 dark:hover:bg-sky-500 whitespace-nowrap shrink-0 transition-colors disabled:opacity-40"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="px-6 py-12 text-center">
          <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
            No matching NSE, BSE, or MCX signals
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Adjust your exchange, timeframe, or signal filter, or click Rescan to inspect all tracked contracts.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-4">Ticker</th>
                <th className="py-2.5 px-3">Exch</th>
                <th className="py-2.5 px-3">Timeframe</th>
                <th className="py-2.5 px-3">Signal</th>
                <th className="py-2.5 px-3 text-right">Last Price</th>
                <th className="py-2.5 px-3 text-right">Trigger Level</th>
                <th className="py-2.5 px-3">SuperTrend</th>
                <th className="py-2.5 px-3">MACD</th>
                <th className="py-2.5 px-3 text-right">RVOL</th>
                <th className="py-2.5 px-4">Technical Trigger Detail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-xs">
              {filtered.map((sig) => {
                const isSelected =
                  sig.symbol === activeSymbol && sig.timeframe === activeTimeframe;
                const isBreakout = sig.type === 'BREAKOUT';
                return (
                  <tr
                    key={sig.id}
                    onClick={() => onSelectSignal(sig.symbol, sig.timeframe)}
                    className={`cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-sky-50/70 dark:bg-sky-950/30'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <td className="py-2.5 px-4">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {sig.symbol}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[150px]">
                        {sig.name}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                      {sig.exchange}
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {sig.timeframe === '45m' ? '45m' : '1D'}
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`inline-flex items-center gap-1 font-semibold ${
                          isBreakout
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {isBreakout ? (
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        ) : (
                          <ArrowDownRight className="w-3.5 h-3.5" />
                        )}
                        {isBreakout ? 'Breakout' : 'Breakdown'}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                      {formatMoney(sig.price)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      {formatMoney(sig.triggerLevel)}
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={
                          sig.superTrendTrend === 1
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }
                      >
                        {sig.superTrendTrend === 1 ? 'Bullish' : 'Bearish'}
                      </span>
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={
                          sig.macdState === 'BULLISH'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }
                      >
                        {sig.macdState === 'BULLISH' ? 'Bullish' : 'Bearish'}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {sig.rvol.toFixed(2)}x
                    </td>
                    <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300 max-w-xs truncate">
                      {sig.reason}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};
