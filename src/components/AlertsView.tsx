import React, { useState } from 'react';
import { Bell, Check, Download, Plus, Trash2, Volume2, VolumeX } from 'lucide-react';
import { downloadCsv } from '../lib/csv';
import { formatMoney, formatTickerInput, inferExchange } from '../lib/format';
import type { AlertCondition, AlertEvent, AlertRule, MarketQuote, Timeframe } from '../types/market';

interface AlertsViewProps {
  rules: AlertRule[];
  events: AlertEvent[];
  quotes: Record<string, MarketQuote>;
  soundEnabled: boolean;
  onToggleSound: () => void;
  onCreateRule: (rule: {
    symbol: string;
    timeframe: Timeframe;
    condition: AlertCondition;
    threshold: number;
  }) => Promise<void> | void;
  onToggleRule: (id: string, nextActive: boolean) => Promise<void> | void;
  onDeleteRule: (id: string) => Promise<void> | void;
  onAcknowledgeEvent: (id: string) => Promise<void> | void;
  onClearEvents: () => Promise<void> | void;
  onInspectSymbol: (symbol: string, timeframe: Timeframe) => void;
}

const CONDITION_LABELS: Record<AlertCondition, string> = {
  PRICE_ABOVE: 'Price Rises Above (₹)',
  PRICE_BELOW: 'Price Drops Below (₹)',
  BREAKOUT: 'Breakout Signal Detected',
  BREAKDOWN: 'Breakdown Signal Detected',
  SUPERTREND_BULL: 'SuperTrend Bullish Flip',
  SUPERTREND_BEAR: 'SuperTrend Bearish Flip',
  MACD_BULL_CROSS: 'MACD Bullish Crossover',
  MACD_BEAR_CROSS: 'MACD Bearish Crossover',
  VOLUME_SPIKE: 'Volume Spike (RVOL >= x)',
};

