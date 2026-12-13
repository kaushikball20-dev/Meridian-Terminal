import React, { useMemo, useState } from 'react';
import { Download, Pencil, Plus, Trash2, X } from 'lucide-react';
import { downloadCsv } from '../lib/csv';
import { formatMoney, formatSignedMoney, formatTickerInput, inferExchange } from '../lib/format';
import type { MarketQuote, PortfolioHolding, ScannerSignal, Timeframe } from '../types/market';

interface PortfolioViewProps {
  holdings: PortfolioHolding[];
  quotes: Record<string, MarketQuote>;
  signals: ScannerSignal[];
  onAddHolding: (holding: Omit<PortfolioHolding, 'id'>) => Promise<void> | void;
  onUpdateHolding: (id: string, holding: Omit<PortfolioHolding, 'id'>) => Promise<void> | void;
  onDeleteHolding: (id: string) => Promise<void> | void;
  onInspectSymbol: (symbol: string, timeframe?: Timeframe) => void;
}

export const PortfolioView: React.FC<PortfolioViewProps> = ({
  holdings,
  quotes,
  signals,
  onAddHolding,
  onUpdateHolding,
  onDeleteHolding,
  onInspectSymbol,
}) => {
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [symbolInput, setSymbolInput] = useState('RELIANCE.NS');
  const [sharesInput, setSharesInput] = useState('25');
  const [avgCostInput, setAvgCostInput] = useState('1285.00');
  const [dateInput, setDateInput] = useState(new Date().toISOString().slice(0, 10));
  const [notesInput, setNotesInput] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const enrichedHoldings = useMemo(() => {
    const rows = holdings.map((h) => {
      const quote = quotes[h.symbol];
      const livePrice = quote?.price ?? h.avgCost;
      const prevClose = quote?.previousClose ?? livePrice;
      const marketValue = h.shares * livePrice;
      const costBasis = h.shares * h.avgCost;
      const unrealizedPnl = marketValue - costBasis;
      const unrealizedPct = costBasis > 0 ? (unrealizedPnl / costBasis) * 100 : 0;
      const dayPnl = h.shares * (livePrice - prevClose);
      const dayPct = prevClose > 0 ? ((livePrice - prevClose) / prevClose) * 100 : 0;
      const activeSignal = signals.find((s) => s.symbol === h.symbol) ?? null;

      return {
        ...h,
        name: quote?.name ?? h.symbol,
        exchange: quote?.exchange ?? inferExchange(h.symbol),
        currency: quote?.currency ?? 'INR',
        livePrice,
        marketValue,
        costBasis,
        unrealizedPnl,
        unrealizedPct,
        dayPnl,
        dayPct,
        activeSignal,
      };
    });

    const totalValue = rows.reduce((sum, r) => sum + r.marketValue, 0);
    return rows
      .map((r) => ({
        ...r,
        weightPct: totalValue > 0 ? (r.marketValue / totalValue) * 100 : 0,
      }))
      .sort((a, b) => b.marketValue - a.marketValue);
  }, [holdings, quotes, signals]);

  const summary = useMemo(() => {
    const totalValue = enrichedHoldings.reduce((s, r) => s + r.marketValue, 0);
    const totalCost = enrichedHoldings.reduce((s, r) => s + r.costBasis, 0);
    const totalPnl = totalValue - totalCost;
    const totalPnlPct = totalCost > 0 ? (totalPnl / totalCost) * 100 : 0;
    const dayPnl = enrichedHoldings.reduce((s, r) => s + r.dayPnl, 0);
    const prevTotal = totalValue - dayPnl;
    const dayPnlPct = prevTotal > 0 ? (dayPnl / prevTotal) * 100 : 0;
    const winners = enrichedHoldings.filter((r) => r.unrealizedPnl > 0).length;
    const winRate = enrichedHoldings.length > 0 ? (winners / enrichedHoldings.length) * 100 : 0;
    return { totalValue, totalCost, totalPnl, totalPnlPct, dayPnl, dayPnlPct, winRate };
  }, [enrichedHoldings]);

  const openNewForm = () => {
    setEditingId(null);
    setSymbolInput('RELIANCE.NS');
    setSharesInput('15');
    setAvgCostInput(quotes['RELIANCE.NS']?.price.toFixed(2) ?? '1285.00');
    setDateInput(new Date().toISOString().slice(0, 10));
    setNotesInput('');
    setFormError(null);
    setFormOpen(true);
  };

  const openEditForm = (h: PortfolioHolding) => {
    setEditingId(h.id);
    setSymbolInput(h.symbol);
    setSharesInput(String(h.shares));
    setAvgCostInput(String(h.avgCost));
    setDateInput(h.purchasedAt);
    setNotesInput(h.notes);
    setFormError(null);
    setFormOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const symbol = formatTickerInput(symbolInput, 'NSE');
    const shares = Number(sharesInput);
    const avgCost = Number(avgCostInput);

    if (!/^[A-Z0-9.\-^=:]{1,20}$/.test(symbol)) {
      setFormError('Enter a valid NSE, BSE, or MCX symbol (e.g. RELIANCE.NS, TCS.BO, GOLD.MCX).');
      return;
    }
    if (!Number.isFinite(shares) || shares <= 0) {
      setFormError('Quantity / shares must be greater than zero.');
      return;
    }
    if (!Number.isFinite(avgCost) || avgCost <= 0) {
      setFormError('Average cost must be greater than zero.');
      return;
    }

    const payload = {
      symbol,
      shares,
      avgCost,
      purchasedAt: dateInput || new Date().toISOString().slice(0, 10),
      notes: notesInput.trim().slice(0, 240),
    };

    if (editingId) {
      await onUpdateHolding(editingId, payload);
    } else {
      await onAddHolding(payload);
    }
    setFormOpen(false);
  };

  const handleExportCsv = () => {
    const headers = [
      'Symbol',
      'Exchange',
      'Instrument',
      'Quantity',
      'AvgCostINR',
      'LivePriceINR',
      'CostBasisINR',
      'MarketValueINR',
      'WeightPct',
      'UnrealizedPnLINR',
      'UnrealizedPnLPct',
      'DayPnLINR',
      'DayChangePct',
      'ActiveSignal',
      'PurchasedAt',
      'Notes',
    ];
    const rows = enrichedHoldings.map((r) => [
      r.symbol,
      r.exchange,
      r.name,
      r.shares,
      r.avgCost.toFixed(2),
      r.livePrice.toFixed(2),
      r.costBasis.toFixed(2),
      r.marketValue.toFixed(2),
      r.weightPct.toFixed(2),
      r.unrealizedPnl.toFixed(2),
      r.unrealizedPct.toFixed(2),
      r.dayPnl.toFixed(2),
      r.dayPct.toFixed(2),
      r.activeSignal ? `${r.activeSignal.type} (${r.activeSignal.timeframe})` : 'None',
      r.purchasedAt,
      r.notes,
    ]);
    downloadCsv(`meridian-in-portfolio-${new Date().toISOString().slice(0, 10)}.csv`, headers, rows);
  };

  return (
    <div className="space-y-6">
      {/* Portfolio KPI Summary Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded-lg p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Market Value</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
            {formatMoney(summary.totalValue)}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
            Cost basis {formatMoney(summary.totalCost)}
          </div>
        </div>

        <div className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded-lg p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Unrealized P&L</div>
          <div
            className={`text-2xl font-semibold font-mono tabular-nums mt-1 ${
              summary.totalPnl >= 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {formatSignedMoney(summary.totalPnl)}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
            {summary.totalPnlPct >= 0 ? '+' : ''}
            {summary.totalPnlPct.toFixed(2)}% total return
          </div>
        </div>

        <div className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded-lg p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Session Day P&L</div>
          <div
            className={`text-2xl font-semibold font-mono tabular-nums mt-1 ${
              summary.dayPnl >= 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {formatSignedMoney(summary.dayPnl)}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
            {summary.dayPnlPct >= 0 ? '+' : ''}
            {summary.dayPnlPct.toFixed(2)}% today
          </div>
        </div>

        <div className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded-lg p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Position Win Rate</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
            {summary.winRate.toFixed(0)}%
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
            {enrichedHoldings.length} active positions
          </div>
        </div>
      </div>

      {/* Allocation Weight Bar & Main Holdings Table */}
      <section className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-base font-semibold font-display text-slate-900 dark:text-slate-100">
              Indian Portfolio Holdings (NSE, BSE & MCX)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Live INR valuation synchronized against NSE/BSE/MCX ticks and 45m / 1D breakout signals.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={openNewForm}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Position</span>
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={enrichedHoldings.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-slate-900 text-white dark:bg-sky-600 hover:bg-slate-800 dark:hover:bg-sky-500 whitespace-nowrap shrink-0 transition-colors disabled:opacity-40"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
          </div>
        </div>

        {/* Add / Edit Position Form */}
        {formOpen && (
          <form
            onSubmit={handleSubmit}
            className="p-5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {editingId ? 'Edit Holding' : 'New NSE / BSE / MCX Position'}
              </h3>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {formError && (
              <div className="text-xs text-rose-600 dark:text-rose-400 font-medium">
                {formError}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Symbol (.NS / .BO / .MCX)
                </label>
                <input
                  type="text"
                  required
                  value={symbolInput}
                  onChange={(e) => setSymbolInput(e.target.value.toUpperCase())}
                  placeholder="RELIANCE.NS or GOLD.MCX"
                  className="w-full px-3 py-1.5 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Qty / Lots
                </label>
                <input
                  type="number"
                  step="any"
                  min="0.0001"
                  required
                  value={sharesInput}
                  onChange={(e) => setSharesInput(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Avg Cost (₹)
                </label>
                <input
                  type="number"
                  step="any"
                  min="0.01"
                  required
                  value={avgCostInput}
                  onChange={(e) => setAvgCostInput(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Entry Date
                </label>
                <input
                  type="date"
                  value={dateInput}
                  onChange={(e) => setDateInput(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Thesis / Notes
                </label>
                <input
                  type="text"
                  maxLength={240}
                  value={notesInput}
                  onChange={(e) => setNotesInput(e.target.value)}
                  placeholder="Optional note"
                  className="w-full px-3 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 text-xs font-medium rounded-md bg-slate-900 text-white dark:bg-sky-600 hover:bg-slate-800 dark:hover:bg-sky-500"
              >
                {editingId ? 'Save Changes' : 'Add Position'}
              </button>
            </div>
          </form>
        )}

        {/* Allocation Strip */}
        {enrichedHoldings.length > 0 && (
          <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 mb-2">
              <span>Portfolio Weight Allocation</span>
              <span className="font-mono tabular-nums">100.0%</span>
            </div>
            <div className="h-2.5 w-full rounded overflow-hidden flex bg-slate-100 dark:bg-slate-800">
              {enrichedHoldings.map((item, idx) => {
                const palette = [
                  'bg-sky-500',
                  'bg-emerald-500',
                  'bg-indigo-500',
                  'bg-amber-500',
                  'bg-cyan-500',
                  'bg-rose-500',
                ];
                return (
                  <div
                    key={item.id}
                    style={{ width: `${Math.max(2, item.weightPct)}%` }}
                    title={`${item.symbol}: ${item.weightPct.toFixed(1)}%`}
                    className={`${palette[idx % palette.length]} h-full border-r border-white/40 dark:border-slate-900/60 last:border-r-0`}
                  />
                );
              })}
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2 text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums">
              {enrichedHoldings.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onInspectSymbol(item.symbol)}
                  className="hover:text-sky-600 dark:hover:text-sky-400 transition-colors"
                >
                  {item.symbol} {item.weightPct.toFixed(1)}%
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Holdings Table */}
        {enrichedHoldings.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              No portfolio positions recorded yet
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 mb-4">
              Add an NSE, BSE, or MCX holding to track live INR valuation, unrealized P&L, and breakout risk signals.
            </p>
            <button
              type="button"
              onClick={openNewForm}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-slate-900 text-white dark:bg-sky-600 hover:bg-slate-800 dark:hover:bg-sky-500"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add First Position</span>
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-4">Holding</th>
                  <th className="py-2.5 px-3 text-right">Qty</th>
                  <th className="py-2.5 px-3 text-right">Avg Cost</th>
                  <th className="py-2.5 px-3 text-right">Live Price</th>
                  <th className="py-2.5 px-3 text-right">Market Value</th>
                  <th className="py-2.5 px-3 text-right">Unrealized P&L</th>
                  <th className="py-2.5 px-3 text-right">Day Change</th>
                  <th className="py-2.5 px-3">Signal Status</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-xs">
                {enrichedHoldings.map((row) => (
                  <tr
                    key={row.id}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="py-2.5 px-4">
                      <button
                        type="button"
                        onClick={() => onInspectSymbol(row.symbol, row.activeSignal?.timeframe)}
                        className="text-left group"
                      >
                        <div className="font-semibold text-slate-900 dark:text-slate-100 group-hover:text-sky-600 dark:group-hover:text-sky-400">
                          {row.symbol}{' '}
                          <span className="font-mono font-normal text-[11px] text-slate-400">
                            · {row.exchange}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[160px]">
                          {row.notes || row.name}
                        </div>
                      </button>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {row.shares}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      {formatMoney(row.avgCost, row.currency)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                      {formatMoney(row.livePrice, row.currency)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                      {formatMoney(row.marketValue, row.currency)}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-right font-mono tabular-nums font-medium ${
                        row.unrealizedPnl >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      <div>{formatSignedMoney(row.unrealizedPnl, row.currency)}</div>
                      <div className="text-[11px]">
                        ({row.unrealizedPct >= 0 ? '+' : ''}
                        {row.unrealizedPct.toFixed(2)}%)
                      </div>
                    </td>
                    <td
                      className={`py-2.5 px-3 text-right font-mono tabular-nums ${
                        row.dayPct >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {row.dayPct >= 0 ? '+' : ''}
                      {row.dayPct.toFixed(2)}%
                    </td>
                    <td className="py-2.5 px-3">
                      {row.activeSignal ? (
                        <button
                          type="button"
                          onClick={() =>
                            onInspectSymbol(row.symbol, row.activeSignal!.timeframe)
                          }
                          className={`text-left font-medium hover:underline ${
                            row.activeSignal.type === 'BREAKOUT'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {row.activeSignal.type === 'BREAKOUT' ? 'Breakout' : 'Breakdown'} ·{' '}
                          {row.activeSignal.timeframe === '45m' ? '45m' : '1D'}
                        </button>
                      ) : (
                        <span className="text-slate-400">Neutral</span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditForm(row)}
                          title="Edit holding"
                          className="p-1.5 rounded text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteHolding(row.id)}
                          title="Delete holding"
                          className="p-1.5 rounded text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
