import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ZoomIn, ZoomOut, RotateCcw } from 'lucide-react';
import type {
  ChartPalette,
  ChartStyle,
  EnrichedCandle,
  IndicatorConfig,
  Timeframe,
} from '../types/market';

interface TradingChartProps {
  symbol: string;
  timeframe: Timeframe;
  candles: EnrichedCandle[];
  chartStyle: ChartStyle;
  palette: ChartPalette;
  indicators: IndicatorConfig;
  isDark: boolean;
  loading?: boolean;
}

function formatAxisTime(unixSec: number, timeframe: Timeframe): string {
  const d = new Date(unixSec * 1000);
  if (timeframe === '45m') {
    return d.toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  }
  return d.toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    month: 'short',
    day: 'numeric',
  });
}

function formatVolume(v: number): string {
  if (v >= 1_000_000_000) return `${(v / 1_000_000_000).toFixed(2)}B`;
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(2)}M`;
  if (v >= 1_000) return `${(v / 1_000).toFixed(1)}K`;
  return String(Math.round(v));
}

export const TradingChart: React.FC<TradingChartProps> = ({
  symbol,
  timeframe,
  candles,
  chartStyle,
  palette,
  indicators,
  isDark,
  loading = false,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [size, setSize] = useState({ width: 960, height: 520 });
  const [visibleCount, setVisibleCount] = useState<number>(80);
  const [offsetFromEnd, setOffsetFromEnd] = useState<number>(0);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [hoverY, setHoverY] = useState<number | null>(null);

  const dragRef = useRef<{ active: boolean; startX: number; startOffset: number }>({
    active: false,
    startX: 0,
    startOffset: 0,
  });

  // Reset viewport when symbol or timeframe changes
  useEffect(() => {
    setVisibleCount(timeframe === '45m' ? 84 : 96);
    setOffsetFromEnd(0);
    setHoverIdx(null);
  }, [symbol, timeframe]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(320, Math.floor(entry.contentRect.width));
        const h = Math.max(380, Math.floor(entry.contentRect.height));
        setSize({ width: w, height: h });
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const total = candles.length;
  const clampedVisible = Math.max(20, Math.min(total || 80, visibleCount));
  const maxOffset = Math.max(0, total - clampedVisible);
  const safeOffset = Math.max(0, Math.min(maxOffset, offsetFromEnd));
  const endIdx = total - safeOffset;
  const startIdx = Math.max(0, endIdx - clampedVisible);

  const slice = useMemo(
    () => candles.slice(startIdx, endIdx),
    [candles, startIdx, endIdx]
  );

  const activeCandle = useMemo(() => {
    if (slice.length === 0) return null;
    if (hoverIdx !== null && hoverIdx >= 0 && hoverIdx < slice.length) {
      return slice[hoverIdx];
    }
    return slice[slice.length - 1];
  }, [slice, hoverIdx]);

  const colors = useMemo(() => {
    const bull = palette === 'emerald_crimson' ? '#16A34A' : '#0284C7';
    const bear = palette === 'emerald_crimson' ? '#DC2626' : '#D97706';
    const bullBright = palette === 'emerald_crimson' ? '#22C55E' : '#38BDF8';
    const bearBright = palette === 'emerald_crimson' ? '#EF4444' : '#F59E0B';
    return {
      bull,
      bear,
      bullBright,
      bearBright,
      bg: isDark ? '#0F172A' : '#FFFFFF',
      grid: isDark ? 'rgba(148, 163, 184, 0.08)' : 'rgba(15, 23, 42, 0.06)',
      axisText: isDark ? '#94A3B8' : '#64748B',
      axisBorder: isDark ? 'rgba(148, 163, 184, 0.16)' : 'rgba(15, 23, 42, 0.12)',
      crosshair: isDark ? 'rgba(148, 163, 184, 0.45)' : 'rgba(15, 23, 42, 0.35)',
      line: isDark ? '#38BDF8' : '#0284C7',
      macdLine: '#38BDF8',
      signalLine: '#F59E0B',
      rsiLine: isDark ? '#A855F7' : '#7C3AED',
      volMa: isDark ? 'rgba(226, 232, 240, 0.55)' : 'rgba(51, 65, 85, 0.55)',
    };
  }, [palette, isDark]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const { width, height } = size;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.scale(dpr, dpr);

    // Clear background
    ctx.fillStyle = colors.bg;
    ctx.fillRect(0, 0, width, height);

    if (slice.length === 0) return;

    const padLeft = 12;
    const padRight = 72;
    const padTop = 14;
    const padBottom = 26;
    const plotW = Math.max(120, width - padLeft - padRight);
    const totalPlotH = Math.max(200, height - padTop - padBottom);

    const hasMacd = indicators.macdEnabled;
    const hasRsi = indicators.rsiEnabled;
    const subPaneCount = (hasMacd ? 1 : 0) + (hasRsi ? 1 : 0);
    const paneGap = 12;

    const priceRatio = subPaneCount === 2 ? 0.56 : subPaneCount === 1 ? 0.71 : 1;
    const priceH =
      subPaneCount > 0
        ? Math.floor((totalPlotH - paneGap * subPaneCount) * priceRatio)
        : totalPlotH;
    const subTotalH = Math.max(0, totalPlotH - priceH - paneGap * subPaneCount);
    const macdH = hasMacd ? Math.floor(subTotalH / subPaneCount) : 0;
    const rsiH = hasRsi ? subTotalH - macdH : 0;

    const macdTop = padTop + priceH + paneGap;
    const rsiTop = hasMacd ? macdTop + macdH + paneGap : padTop + priceH + paneGap;

    // Compute price range across visible bars + SuperTrend + S/R levels
    let minPrice = Infinity;
    let maxPrice = -Infinity;
    let maxVol = 0;

    for (const c of slice) {
      const lo = chartStyle === 'heikin_ashi' ? c.haLow : c.low;
      const hi = chartStyle === 'heikin_ashi' ? c.haHigh : c.high;
      if (lo < minPrice) minPrice = lo;
      if (hi > maxPrice) maxPrice = hi;
      if (indicators.superTrendEnabled && c.superTrend !== null) {
        if (c.superTrend < minPrice) minPrice = c.superTrend;
        if (c.superTrend > maxPrice) maxPrice = c.superTrend;
      }
      if (c.volume > maxVol) maxVol = c.volume;
    }

    const latestBar = slice[slice.length - 1];
    if (indicators.showBreakoutLevels && latestBar.resistance20 && latestBar.support20) {
      maxPrice = Math.max(maxPrice, latestBar.resistance20);
      minPrice = Math.min(minPrice, latestBar.support20);
    }

    if (!Number.isFinite(minPrice) || !Number.isFinite(maxPrice) || minPrice === maxPrice) {
      minPrice = 0;
      maxPrice = 100;
    }

    const priceRange = maxPrice - minPrice;
    const paddedMin = minPrice - priceRange * 0.08;
    const paddedMax = maxPrice + priceRange * 0.08;
    const effectiveRange = paddedMax - paddedMin || 1;

    const yForPrice = (p: number) =>
      padTop + priceH - ((p - paddedMin) / effectiveRange) * priceH;

    const stepX = plotW / slice.length;
    const xForIndex = (idx: number) => padLeft + (idx + 0.5) * stepX;
    const candleW = Math.max(2, Math.min(14, stepX * 0.68));

    // Draw Gridlines
    if (indicators.showGrid) {
      ctx.strokeStyle = colors.grid;
      ctx.lineWidth = 1;
      const hTicks = 5;
      for (let i = 0; i <= hTicks; i++) {
        const y = Math.round(padTop + (priceH * i) / hTicks) + 0.5;
        ctx.beginPath();
        ctx.moveTo(padLeft, y);
        ctx.lineTo(padLeft + plotW, y);
        ctx.stroke();
      }
      const vTicks = Math.min(6, Math.max(3, Math.floor(plotW / 140)));
      for (let i = 1; i <= vTicks; i++) {
        const idx = Math.floor((slice.length * i) / (vTicks + 1));
        const x = Math.round(xForIndex(idx)) + 0.5;
        ctx.beginPath();
        ctx.moveTo(x, padTop);
        ctx.lineTo(x, padTop + totalPlotH);
        ctx.stroke();
      }
    }

    // Volume Overlay in bottom 22% of price pane
    if (indicators.volumeEnabled && maxVol > 0) {
      const volAreaH = priceH * 0.22;
      const volBaseY = padTop + priceH;
      for (let i = 0; i < slice.length; i++) {
        const c = slice[i];
        const isUp = c.close >= c.open;
        const barH = (c.volume / maxVol) * volAreaH;
        const x = xForIndex(i) - candleW / 2;
        ctx.fillStyle = isUp
          ? isDark
            ? 'rgba(22, 163, 74, 0.24)'
            : 'rgba(22, 163, 74, 0.22)'
          : isDark
          ? 'rgba(220, 38, 38, 0.24)'
          : 'rgba(220, 38, 38, 0.22)';
        if (palette === 'cobalt_amber') {
          ctx.fillStyle = isUp
            ? 'rgba(2, 132, 199, 0.24)'
            : 'rgba(217, 119, 6, 0.24)';
        }
        ctx.fillRect(x, volBaseY - barH, candleW, barH);
      }

      // Volume MA line
      ctx.strokeStyle = colors.volMa;
      ctx.lineWidth = 1;
      ctx.beginPath();
      let started = false;
      for (let i = 0; i < slice.length; i++) {
        const ma = slice[i].volumeSma;
        if (ma === null) continue;
        const y = volBaseY - Math.min(volAreaH, (ma / maxVol) * volAreaH);
        const x = xForIndex(i);
        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.stroke();
    }

    // Resistance & Support Breakout Levels
    if (indicators.showBreakoutLevels && latestBar.resistance20 && latestBar.support20) {
      const resY = Math.round(yForPrice(latestBar.resistance20)) + 0.5;
      const supY = Math.round(yForPrice(latestBar.support20)) + 0.5;

      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1;

      ctx.strokeStyle = colors.bullBright;
      ctx.beginPath();
      ctx.moveTo(padLeft, resY);
      ctx.lineTo(padLeft + plotW, resY);
      ctx.stroke();

      ctx.strokeStyle = colors.bearBright;
      ctx.beginPath();
      ctx.moveTo(padLeft, supY);
      ctx.lineTo(padLeft + plotW, supY);
      ctx.stroke();
      ctx.restore();

      ctx.font = '500 10px "JetBrains Mono", monospace';
      ctx.fillStyle = colors.bullBright;
      ctx.fillText(`R20 ${latestBar.resistance20.toFixed(2)}`, padLeft + 6, Math.max(padTop + 10, resY - 4));
      ctx.fillStyle = colors.bearBright;
      ctx.fillText(`S20 ${latestBar.support20.toFixed(2)}`, padLeft + 6, Math.min(padTop + priceH - 4, supY + 11));
    }

    // Draw Price Series (Candlestick / Hollow / Heikin-Ashi / Line / Area)
    if (chartStyle === 'line' || chartStyle === 'area') {
      ctx.beginPath();
      for (let i = 0; i < slice.length; i++) {
        const x = xForIndex(i);
        const y = yForPrice(slice[i].close);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }

      if (chartStyle === 'area') {
        ctx.save();
        ctx.lineTo(xForIndex(slice.length - 1), padTop + priceH);
        ctx.lineTo(xForIndex(0), padTop + priceH);
        ctx.closePath();
        const grad = ctx.createLinearGradient(0, padTop, 0, padTop + priceH);
        grad.addColorStop(0, isDark ? 'rgba(56, 189, 248, 0.28)' : 'rgba(2, 132, 199, 0.20)');
        grad.addColorStop(1, 'rgba(56, 189, 248, 0.0)');
        ctx.fillStyle = grad;
        ctx.fill();
        ctx.restore();

        // Redraw stroke cleanly
        ctx.beginPath();
        for (let i = 0; i < slice.length; i++) {
          const x = xForIndex(i);
          const y = yForPrice(slice[i].close);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
      }
      ctx.strokeStyle = colors.line;
      ctx.lineWidth = 2;
      ctx.stroke();
    } else {
      for (let i = 0; i < slice.length; i++) {
        const c = slice[i];
        const o = chartStyle === 'heikin_ashi' ? c.haOpen : c.open;
        const h = chartStyle === 'heikin_ashi' ? c.haHigh : c.high;
        const l = chartStyle === 'heikin_ashi' ? c.haLow : c.low;
        const cl = chartStyle === 'heikin_ashi' ? c.haClose : c.close;

        const isUp = cl >= o;
        const color = isUp ? colors.bullBright : colors.bearBright;
        const x = xForIndex(i);
        const yHigh = yForPrice(h);
        const yLow = yForPrice(l);
        const yOpen = yForPrice(o);
        const yClose = yForPrice(cl);

        // Wick
        ctx.strokeStyle = color;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(Math.round(x) + 0.5, yHigh);
        ctx.lineTo(Math.round(x) + 0.5, yLow);
        ctx.stroke();

        // Body
        const bodyTop = Math.min(yOpen, yClose);
        const bodyH = Math.max(1.5, Math.abs(yClose - yOpen));
        const bodyX = x - candleW / 2;

        if (chartStyle === 'hollow' && isUp) {
          ctx.fillStyle = colors.bg;
          ctx.fillRect(bodyX, bodyTop, candleW, bodyH);
          ctx.strokeStyle = color;
          ctx.lineWidth = 1.25;
          ctx.strokeRect(bodyX, bodyTop, candleW, bodyH);
        } else {
          ctx.fillStyle = color;
          ctx.fillRect(bodyX, bodyTop, candleW, bodyH);
        }
      }
    }

    // SuperTrend Overlay
    if (indicators.superTrendEnabled) {
      ctx.lineWidth = 1.8;
      for (let i = 1; i < slice.length; i++) {
        const prev = slice[i - 1];
        const curr = slice[i];
        if (prev.superTrend === null || curr.superTrend === null || curr.superTrendTrend === null) {
          continue;
        }
        const isBull = curr.superTrendTrend === 1;
        ctx.strokeStyle = isBull ? colors.bullBright : colors.bearBright;
        ctx.beginPath();
        if (prev.superTrendTrend === curr.superTrendTrend) {
          ctx.moveTo(xForIndex(i - 1), yForPrice(prev.superTrend));
          ctx.lineTo(xForIndex(i), yForPrice(curr.superTrend));
        } else {
          // Trend flip segment
          ctx.moveTo(xForIndex(i) - stepX * 0.35, yForPrice(curr.superTrend));
          ctx.lineTo(xForIndex(i), yForPrice(curr.superTrend));
        }
        ctx.stroke();
      }
    }

    // Breakout & Breakdown Markers
    for (let i = 0; i < slice.length; i++) {
      const c = slice[i];
      if (!c.signal) continue;
      const x = xForIndex(i);
      if (c.signal === 'BREAKOUT') {
        const y = Math.min(padTop + priceH - 12, yForPrice(c.low) + 14);
        ctx.fillStyle = colors.bullBright;
        ctx.beginPath();
        ctx.moveTo(x, y - 6);
        ctx.lineTo(x - 5, y + 3);
        ctx.lineTo(x + 5, y + 3);
        ctx.closePath();
        ctx.fill();
        ctx.font = '600 9px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText('BO', x, y + 13);
      } else {
        const y = Math.max(padTop + 14, yForPrice(c.high) - 14);
        ctx.fillStyle = colors.bearBright;
        ctx.beginPath();
        ctx.moveTo(x, y + 6);
        ctx.lineTo(x - 5, y - 3);
        ctx.lineTo(x + 5, y - 3);
        ctx.closePath();
        ctx.fill();
        ctx.font = '600 9px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText('BD', x, y - 6);
      }
    }
    ctx.textAlign = 'left';

    // Price Y-Axis Labels
    ctx.fillStyle = colors.axisText;
    ctx.font = '400 11px "JetBrains Mono", monospace';
    const priceSteps = 5;
    for (let i = 0; i <= priceSteps; i++) {
      const val = paddedMax - (effectiveRange * i) / priceSteps;
      const y = padTop + (priceH * i) / priceSteps;
      ctx.fillText(val.toFixed(2), padLeft + plotW + 8, y + 3.5);
    }

    // Current Price Pill on Y-Axis
    const livePrice = latestBar.close;
    const liveY = Math.max(padTop + 8, Math.min(padTop + priceH - 8, yForPrice(livePrice)));
    const isLastUp = latestBar.close >= latestBar.open;
    ctx.fillStyle = isLastUp ? colors.bull : colors.bear;
    ctx.fillRect(padLeft + plotW + 3, liveY - 9, padRight - 6, 18);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '600 11px "JetBrains Mono", monospace';
    ctx.fillText(livePrice.toFixed(2), padLeft + plotW + 8, liveY + 3.5);

    // Pane divider & MACD Sub-pane
    if (hasMacd && macdH > 0) {
      const divY = Math.round(padTop + priceH + paneGap / 2) + 0.5;
      ctx.strokeStyle = colors.axisBorder;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padLeft, divY);
      ctx.lineTo(padLeft + plotW + padRight, divY);
      ctx.stroke();

      let maxMacdAbs = 0.01;
      for (const c of slice) {
        if (c.macd !== null) maxMacdAbs = Math.max(maxMacdAbs, Math.abs(c.macd));
        if (c.macdSignal !== null) maxMacdAbs = Math.max(maxMacdAbs, Math.abs(c.macdSignal));
        if (c.macdHistogram !== null) maxMacdAbs = Math.max(maxMacdAbs, Math.abs(c.macdHistogram));
      }
      maxMacdAbs *= 1.15;

      const yForMacd = (v: number) =>
        macdTop + macdH / 2 - (v / maxMacdAbs) * (macdH / 2);

      // Zero line
      const zeroY = Math.round(yForMacd(0)) + 0.5;
      ctx.strokeStyle = colors.axisBorder;
      ctx.beginPath();
      ctx.moveTo(padLeft, zeroY);
      ctx.lineTo(padLeft + plotW, zeroY);
      ctx.stroke();

      // Histogram bars
      for (let i = 0; i < slice.length; i++) {
        const hVal = slice[i].macdHistogram;
        if (hVal === null) continue;
        const barTop = hVal >= 0 ? yForMacd(hVal) : zeroY;
        const barH = Math.max(1, Math.abs(yForMacd(hVal) - zeroY));
        ctx.fillStyle =
          hVal >= 0
            ? isDark
              ? 'rgba(34, 197, 94, 0.55)'
              : 'rgba(22, 163, 74, 0.55)'
            : isDark
            ? 'rgba(239, 68, 68, 0.55)'
            : 'rgba(220, 38, 38, 0.55)';
        ctx.fillRect(xForIndex(i) - candleW / 2, barTop, candleW, barH);
      }

      // MACD & Signal Lines
      const drawMacdCurve = (key: 'macd' | 'macdSignal', stroke: string) => {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        let started = false;
        for (let i = 0; i < slice.length; i++) {
          const val = slice[i][key];
          if (val === null) continue;
          const x = xForIndex(i);
          const y = yForMacd(val);
          if (!started) {
            ctx.moveTo(x, y);
            started = true;
          } else {
            ctx.lineTo(x, y);
          }
        }
        ctx.stroke();
      };
      drawMacdCurve('macd', colors.macdLine);
      drawMacdCurve('macdSignal', colors.signalLine);

      // MACD Y-Axis labels
      ctx.fillStyle = colors.axisText;
      ctx.font = '400 10px "JetBrains Mono", monospace';
      ctx.fillText(maxMacdAbs.toFixed(2), padLeft + plotW + 8, macdTop + 10);
      ctx.fillText('0.00', padLeft + plotW + 8, zeroY + 3);
      ctx.fillText((-maxMacdAbs).toFixed(2), padLeft + plotW + 8, macdTop + macdH - 2);

      // MACD Label
      ctx.fillStyle = colors.axisText;
      ctx.font = '500 10px "DM Sans", sans-serif';
      ctx.fillText(
        `MACD (${indicators.macdFast}, ${indicators.macdSlow}, ${indicators.macdSignal})`,
        padLeft + 6,
        macdTop + 11
      );
    }

    // Pane divider & RSI Sub-pane
    if (hasRsi && rsiH > 0) {
      const divY = Math.round(rsiTop - paneGap / 2) + 0.5;
      ctx.strokeStyle = colors.axisBorder;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padLeft, divY);
      ctx.lineTo(padLeft + plotW + padRight, divY);
      ctx.stroke();

      const ob = Math.max(55, Math.min(95, indicators.rsiOverbought || 70));
      const os = Math.max(5, Math.min(45, indicators.rsiOversold || 30));
      const yForRsi = (val: number) =>
        rsiTop + rsiH - (Math.max(0, Math.min(100, val)) / 100) * rsiH;

      const obY = Math.round(yForRsi(ob)) + 0.5;
      const osY = Math.round(yForRsi(os)) + 0.5;
      const midY = Math.round(yForRsi(50)) + 0.5;

      // Subtle neutral zone band between OS and OB
      ctx.fillStyle = isDark
        ? 'rgba(168, 85, 247, 0.05)'
        : 'rgba(124, 58, 237, 0.04)';
      ctx.fillRect(padLeft, obY, plotW, osY - obY);

      // Overbought, 50-Mid, Oversold lines
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1;

      ctx.strokeStyle = isDark
        ? 'rgba(239, 68, 68, 0.45)'
        : 'rgba(220, 38, 38, 0.40)';
      ctx.beginPath();
      ctx.moveTo(padLeft, obY);
      ctx.lineTo(padLeft + plotW, obY);
      ctx.stroke();

      ctx.strokeStyle = isDark
        ? 'rgba(34, 197, 94, 0.45)'
        : 'rgba(22, 163, 74, 0.40)';
      ctx.beginPath();
      ctx.moveTo(padLeft, osY);
      ctx.lineTo(padLeft + plotW, osY);
      ctx.stroke();

      ctx.strokeStyle = colors.axisBorder;
      ctx.beginPath();
      ctx.moveTo(padLeft, midY);
      ctx.lineTo(padLeft + plotW, midY);
      ctx.stroke();
      ctx.restore();

      // RSI Line
      ctx.strokeStyle = colors.rsiLine;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      let rsiStarted = false;
      for (let i = 0; i < slice.length; i++) {
        const val = slice[i].rsi;
        if (val === null) continue;
        const x = xForIndex(i);
        const y = yForRsi(val);
        if (!rsiStarted) {
          ctx.moveTo(x, y);
          rsiStarted = true;
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.stroke();

      // RSI Y-Axis Labels
      ctx.fillStyle = colors.axisText;
      ctx.font = '400 10px "JetBrains Mono", monospace';
      ctx.fillText(String(ob), padLeft + plotW + 8, obY + 3);
      ctx.fillText('50', padLeft + plotW + 8, midY + 3);
      ctx.fillText(String(os), padLeft + plotW + 8, osY + 3);

      // Latest RSI value tag on Y-Axis
      if (latestBar.rsi !== null) {
        const curRsiY = Math.max(rsiTop + 8, Math.min(rsiTop + rsiH - 8, yForRsi(latestBar.rsi)));
        ctx.fillStyle =
          latestBar.rsi >= ob
            ? colors.bear
            : latestBar.rsi <= os
            ? colors.bull
            : colors.rsiLine;
        ctx.fillRect(padLeft + plotW + 3, curRsiY - 8, padRight - 6, 16);
        ctx.fillStyle = '#FFFFFF';
        ctx.font = '600 10px "JetBrains Mono", monospace';
        ctx.fillText(latestBar.rsi.toFixed(1), padLeft + plotW + 8, curRsiY + 3.5);
      }

      // RSI Label
      ctx.fillStyle = colors.axisText;
      ctx.font = '500 10px "DM Sans", sans-serif';
      ctx.fillText(
        `RSI (${indicators.rsiPeriod})`,
        padLeft + 6,
        rsiTop + 11
      );
    }

    // X-Axis Border & Time Labels
    const xAxisY = Math.round(padTop + totalPlotH) + 0.5;
    ctx.strokeStyle = colors.axisBorder;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padLeft, xAxisY);
    ctx.lineTo(padLeft + plotW + padRight, xAxisY);
    ctx.stroke();

    const yAxisX = Math.round(padLeft + plotW) + 0.5;
    ctx.beginPath();
    ctx.moveTo(yAxisX, padTop);
    ctx.lineTo(yAxisX, padTop + totalPlotH);
    ctx.stroke();

    ctx.fillStyle = colors.axisText;
    ctx.font = '400 11px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    const labelCount = Math.min(6, Math.max(2, Math.floor(plotW / 145)));
    for (let i = 0; i < labelCount; i++) {
      const idx = Math.min(
        slice.length - 1,
        Math.floor(((slice.length - 1) * (i + 0.5)) / labelCount)
      );
      const x = xForIndex(idx);
      ctx.fillText(formatAxisTime(slice[idx].time, timeframe), x, xAxisY + 16);
    }
    ctx.textAlign = 'left';

    // Interactive Crosshair
    if (hoverIdx !== null && hoverIdx >= 0 && hoverIdx < slice.length) {
      const cx = Math.round(xForIndex(hoverIdx)) + 0.5;
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = colors.crosshair;
      ctx.lineWidth = 1;

      ctx.beginPath();
      ctx.moveTo(cx, padTop);
      ctx.lineTo(cx, padTop + totalPlotH);
      ctx.stroke();

      if (hoverY !== null && hoverY >= padTop && hoverY <= padTop + priceH) {
        const cy = Math.round(hoverY) + 0.5;
        ctx.beginPath();
        ctx.moveTo(padLeft, cy);
        ctx.lineTo(padLeft + plotW, cy);
        ctx.stroke();

        const hoverPrice = paddedMax - ((hoverY - padTop) / priceH) * effectiveRange;
        ctx.setLineDash([]);
        ctx.fillStyle = isDark ? '#334155' : '#1E293B';
        ctx.fillRect(padLeft + plotW + 3, cy - 9, padRight - 6, 18);
        ctx.fillStyle = '#F8FAFC';
        ctx.font = '500 11px "JetBrains Mono", monospace';
        ctx.fillText(hoverPrice.toFixed(2), padLeft + plotW + 8, cy + 3.5);
      }
      ctx.restore();
    }
  }, [size, slice, chartStyle, palette, indicators, isDark, colors, timeframe, hoverIdx, hoverY]);

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    if (dragRef.current.active) {
      const plotW = Math.max(120, size.width - 84);
      const stepX = plotW / Math.max(1, slice.length);
      const deltaBars = Math.round((e.clientX - dragRef.current.startX) / stepX);
      setOffsetFromEnd(Math.max(0, Math.min(maxOffset, dragRef.current.startOffset + deltaBars)));
      return;
    }

    const padLeft = 12;
    const plotW = Math.max(120, size.width - 84);
    if (x >= padLeft && x <= padLeft + plotW && slice.length > 0) {
      const rel = (x - padLeft) / plotW;
      const idx = Math.max(0, Math.min(slice.length - 1, Math.floor(rel * slice.length)));
      setHoverIdx(idx);
      setHoverY(y);
    } else {
      setHoverIdx(null);
      setHoverY(null);
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const delta = e.deltaY > 0 ? 10 : -10;
    setVisibleCount((prev) => Math.max(20, Math.min(total || 180, prev + delta)));
  };

  return (
    <div className="flex flex-col h-full w-full">
      {/* Live Crosshair Telemetry Readout Strip */}
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1.5 px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 text-xs">
        {activeCandle ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono tabular-nums">
            <span className="text-slate-500 dark:text-slate-400">
              {formatAxisTime(activeCandle.time, timeframe)}
            </span>
            <span className="text-slate-600 dark:text-slate-300">
              O <strong className="text-slate-900 dark:text-slate-100">{activeCandle.open.toFixed(2)}</strong>
            </span>
            <span className="text-slate-600 dark:text-slate-300">
              H <strong className="text-slate-900 dark:text-slate-100">{activeCandle.high.toFixed(2)}</strong>
            </span>
            <span className="text-slate-600 dark:text-slate-300">
              L <strong className="text-slate-900 dark:text-slate-100">{activeCandle.low.toFixed(2)}</strong>
            </span>
            <span className="text-slate-600 dark:text-slate-300">
              C{' '}
              <strong
                className={
                  activeCandle.close >= activeCandle.open
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }
              >
                {activeCandle.close.toFixed(2)}
              </strong>
            </span>
            <span className="text-slate-500 dark:text-slate-400">
              Vol <strong className="text-slate-800 dark:text-slate-200">{formatVolume(activeCandle.volume)}</strong>
              {activeCandle.rvol !== null && (
                <span className="ml-1 text-slate-400">({activeCandle.rvol.toFixed(2)}x)</span>
              )}
            </span>
            {indicators.superTrendEnabled && activeCandle.superTrend !== null && (
              <span
                className={
                  activeCandle.superTrendTrend === 1
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }
              >
                ST({indicators.superTrendPeriod},{indicators.superTrendMultiplier}){' '}
                {activeCandle.superTrend.toFixed(2)} {activeCandle.superTrendTrend === 1 ? '▲' : '▼'}
              </span>
            )}
            {indicators.macdEnabled && activeCandle.macd !== null && (
              <span className="text-sky-600 dark:text-sky-400">
                MACD {activeCandle.macd.toFixed(2)} / Sig {(activeCandle.macdSignal ?? 0).toFixed(2)}
              </span>
            )}
            {indicators.rsiEnabled && activeCandle.rsi !== null && (
              <span
                className={
                  activeCandle.rsi >= indicators.rsiOverbought
                    ? 'text-rose-600 dark:text-rose-400'
                    : activeCandle.rsi <= indicators.rsiOversold
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-violet-600 dark:text-violet-400'
                }
              >
                RSI({indicators.rsiPeriod}) {activeCandle.rsi.toFixed(1)}
              </span>
            )}
            {activeCandle.signal && (
              <span
                className={
                  activeCandle.signal === 'BREAKOUT'
                    ? 'font-semibold text-emerald-600 dark:text-emerald-400'
                    : 'font-semibold text-rose-600 dark:text-rose-400'
                }
              >
                {activeCandle.signal}
              </span>
            )}
          </div>
        ) : (
          <span className="text-slate-400">Loading market series...</span>
        )}

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setVisibleCount((prev) => Math.max(20, prev - 14))}
            title="Zoom in"
            className="p-1.5 rounded text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setVisibleCount((prev) => Math.min(total || 180, prev + 14))}
            title="Zoom out"
            className="p-1.5 rounded text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setVisibleCount(timeframe === '45m' ? 84 : 96);
              setOffsetFromEnd(0);
            }}
            title="Reset chart zoom"
            className="p-1.5 rounded text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Interactive Canvas Surface */}
      <div
        ref={containerRef}
        className={`relative flex-1 w-full select-none ${
          indicators.macdEnabled && indicators.rsiEnabled ? 'min-h-[490px]' : 'min-h-[420px]'
        }`}
      >
        {loading && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-white/60 dark:bg-[#0F172A]/60 backdrop-blur-[1px]">
            <div className="text-xs font-medium text-slate-600 dark:text-slate-300">
              Loading {symbol} {timeframe === '45m' ? '45-Min' : '1-Day'} bars...
            </div>
          </div>
        )}
        <canvas
          ref={canvasRef}
          onMouseDown={(e) => {
            dragRef.current = { active: true, startX: e.clientX, startOffset: safeOffset };
          }}
          onMouseUp={() => {
            dragRef.current.active = false;
          }}
          onMouseLeave={() => {
            dragRef.current.active = false;
            setHoverIdx(null);
            setHoverY(null);
          }}
          onMouseMove={handleMouseMove}
          onWheel={handleWheel}
          onDoubleClick={() => {
            setVisibleCount(timeframe === '45m' ? 84 : 96);
            setOffsetFromEnd(0);
          }}
          className="block w-full h-full cursor-crosshair"
        />
      </div>
    </div>
  );
};