export const AlertsView: React.FC<AlertsViewProps> = ({
  rules,
  events,
  quotes,
  soundEnabled,
  onToggleSound,
  onCreateRule,
  onToggleRule,
  onDeleteRule,
  onAcknowledgeEvent,
  onClearEvents,
  onInspectSymbol,
}) => {
  const [symbol, setSymbol] = useState('RELIANCE.NS');
  const [timeframe, setTimeframe] = useState<Timeframe>('45m');
  const [condition, setCondition] = useState<AlertCondition>('BREAKOUT');
  const [threshold, setThreshold] = useState('1300');

  const needsThreshold =
    condition === 'PRICE_ABOVE' || condition === 'PRICE_BELOW' || condition === 'VOLUME_SPIKE';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const sym = formatTickerInput(symbol, 'NSE');
    if (!/^[A-Z0-9.\-^=:]{1,20}$/.test(sym)) return;
    const numericThreshold = needsThreshold ? Math.max(0, Number(threshold) || 0) : 0;
    await onCreateRule({
      symbol: sym,
      timeframe,
      condition,
      threshold: numericThreshold,
    });
  };

  const handleExportEventsCsv = () => {
    const headers = [
      'EventID',
      'Symbol',
      'Exchange',
      'Timeframe',
      'Condition',
      'TriggerPriceINR',
      'Message',
      'Acknowledged',
      'TriggeredAtIST',
    ];
    const rows = events.map((ev) => [
      ev.id,
      ev.symbol,
      quotes[ev.symbol]?.exchange ?? inferExchange(ev.symbol),
      ev.timeframe === '45m' ? '45m' : '1D',
      ev.condition,
      ev.price.toFixed(2),
      ev.message,
      ev.acknowledged ? 'Yes' : 'No',
      new Date(ev.triggeredAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }),
    ]);
    downloadCsv(`meridian-in-alerts-${new Date().toISOString().slice(0, 10)}.csv`, headers, rows);
  };

  const unreadCount = events.filter((e) => !e.acknowledged).length;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Left: Create Rule & Active Alert Rules */}
      <div className="lg:col-span-5 space-y-6">
        <section className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded-lg p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-semibold font-display text-slate-900 dark:text-slate-100">
                Create NSE / BSE / MCX Alert
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Evaluates continuously on incoming market ticks and 45m / 1D bar closes.
              </p>
            </div>
            <button
              type="button"
              onClick={onToggleSound}
              title={soundEnabled ? 'Mute alert chime' : 'Enable alert chime'}
              className="p-2 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Symbol (.NS / .BO / .MCX)
                </label>
                <input
                  type="text"
                  required
                  value={symbol}
                  onChange={(e) => {
                    const next = e.target.value.toUpperCase();
                    setSymbol(next);
                    const normalized = formatTickerInput(next, 'NSE');
                    if (quotes[normalized]) {
                      setThreshold(quotes[normalized].price.toFixed(2));
                    }
                  }}
                  placeholder="RELIANCE.NS or GOLD.MCX"
                  className="w-full px-3 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Timeframe
                </label>
                <select
                  value={timeframe}
                  onChange={(e) => setTimeframe(e.target.value as Timeframe)}
                  className="w-full px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
                >
                  <option value="45m">45 Minutes (45m)</option>
                  <option value="1d">One Day (1D)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                Trigger Condition
              </label>
              <select
                value={condition}
                onChange={(e) => {
                  const next = e.target.value as AlertCondition;
                  setCondition(next);
                  const normalized = formatTickerInput(symbol, 'NSE');
                  if (next === 'VOLUME_SPIKE') {
                    setThreshold('1.5');
                  } else if (quotes[normalized]) {
                    setThreshold(quotes[normalized].price.toFixed(2));
                  }
                }}
                className="w-full px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
              >
                {Object.entries(CONDITION_LABELS).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </div>

            {needsThreshold && (
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  {condition === 'VOLUME_SPIKE' ? 'RVOL Multiplier (e.g., 1.5x)' : 'Target Price (₹)'}
                </label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  required
                  value={threshold}
                  onChange={(e) => setThreshold(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono tabular-nums bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
                />
              </div>
            )}

            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-slate-900 text-white dark:bg-sky-600 hover:bg-slate-800 dark:hover:bg-sky-500 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Activate Alert Rule</span>
            </button>
          </form>
        </section>

        <section className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Configured Rules ({rules.length})
            </h3>
          </div>
          {rules.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
              No alert rules configured. Create one above to monitor breakouts, SuperTrend flips, MACD crosses, or INR targets.
            </div>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {rules.map((rule) => (
                <li
                  key={rule.id}
                  className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/40"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => onInspectSymbol(rule.symbol, rule.timeframe)}
                        className="font-semibold text-slate-900 dark:text-slate-100 hover:text-sky-600 dark:hover:text-sky-400"
                      >
                        {rule.symbol}
                      </button>
                      <span className="text-slate-400" aria-hidden="true">·</span>
                      <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {quotes[rule.symbol]?.exchange ?? inferExchange(rule.symbol)}
                      </span>
                      <span className="text-slate-400" aria-hidden="true">·</span>
                      <span className="font-mono text-slate-600 dark:text-slate-300">
                        {rule.timeframe === '45m' ? '45m' : '1D'}
                      </span>
                      <span className="text-slate-400" aria-hidden="true">·</span>
                      <span
                        className={
                          rule.isActive
                            ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                            : 'text-slate-400'
                        }
                      >
                        {rule.isActive ? 'Active' : 'Paused'}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                      {CONDITION_LABELS[rule.condition]}
                      {rule.threshold > 0
                        ? ` (${
                            rule.condition === 'VOLUME_SPIKE'
                              ? `${rule.threshold}x`
                              : formatMoney(rule.threshold)
                          })`
                        : ''}
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{rule.triggerCount} triggered</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onToggleRule(rule.id, !rule.isActive)}
                      className="px-2.5 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      {rule.isActive ? 'Pause' : 'Resume'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteRule(rule.id)}
                      title="Delete rule"
                      className="p-1.5 rounded text-slate-400 hover:text-rose-600 dark:hover:text-rose-400"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Right: Triggered Real-Time Alerts Log */}
      <div className="lg:col-span-7">
        <section className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h2 className="text-base font-semibold font-display text-slate-900 dark:text-slate-100">
                Triggered Alert Feed
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
                {unreadCount} unread · {events.length} total recorded
              </p>
            </div>
            <div className="flex items-center gap-2">
              {events.length > 0 && (
                <button
                  type="button"
                  onClick={onClearEvents}
                  className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Clear Log
                </button>
              )}
              <button
                type="button"
                onClick={handleExportEventsCsv}
                disabled={events.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-slate-900 text-white dark:bg-sky-600 hover:bg-slate-800 dark:hover:bg-sky-500 disabled:opacity-40"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export CSV</span>
              </button>
            </div>
          </div>

          {events.length === 0 ? (
            <div className="px-6 py-16 text-center">
              <Bell className="w-6 h-6 text-slate-400 mx-auto mb-2" />
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                No alerts triggered yet
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Active alert rules continuously monitor NSE, BSE & MCX ticks and 45m / 1D signal bars.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {events.map((ev) => (
                <li
                  key={ev.id}
                  className={`px-5 py-3.5 flex items-start justify-between gap-4 ${
                    !ev.acknowledged ? 'bg-sky-50/40 dark:bg-sky-950/20' : ''
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => onInspectSymbol(ev.symbol, ev.timeframe)}
                        className="font-semibold text-slate-900 dark:text-slate-100 hover:text-sky-600 dark:hover:text-sky-400"
                      >
                        {ev.symbol}
                      </button>
                      <span className="text-slate-400" aria-hidden="true">·</span>
                      <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {quotes[ev.symbol]?.exchange ?? inferExchange(ev.symbol)}
                      </span>
                      <span className="text-slate-400" aria-hidden="true">·</span>
                      <span className="font-mono text-slate-600 dark:text-slate-300">
                        {ev.timeframe === '45m' ? '45m' : '1D'}
                      </span>
                      <span className="text-slate-400" aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums font-medium text-slate-800 dark:text-slate-200">
                        {formatMoney(ev.price)}
                      </span>
                      <span className="text-slate-400" aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {new Date(ev.triggeredAt).toLocaleTimeString('en-IN', {
                          timeZone: 'Asia/Kolkata',
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit',
                        })}{' '}
                        IST
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                      {ev.message}
                    </p>
                  </div>
                  {!ev.acknowledged && (
                    <button
                      type="button"
                      onClick={() => onAcknowledgeEvent(ev.id)}
                      title="Mark read"
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
                    >
                      <Check className="w-3 h-3" />
                      <span>Ack</span>
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
};
