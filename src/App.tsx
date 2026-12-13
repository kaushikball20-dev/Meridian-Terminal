import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Bell,
  Download,
  Moon,
  Plus,
  Radio,
  SlidersHorizontal,
  Sun,
  X,
} from 'lucide-react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from './lib/firebase';
import { downloadCsv } from './lib/csv';
import { formatMoney, formatTickerInput, inferExchange } from './lib/format';
import { enrichCandles, extractLatestSignal } from './lib/indicators';
import { TradingChart } from './components/TradingChart';
import { SignalsPanel } from './components/SignalsPanel';
import { PortfolioView } from './components/PortfolioView';
import { AlertsView } from './components/AlertsView';
import type {
  AlertCondition,
  AlertEvent,
  AlertRule,
  Candle,
  ChartPalette,
  ChartResponse,
  ChartStyle,
  Exchange,
  IndicatorConfig,
  MarketQuote,
  PortfolioHolding,
  ScannerSignal,
  Timeframe,
} from './types/market';

type ActiveView = 'market' | 'signals' | 'portfolio' | 'alerts';

const DEFAULT_WATCHLIST = [
  'RELIANCE.NS',
  'TCS.NS',
  'HDFCBANK.NS',
  'INFY.NS',
  'SBIN.NS',
  'TATAMOTORS.NS',
  '^NSEI',
  '^NSEBANK',
  'RELIANCE.BO',
  'TCS.BO',
  '^BSESN',
  'GOLD.MCX',
  'SILVER.MCX',
  'CRUDEOIL.MCX',
  'NATURALGAS.MCX',
  'COPPER.MCX',
];

const DEFAULT_HOLDINGS: PortfolioHolding[] = [
  {
    id: 'local-h-reliance',
    symbol: 'RELIANCE.NS',
    shares: 40,
    avgCost: 1240.0,
    purchasedAt: '2026-08-14',
    notes: 'NSE Core Energy & Telecom',
  },
  {
    id: 'local-h-tcs',
    symbol: 'TCS.NS',
    shares: 15,
    avgCost: 4050.0,
    purchasedAt: '2026-09-03',
    notes: 'NSE Large-Cap IT Services',
  },
  {
    id: 'local-h-goldmcx',
    symbol: 'GOLD.MCX',
    shares: 2,
    avgCost: 75800.0,
    purchasedAt: '2026-09-22',
    notes: 'MCX Gold 10g Hedge Lot',
  },
  {
    id: 'local-h-crudemcx',
    symbol: 'CRUDEOIL.MCX',
    shares: 10,
    avgCost: 5850.0,
    purchasedAt: '2026-10-05',
    notes: 'MCX Energy Momentum Swing',
  },
];

const DEFAULT_RULES: AlertRule[] = [
  {
    id: 'local-r-reliance',
    symbol: 'RELIANCE.NS',
    timeframe: '45m',
    condition: 'BREAKOUT',
    threshold: 0,
    isActive: true,
    triggerCount: 0,
    createdAt: Date.now(),
  },
  {
    id: 'local-r-goldmcx',
    symbol: 'GOLD.MCX',
    timeframe: '45m',
    condition: 'SUPERTREND_BULL',
    threshold: 0,
    isActive: true,
    triggerCount: 0,
    createdAt: Date.now(),
  },
  {
    id: 'local-r-tcsbo',
    symbol: 'TCS.BO',
    timeframe: '1d',
    condition: 'BREAKDOWN',
    threshold: 0,
    isActive: true,
    triggerCount: 0,
    createdAt: Date.now(),
  },
];

const DEFAULT_INDICATORS: IndicatorConfig = {
  superTrendEnabled: true,
  superTrendPeriod: 10,
  superTrendMultiplier: 3,
  macdEnabled: true,
  macdFast: 12,
  macdSlow: 26,
  macdSignal: 9,
  rsiEnabled: true,
  rsiPeriod: 14,
  rsiOverbought: 70,
  rsiOversold: 30,
  volumeEnabled: true,
  volumeMaPeriod: 20,
  showBreakoutLevels: true,
  showGrid: true,
};

function loadLocal<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function playAlertChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.14);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.3);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.32);
  } catch {
    // Ignore audio context block
  }
}

export default function App() {
  const [activeView, setActiveView] = useState<ActiveView>('market');
  const [isDark, setIsDark] = useState<boolean>(() => {
    const saved = localStorage.getItem('meridian_theme');
    return saved ? saved === 'dark' : true;
  });

  // Auth & persistence mode
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);

  // Market & Chart Controls
  const [activeSymbol, setActiveSymbol] = useState('RELIANCE.NS');
  const [timeframe, setTimeframe] = useState<Timeframe>('45m');
  const [chartStyle, setChartStyle] = useState<ChartStyle>(() =>
    loadLocal('meridian_chart_style', 'candlestick')
  );
  const [palette, setPalette] = useState<ChartPalette>(() =>
    loadLocal('meridian_chart_palette', 'emerald_crimson')
  );
  const [indicators, setIndicators] = useState<IndicatorConfig>(() => ({
    ...DEFAULT_INDICATORS,
    ...loadLocal<Partial<IndicatorConfig>>('meridian_indicators', DEFAULT_INDICATORS),
  }));
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [liveStream, setLiveStream] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(true);

  // User data states (Indian NSE/BSE/MCX keys)
  const [watchlist, setWatchlist] = useState<string[]>(() =>
    loadLocal('meridian_in_watchlist', DEFAULT_WATCHLIST)
  );
  const [holdings, setHoldings] = useState<PortfolioHolding[]>(() =>
    loadLocal('meridian_in_holdings', DEFAULT_HOLDINGS)
  );
  const [alertRules, setAlertRules] = useState<AlertRule[]>(() =>
    loadLocal('meridian_in_alert_rules', DEFAULT_RULES)
  );
  const [alertEvents, setAlertEvents] = useState<AlertEvent[]>(() =>
    loadLocal('meridian_in_alert_events', [])
  );

  // Live market state
  const [quotes, setQuotes] = useState<Record<string, MarketQuote>>({});
  const [rawCandles, setRawCandles] = useState<Candle[]>([]);
  const [chartSource, setChartSource] = useState<'Yahoo Finance' | 'Simulated Feed'>('Yahoo Finance');
  const [chartLoading, setChartLoading] = useState(true);
  const [scannerSignals, setScannerSignals] = useState<ScannerSignal[]>([]);
  const [scanning, setScanning] = useState(false);

  // Watchlist ticker add & filter controls
  const [tickerInput, setTickerInput] = useState('');
  const [watchlistExchange, setWatchlistExchange] = useState<'ALL' | Exchange>('ALL');
  const [addExchangeMode, setAddExchangeMode] = useState<'NSE' | 'BSE' | 'MCX' | 'RAW'>('NSE');
  const [toasts, setToasts] = useState<AlertEvent[]>([]);

  // Deduplication tracking for alert rules
  const lastFiredRef = useRef<Record<string, number>>({});

  // Sync theme class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (isDark) root.classList.add('dark');
    else root.classList.remove('dark');
    localStorage.setItem('meridian_theme', isDark ? 'dark' : 'light');
  }, [isDark]);

  // Persist local preferences
  useEffect(() => {
    localStorage.setItem('meridian_chart_style', JSON.stringify(chartStyle));
  }, [chartStyle]);

  useEffect(() => {
    localStorage.setItem('meridian_chart_palette', JSON.stringify(palette));
  }, [palette]);

  useEffect(() => {
    localStorage.setItem('meridian_indicators', JSON.stringify(indicators));
  }, [indicators]);

  // Persist guest mode data to localStorage when signed out
  useEffect(() => {
    if (!user && authReady) {
      localStorage.setItem('meridian_in_watchlist', JSON.stringify(watchlist));
    }
  }, [watchlist, user, authReady]);

  useEffect(() => {
    if (!user && authReady) {
      localStorage.setItem('meridian_in_holdings', JSON.stringify(holdings));
    }
  }, [holdings, user, authReady]);

  useEffect(() => {
    if (!user && authReady) {
      localStorage.setItem('meridian_in_alert_rules', JSON.stringify(alertRules));
    }
  }, [alertRules, user, authReady]);

  useEffect(() => {
    if (!user && authReady) {
      localStorage.setItem('meridian_in_alert_events', JSON.stringify(alertEvents));
    }
  }, [alertEvents, user, authReady]);

  // Firebase Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);

      if (nextUser) {
        const userDocRef = doc(db, 'users', nextUser.uid);
        try {
          const snap = await getDoc(userDocRef);
          if (!snap.exists()) {
            await setDoc(userDocRef, {
              uid: nextUser.uid,
              displayName: nextUser.displayName || 'Trader',
              chartTheme: isDark ? 'dark' : 'light',
              defaultTimeframe: timeframe,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.GET, `users/${nextUser.uid}`);
        }
      } else {
        setWatchlist(loadLocal('meridian_in_watchlist', DEFAULT_WATCHLIST));
        setHoldings(loadLocal('meridian_in_holdings', DEFAULT_HOLDINGS));
        setAlertRules(loadLocal('meridian_in_alert_rules', DEFAULT_RULES));
        setAlertEvents(loadLocal('meridian_in_alert_events', []));
      }
    });
    return unsub;
  }, []);

  // Firestore live subscriptions when authenticated
  useEffect(() => {
    if (!authReady || !user) return;
    const uid = user.uid;

    const holdingsQuery = query(
      collection(db, `users/${uid}/holdings`),
      where('ownerId', '==', uid),
      limit(100)
    );
    const unsubHoldings = onSnapshot(
      holdingsQuery,
      (snap) => {
        const list: PortfolioHolding[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            symbol: data.symbol,
            shares: data.shares,
            avgCost: data.avgCost,
            purchasedAt: data.purchasedAt,
            notes: data.notes || '',
          };
        });
        setHoldings(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `users/${uid}/holdings`)
    );

    const watchlistQuery = query(
      collection(db, `users/${uid}/watchlist`),
      where('ownerId', '==', uid),
      limit(50)
    );
    const unsubWatchlist = onSnapshot(
      watchlistQuery,
      (snap) => {
        if (!snap.empty) {
          setWatchlist(snap.docs.map((d) => String(d.data().symbol)));
        }
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `users/${uid}/watchlist`)
    );

    const alertsQuery = query(
      collection(db, `users/${uid}/alerts`),
      where('ownerId', '==', uid),
      limit(100)
    );
    const unsubAlerts = onSnapshot(
      alertsQuery,
      (snap) => {
        const list: AlertRule[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            symbol: data.symbol,
            timeframe: data.timeframe,
            condition: data.condition,
            threshold: data.threshold,
            isActive: data.isActive,
            triggerCount: data.triggerCount ?? 0,
            createdAt: data.createdAt?.toMillis?.() ?? Date.now(),
          };
        });
        setAlertRules(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `users/${uid}/alerts`)
    );

    const eventsQuery = query(
      collection(db, `users/${uid}/alertEvents`),
      where('ownerId', '==', uid),
      orderBy('triggeredAt', 'desc'),
      limit(50)
    );
    const unsubEvents = onSnapshot(
      eventsQuery,
      (snap) => {
        const list: AlertEvent[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            alertId: data.alertId,
            symbol: data.symbol,
            timeframe: data.timeframe,
            condition: data.condition,
            price: data.price,
            message: data.message,
            acknowledged: data.acknowledged,
            triggeredAt: data.triggeredAt?.toMillis?.() ?? Date.now(),
          };
        });
        setAlertEvents(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `users/${uid}/alertEvents`)
    );

    return () => {
      unsubHoldings();
      unsubWatchlist();
      unsubAlerts();
      unsubEvents();
    };
  }, [authReady, user]);

  // All unique symbols needed for quotes & stream
  const trackedSymbols = useMemo(() => {
    const set = new Set<string>([
      activeSymbol,
      ...watchlist,
      ...holdings.map((h) => h.symbol),
      ...alertRules.map((r) => r.symbol),
    ]);
    return Array.from(set).slice(0, 25);
  }, [activeSymbol, watchlist, holdings, alertRules]);

  // Fetch active symbol chart OHLCV
  useEffect(() => {
    let cancelled = false;
    setChartLoading(true);
    fetch(`/api/market/candles?symbol=${encodeURIComponent(activeSymbol)}&timeframe=${timeframe}`)
      .then((res) => res.json())
      .then((data: ChartResponse) => {
        if (cancelled) return;
        setRawCandles(data.candles || []);
        setChartSource(data.source || 'Simulated Feed');
        if (data.quote) {
          setQuotes((prev) => ({ ...prev, [data.symbol]: data.quote }));
        }
      })
      .catch(() => {
        // Keep existing candles if transient error
      })
      .finally(() => {
        if (!cancelled) setChartLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeSymbol, timeframe]);

  // Real-time SSE stream for live quotes & active candle updates
  useEffect(() => {
    if (!liveStream || trackedSymbols.length === 0) return;

    const querySymbols = trackedSymbols.join(',');
    const es = new EventSource(`/api/market/stream?symbols=${encodeURIComponent(querySymbols)}`);

    es.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data) as { type: string; quotes: MarketQuote[] };
        if (!Array.isArray(msg.quotes)) return;

        setQuotes((prev) => {
          const next = { ...prev };
          for (const q of msg.quotes) {
            next[q.symbol] = q;
          }
          return next;
        });

        const activeQuote = msg.quotes.find((q) => q.symbol === activeSymbol);
        if (activeQuote) {
          setRawCandles((prevCandles) => {
            if (prevCandles.length === 0) return prevCandles;
            const updated = [...prevCandles];
            const last = { ...updated[updated.length - 1] };
            last.close = activeQuote.price;
            last.high = Math.max(last.high, activeQuote.price);
            last.low = Math.min(last.low, activeQuote.price);
            last.volume = Math.max(last.volume, Math.round(last.volume + Math.random() * 12000));
            updated[updated.length - 1] = last;
            return updated;
          });
        }
      } catch {
        // Ignore malformed tick
      }
    };

    return () => {
      es.close();
    };
  }, [liveStream, trackedSymbols, activeSymbol]);

  // Compute indicators on active chart
  const enrichedCandles = useMemo(
    () => enrichCandles(rawCandles, indicators),
    [rawCandles, indicators]
  );

  // Breakout & Breakdown Scanner across NSE/BSE/MCX watchlist on both 45m and 1D
  const runSignalScan = useCallback(async () => {
    setScanning(true);
    try {
      const symbolsToScan = watchlist.slice(0, 18);
      const tasks: Promise<ScannerSignal | null>[] = [];

      for (const sym of symbolsToScan) {
        for (const tf of ['45m', '1d'] as const) {
          tasks.push(
            fetch(`/api/market/candles?symbol=${encodeURIComponent(sym)}&timeframe=${tf}`)
              .then((r) => r.json())
              .then((res: ChartResponse) => {
                if (!res.candles || res.candles.length < 25) return null;
                const enriched = enrichCandles(res.candles, indicators);
                return extractLatestSignal(
                  res.symbol,
                  res.name,
                  res.exchange || inferExchange(res.symbol),
                  tf,
                  enriched
                );
              })
              .catch(() => null)
          );
        }
      }

      const results = await Promise.all(tasks);
      const valid = results
        .filter((s): s is ScannerSignal => s !== null)
        .sort((a, b) => b.candleTime - a.candleTime);
      setScannerSignals(valid);
    } finally {
      setScanning(false);
    }
  }, [watchlist, indicators]);

  useEffect(() => {
    void runSignalScan();
  }, [runSignalScan]);

  // Record a triggered alert event
  const recordAlertTrigger = useCallback(
    async (rule: AlertRule, price: number, message: string) => {
      const now = Date.now();
      const cooldownMs = 60_000;
      if (lastFiredRef.current[rule.id] && now - lastFiredRef.current[rule.id] < cooldownMs) {
        return;
      }
      lastFiredRef.current[rule.id] = now;

      const eventId = `evt_${now}_${Math.random().toString(36).slice(2, 7)}`;
      const newEvent: AlertEvent = {
        id: eventId,
        alertId: rule.id,
        symbol: rule.symbol,
        timeframe: rule.timeframe,
        condition: rule.condition,
        price,
        message,
        acknowledged: false,
        triggeredAt: now,
      };

      if (soundEnabled) playAlertChime();
      setToasts((prev) => [newEvent, ...prev].slice(0, 3));

      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== eventId));
      }, 6500);

      if (user) {
        try {
          await setDoc(doc(db, `users/${user.uid}/alertEvents`, eventId), {
            ownerId: user.uid,
            alertId: rule.id,
            symbol: rule.symbol,
            timeframe: rule.timeframe,
            condition: rule.condition,
            price,
            message,
            acknowledged: false,
            triggeredAt: serverTimestamp(),
          });
          await updateDoc(doc(db, `users/${user.uid}/alerts`, rule.id), {
            triggerCount: increment(1),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}/alertEvents/${eventId}`);
        }
      } else {
        setAlertEvents((prev) => [newEvent, ...prev].slice(0, 60));
        setAlertRules((prev) =>
          prev.map((r) => (r.id === rule.id ? { ...r, triggerCount: r.triggerCount + 1 } : r))
        );
      }
    },
    [soundEnabled, user]
  );

  // Real-time alert rule evaluation against live quotes, active chart indicators, and scanner signals
  useEffect(() => {
    if (alertRules.length === 0) return;

    const latestBar = enrichedCandles[enrichedCandles.length - 1];

    for (const rule of alertRules) {
      if (!rule.isActive) continue;
      const quote = quotes[rule.symbol];
      if (!quote) continue;

      if (rule.condition === 'PRICE_ABOVE' && quote.price >= rule.threshold) {
        void recordAlertTrigger(
          rule,
          quote.price,
          `${rule.symbol} crossed above ${formatMoney(rule.threshold, quote.currency)} (Live: ${formatMoney(quote.price, quote.currency)})`
        );
      } else if (rule.condition === 'PRICE_BELOW' && quote.price <= rule.threshold) {
        void recordAlertTrigger(
          rule,
          quote.price,
          `${rule.symbol} dropped below ${formatMoney(rule.threshold, quote.currency)} (Live: ${formatMoney(quote.price, quote.currency)})`
        );
      } else if (rule.condition === 'VOLUME_SPIKE' && quote.rvol >= rule.threshold) {
        void recordAlertTrigger(
          rule,
          quote.price,
          `${rule.symbol} volume surge detected at ${quote.rvol.toFixed(2)}x relative volume`
        );
      } else if (
        rule.symbol === activeSymbol &&
        rule.timeframe === timeframe &&
        latestBar
      ) {
        if (rule.condition === 'BREAKOUT' && latestBar.signal === 'BREAKOUT') {
          void recordAlertTrigger(
            rule,
            latestBar.close,
            `${rule.symbol} (${timeframe}) Breakout: ${latestBar.signalReason || 'Resistance breached'}`
          );
        } else if (rule.condition === 'BREAKDOWN' && latestBar.signal === 'BREAKDOWN') {
          void recordAlertTrigger(
            rule,
            latestBar.close,
            `${rule.symbol} (${timeframe}) Breakdown: ${latestBar.signalReason || 'Support breached'}`
          );
        } else if (rule.condition === 'SUPERTREND_BULL' && latestBar.superTrendFlip === 'BULL') {
          void recordAlertTrigger(
            rule,
            latestBar.close,
            `${rule.symbol} (${timeframe}) SuperTrend flipped Bullish at ${formatMoney(latestBar.close, quote.currency)}`
          );
        } else if (rule.condition === 'SUPERTREND_BEAR' && latestBar.superTrendFlip === 'BEAR') {
          void recordAlertTrigger(
            rule,
            latestBar.close,
            `${rule.symbol} (${timeframe}) SuperTrend flipped Bearish at ${formatMoney(latestBar.close, quote.currency)}`
          );
        } else if (rule.condition === 'MACD_BULL_CROSS' && latestBar.macdCross === 'BULL') {
          void recordAlertTrigger(
            rule,
            latestBar.close,
            `${rule.symbol} (${timeframe}) MACD bullish crossover at ${formatMoney(latestBar.close, quote.currency)}`
          );
        } else if (rule.condition === 'MACD_BEAR_CROSS' && latestBar.macdCross === 'BEAR') {
          void recordAlertTrigger(
            rule,
            latestBar.close,
            `${rule.symbol} (${timeframe}) MACD bearish crossover at ${formatMoney(latestBar.close, quote.currency)}`
          );
        }
      } else {
        // Also evaluate BREAKOUT / BREAKDOWN from scanner signals across non-active tickers
        const matchSig = scannerSignals.find(
          (s) => s.symbol === rule.symbol && s.timeframe === rule.timeframe && s.type === rule.condition
        );
        if (matchSig) {
          void recordAlertTrigger(
            rule,
            matchSig.price,
            `${matchSig.symbol} (${matchSig.timeframe}) ${matchSig.type}: ${matchSig.reason}`
          );
        }
      }
    }
  }, [quotes, alertRules, enrichedCandles, activeSymbol, timeframe, scannerSignals, recordAlertTrigger]);

  // Auth handlers
  const handleSignIn = async () => {
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      console.error('Google sign-in failed:', err);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
  };

  // Watchlist handlers
  const handleAddWatchlist = async (e: React.FormEvent) => {
    e.preventDefault();
    const sym = formatTickerInput(tickerInput, addExchangeMode);
    if (!/^[A-Z0-9.\-^=:]{1,20}$/.test(sym)) return;
    setTickerInput('');
    setActiveSymbol(sym);

    if (watchlist.includes(sym)) return;

    if (user) {
      const id = sym.replace(/[^a-zA-Z0-9_-]/g, '_');
      try {
        await setDoc(doc(db, `users/${user.uid}/watchlist`, id), {
          ownerId: user.uid,
          symbol: sym,
          addedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `users/${user.uid}/watchlist/${id}`);
      }
    } else {
      setWatchlist((prev) => [sym, ...prev]);
    }
  };

  const handleRemoveWatchlist = async (sym: string) => {
    if (user) {
      const id = sym.replace(/[^a-zA-Z0-9_-]/g, '_');
      try {
        await deleteDoc(doc(db, `users/${user.uid}/watchlist`, id));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `users/${user.uid}/watchlist/${id}`);
      }
    } else {
      setWatchlist((prev) => prev.filter((s) => s !== sym));
    }
  };

  // Portfolio handlers
  const handleAddHolding = async (holding: Omit<PortfolioHolding, 'id'>) => {
    const id = `h_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    if (user) {
      try {
        await setDoc(doc(db, `users/${user.uid}/holdings`, id), {
          ownerId: user.uid,
          ...holding,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `users/${user.uid}/holdings/${id}`);
      }
    } else {
      setHoldings((prev) => [{ id, ...holding }, ...prev]);
    }
  };

  const handleUpdateHolding = async (id: string, holding: Omit<PortfolioHolding, 'id'>) => {
    if (user) {
      try {
        await updateDoc(doc(db, `users/${user.uid}/holdings`, id), {
          ...holding,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}/holdings/${id}`);
      }
    } else {
      setHoldings((prev) => prev.map((h) => (h.id === id ? { id, ...holding } : h)));
    }
  };

  const handleDeleteHolding = async (id: string) => {
    if (user) {
      try {
        await deleteDoc(doc(db, `users/${user.uid}/holdings`, id));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `users/${user.uid}/holdings/${id}`);
      }
    } else {
      setHoldings((prev) => prev.filter((h) => h.id !== id));
    }
  };

  // Alert Rule & Event handlers
  const handleCreateAlertRule = async (rule: {
    symbol: string;
    timeframe: Timeframe;
    condition: AlertCondition;
    threshold: number;
  }) => {
    const id = `r_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    if (user) {
      try {
        await setDoc(doc(db, `users/${user.uid}/alerts`, id), {
          ownerId: user.uid,
          symbol: rule.symbol,
          timeframe: rule.timeframe,
          condition: rule.condition,
          threshold: rule.threshold,
          isActive: true,
          triggerCount: 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `users/${user.uid}/alerts/${id}`);
      }
    } else {
      setAlertRules((prev) => [
        {
          id,
          ...rule,
          isActive: true,
          triggerCount: 0,
          createdAt: Date.now(),
        },
        ...prev,
      ]);
    }
  };

  const handleToggleAlertRule = async (id: string, nextActive: boolean) => {
    if (user) {
      try {
        await updateDoc(doc(db, `users/${user.uid}/alerts`, id), {
          isActive: nextActive,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}/alerts/${id}`);
      }
    } else {
      setAlertRules((prev) =>
        prev.map((r) => (r.id === id ? { ...r, isActive: nextActive } : r))
      );
    }
  };

  const handleDeleteAlertRule = async (id: string) => {
    if (user) {
      try {
        await deleteDoc(doc(db, `users/${user.uid}/alerts`, id));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `users/${user.uid}/alerts/${id}`);
      }
    } else {
      setAlertRules((prev) => prev.filter((r) => r.id !== id));
    }
  };

  const handleAcknowledgeEvent = async (id: string) => {
    if (user) {
      try {
        await updateDoc(doc(db, `users/${user.uid}/alertEvents`, id), {
          acknowledged: true,
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}/alertEvents/${id}`);
      }
    } else {
      setAlertEvents((prev) =>
        prev.map((e) => (e.id === id ? { ...e, acknowledged: true } : e))
      );
    }
  };

  const handleClearEvents = async () => {
    if (user) {
      try {
        await Promise.all(
          alertEvents.map((ev) => deleteDoc(doc(db, `users/${user.uid}/alertEvents`, ev.id)))
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `users/${user.uid}/alertEvents`);
      }
    } else {
      setAlertEvents([]);
    }
  };

  // Export Active Chart OHLCV + Indicators CSV
  const handleExportChartCsv = () => {
    if (enrichedCandles.length === 0) return;
    const activeExch = quotes[activeSymbol]?.exchange ?? inferExchange(activeSymbol);
    const headers = [
      'TimestampIST',
      'Symbol',
      'Exchange',
      'Timeframe',
      'Open',
      'High',
      'Low',
      'Close',
      'Volume',
      'VolumeSMA20',
      'RVOL',
      'SuperTrend',
      'SuperTrendTrend',
      'MACD',
      'MACDSignal',
      'MACDHistogram',
      'RSI',
      'Resistance20',
      'Support20',
      'Signal',
      'SignalReason',
    ];
    const rows = enrichedCandles.map((c) => [
      new Date(c.time * 1000).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }),
      activeSymbol,
      activeExch,
      timeframe === '45m' ? '45m' : '1D',
      c.open.toFixed(2),
      c.high.toFixed(2),
      c.low.toFixed(2),
      c.close.toFixed(2),
      c.volume,
      c.volumeSma !== null ? Math.round(c.volumeSma) : '',
      c.rvol !== null ? c.rvol.toFixed(2) : '',
      c.superTrend !== null ? c.superTrend.toFixed(2) : '',
      c.superTrendTrend === 1 ? 'Bullish' : c.superTrendTrend === -1 ? 'Bearish' : '',
      c.macd !== null ? c.macd.toFixed(4) : '',
      c.macdSignal !== null ? c.macdSignal.toFixed(4) : '',
      c.macdHistogram !== null ? c.macdHistogram.toFixed(4) : '',
      c.rsi !== null ? c.rsi.toFixed(2) : '',
      c.resistance20 !== null ? c.resistance20.toFixed(2) : '',
      c.support20 !== null ? c.support20.toFixed(2) : '',
      c.signal ?? '',
      c.signalReason ?? '',
    ]);
    downloadCsv(
      `meridian-${activeSymbol}-${timeframe}-${new Date().toISOString().slice(0, 10)}.csv`,
      headers,
      rows
    );
  };

  const inspectSymbolOnChart = (sym: string, tf?: Timeframe) => {
    setActiveSymbol(sym);
    if (tf) setTimeframe(tf);
    setActiveView('market');
  };

  const activeQuote = quotes[activeSymbol];
  const latestEnriched = enrichedCandles[enrichedCandles.length - 1];
  const unreadAlertsCount = alertEvents.filter((e) => !e.acknowledged).length;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#0B111A] text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Strict 3-Zone Top Navigation Bar */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-[#0F172A]/95 backdrop-blur border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-8">
          {/* Zone 1: Single-element Brand Wordmark */}
          <a
            href="#market"
            onClick={(e) => {
              e.preventDefault();
              setActiveView('market');
            }}
            className="text-lg font-bold font-display tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0"
          >
            Meridian
          </a>

          {/* Zone 2: 4 Single-line Navigation Links */}
          <nav className="flex items-center gap-6 text-sm font-medium overflow-x-auto">
            {(
              [
                { id: 'market', label: 'Market' },
                { id: 'signals', label: 'Signals' },
                { id: 'portfolio', label: 'Portfolio' },
                {
                  id: 'alerts',
                  label: unreadAlertsCount > 0 ? `Alerts (${unreadAlertsCount})` : 'Alerts',
                },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveView(item.id)}
                className={`py-1 whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                  activeView === item.id
                    ? 'border-sky-600 dark:border-sky-400 text-slate-900 dark:text-slate-100'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          {/* Zone 3: 1 Primary Action */}
          <div className="shrink-0">
            {user ? (
              <button
                type="button"
                onClick={handleSignOut}
                className="px-3.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 transition-colors"
              >
                Sign Out
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSignIn}
                className="px-4 py-1.5 text-xs font-medium rounded-md bg-slate-900 text-white dark:bg-sky-600 hover:bg-slate-800 dark:hover:bg-sky-500 whitespace-nowrap shrink-0 transition-colors"
              >
                Sign In
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content Viewport */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-5 space-y-5">
        {/* Workspace Utility Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
          {/* Active Ticker Headline & Price */}
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h1 className="text-xl font-bold font-display text-slate-900 dark:text-slate-100">
              {activeSymbol}
            </h1>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {activeQuote?.name ?? 'NSE / BSE / MCX Terminal'}
            </span>
            <span className="text-xs font-mono text-slate-400 dark:text-slate-500">
              {activeQuote?.exchange ?? inferExchange(activeSymbol)} · {activeQuote?.currency ?? 'INR'}
            </span>
            {activeQuote && (
              <div className="flex items-baseline gap-2.5 font-mono tabular-nums">
                <span className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                  {formatMoney(activeQuote.price, activeQuote.currency)}
                </span>
                <span
                  className={`text-xs font-medium ${
                    activeQuote.change >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {activeQuote.change >= 0 ? '+' : ''}
                  {activeQuote.change.toFixed(2)} ({activeQuote.changePercent >= 0 ? '+' : ''}
                  {activeQuote.changePercent.toFixed(2)}%)
                </span>
              </div>
            )}
            <span className="text-xs text-slate-400 dark:text-slate-500">
              {chartSource} · IST
            </span>
          </div>

          {/* Chart Timeframe, Customization, CSV Export, Stream & Theme Controls */}
          <div className="flex flex-wrap items-center gap-2 relative">
            {/* 45m / 1D Timeframe Selector */}
            <div
              className="flex items-center p-0.5 bg-slate-100 dark:bg-slate-900 rounded-md border border-slate-200 dark:border-slate-800"
              role="group"
              aria-label="Chart timeframe"
            >
              <button
                type="button"
                onClick={() => setTimeframe('45m')}
                className={`px-3 py-1 text-xs font-mono font-medium rounded whitespace-nowrap shrink-0 transition-colors ${
                  timeframe === '45m'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                45m
              </button>
              <button
                type="button"
                onClick={() => setTimeframe('1d')}
                className={`px-3 py-1 text-xs font-mono font-medium rounded whitespace-nowrap shrink-0 transition-colors ${
                  timeframe === '1d'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                1D
              </button>
            </div>

            {/* Chart Style Select */}
            <select
              value={chartStyle}
              onChange={(e) => setChartStyle(e.target.value as ChartStyle)}
              aria-label="Chart style"
              className="px-2.5 py-1.5 text-xs bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700 rounded-md text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-1 focus:ring-sky-500"
            >
              <option value="candlestick">Candlesticks</option>
              <option value="hollow">Hollow Candles</option>
              <option value="heikin_ashi">Heikin-Ashi</option>
              <option value="line">Line Chart</option>
              <option value="area">Area Chart</option>
            </select>

            {/* Indicators & Appearance Popover */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setCustomizeOpen((prev) => !prev)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F172A] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>Indicators</span>
              </button>

              {customizeOpen && (
                <div className="absolute right-0 mt-2 w-80 z-40 bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700 rounded-lg shadow-xl p-4 space-y-4">
                  <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
                    <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Technical Indicators & Chart Style
                    </span>
                    <button
                      type="button"
                      onClick={() => setCustomizeOpen(false)}
                      className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* SuperTrend settings */}
                  <div className="space-y-2">
                    <label className="flex items-center justify-between text-xs font-medium text-slate-800 dark:text-slate-200">
                      <span>SuperTrend Overlay</span>
                      <input
                        type="checkbox"
                        checked={indicators.superTrendEnabled}
                        onChange={(e) =>
                          setIndicators((p) => ({ ...p, superTrendEnabled: e.target.checked }))
                        }
                        className="accent-sky-600"
                      />
                    </label>
                    {indicators.superTrendEnabled && (
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <span className="block text-[10px] text-slate-500 mb-0.5">ATR Period</span>
                          <input
                            type="number"
                            min={2}
                            max={50}
                            value={indicators.superTrendPeriod}
                            onChange={(e) =>
                              setIndicators((p) => ({
                                ...p,
                                superTrendPeriod: Number(e.target.value) || 10,
                              }))
                            }
                            className="w-full px-2 py-1 text-xs font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded"
                          />
                        </div>
                        <div>
                          <span className="block text-[10px] text-slate-500 mb-0.5">Multiplier</span>
                          <input
                            type="number"
                            step="0.5"
                            min={0.5}
                            max={10}
                            value={indicators.superTrendMultiplier}
                            onChange={(e) =>
                              setIndicators((p) => ({
                                ...p,
                                superTrendMultiplier: Number(e.target.value) || 3,
                              }))
                            }
                            className="w-full px-2 py-1 text-xs font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded"
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  {/* MACD settings */}
                  <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <label className="flex items-center justify-between text-xs font-medium text-slate-800 dark:text-slate-200">
                      <span>MACD Oscillator Pane</span>
                      <input
                        type="checkbox"
                        checked={indicators.macdEnabled}
                        onChange={(e) =>
                          setIndicators((p) => ({ ...p, macdEnabled: e.target.checked }))
                        }
                        className="accent-sky-600"
                      />
                    </label>
                    {indicators.macdEnabled && (
                      <div className="grid grid-cols-3 gap-2">
                        <div>
                          <span className="block text-[10px] text-slate-500 mb-0.5">Fast</span>
                          <input
                            type="number"
                            min={2}
                            max={50}
                            value={indicators.macdFast}
                            onChange={(e) =>
                              setIndicators((p) => ({ ...p, macdFast: Number(e.target.value) || 12 }))
                            }
                            className="w-full px-2 py-1 text-xs font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded"
                          />
                        </div>
                        <div>
                          <span className="block text-[10px] text-slate-500 mb-0.5">Slow</span>
                          <input
                            type="number"
                            min={5}
                            max={100}
                            value={indicators.macdSlow}
                            onChange={(e) =>
                              setIndicators((p) => ({ ...p, macdSlow: Number(e.target.value) || 26 }))
                            }
                            className="w-full px-2 py-1 text-xs font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded"
                          />
                        </div>
                        <div>
                          <span className="block text-[10px] text-slate-500 mb-0.5">Signal</span>
                          <input
                            type="number"
                            min={2}
                            max={50}
                            value={indicators.macdSignal}
                            onChange={(e) =>
                              setIndicators((p) => ({
                                ...p,
                                macdSignal: Number(e.target.value) || 9,
                              }))
                            }
                            className="w-full px-2 py-1 text-xs font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded"
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  {/* RSI settings */}
                  <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <label className="flex items-center justify-between text-xs font-medium text-slate-800 dark:text-slate-200">
                      <span>RSI Oscillator Pane</span>
                      <input
                        type="checkbox"
                        checked={indicators.rsiEnabled}
                        onChange={(e) =>
                          setIndicators((p) => ({ ...p, rsiEnabled: e.target.checked }))
                        }
                        className="accent-sky-600"
                      />
                    </label>
                    {indicators.rsiEnabled && (
                      <div className="grid grid-cols-3 gap-2">
                        <div>
                          <span className="block text-[10px] text-slate-500 mb-0.5">Period</span>
                          <input
                            type="number"
                            min={2}
                            max={50}
                            value={indicators.rsiPeriod}
                            onChange={(e) =>
                              setIndicators((p) => ({ ...p, rsiPeriod: Number(e.target.value) || 14 }))
                            }
                            className="w-full px-2 py-1 text-xs font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded"
                          />
                        </div>
                        <div>
                          <span className="block text-[10px] text-slate-500 mb-0.5">Overbought</span>
                          <input
                            type="number"
                            min={55}
                            max={95}
                            value={indicators.rsiOverbought}
                            onChange={(e) =>
                              setIndicators((p) => ({
                                ...p,
                                rsiOverbought: Number(e.target.value) || 70,
                              }))
                            }
                            className="w-full px-2 py-1 text-xs font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded"
                          />
                        </div>
                        <div>
                          <span className="block text-[10px] text-slate-500 mb-0.5">Oversold</span>
                          <input
                            type="number"
                            min={5}
                            max={45}
                            value={indicators.rsiOversold}
                            onChange={(e) =>
                              setIndicators((p) => ({
                                ...p,
                                rsiOversold: Number(e.target.value) || 30,
                              }))
                            }
                            className="w-full px-2 py-1 text-xs font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded"
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Volume & Overlays */}
                  <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                    <label className="flex items-center justify-between text-slate-800 dark:text-slate-200">
                      <span>Volume Bars & SMA(20)</span>
                      <input
                        type="checkbox"
                        checked={indicators.volumeEnabled}
                        onChange={(e) =>
                          setIndicators((p) => ({ ...p, volumeEnabled: e.target.checked }))
                        }
                        className="accent-sky-600"
                      />
                    </label>
                    <label className="flex items-center justify-between text-slate-800 dark:text-slate-200">
                      <span>20-Bar Resistance / Support</span>
                      <input
                        type="checkbox"
                        checked={indicators.showBreakoutLevels}
                        onChange={(e) =>
                          setIndicators((p) => ({ ...p, showBreakoutLevels: e.target.checked }))
                        }
                        className="accent-sky-600"
                      />
                    </label>
                    <label className="flex items-center justify-between text-slate-800 dark:text-slate-200">
                      <span>Chart Gridlines</span>
                      <input
                        type="checkbox"
                        checked={indicators.showGrid}
                        onChange={(e) =>
                          setIndicators((p) => ({ ...p, showGrid: e.target.checked }))
                        }
                        className="accent-sky-600"
                      />
                    </label>
                  </div>

                  {/* Color Palette */}
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                    <span className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                      Candle Palette
                    </span>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setPalette('emerald_crimson')}
                        className={`px-2.5 py-1.5 text-[11px] font-medium rounded border ${
                          palette === 'emerald_crimson'
                            ? 'border-sky-500 bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300'
                            : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        Emerald / Crimson
                      </button>
                      <button
                        type="button"
                        onClick={() => setPalette('cobalt_amber')}
                        className={`px-2.5 py-1.5 text-[11px] font-medium rounded border ${
                          palette === 'cobalt_amber'
                            ? 'border-sky-500 bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300'
                            : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        Cobalt / Amber
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Export Chart CSV */}
            <button
              type="button"
              onClick={handleExportChartCsv}
              disabled={enrichedCandles.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F172A] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 disabled:opacity-40"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Chart CSV</span>
            </button>

            {/* Live Stream Toggle */}
            <button
              type="button"
              onClick={() => setLiveStream((p) => !p)}
              title="Toggle live price feed"
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border whitespace-nowrap shrink-0 transition-colors ${
                liveStream
                  ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F172A] text-slate-500 dark:text-slate-400'
              }`}
            >
              <Radio className="w-3.5 h-3.5" />
              <span>{liveStream ? 'Live' : 'Paused'}</span>
            </button>

            {/* Theme Toggle */}
            <button
              type="button"
              onClick={() => setIsDark((p) => !p)}
              title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F172A] text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Active View Content */}
        {activeView === 'market' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
              {/* Dominant Anchor: Interactive Financial Chart */}
              <div className="lg:col-span-9 bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden flex flex-col">
                <TradingChart
                  symbol={activeSymbol}
                  timeframe={timeframe}
                  candles={enrichedCandles}
                  chartStyle={chartStyle}
                  palette={palette}
                  indicators={indicators}
                  isDark={isDark}
                  loading={chartLoading}
                />

                {/* Technical Indicator Summary Strip */}
                {latestEnriched && (
                  <div className="grid grid-cols-2 sm:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 border-t border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 text-xs">
                    <div className="px-4 py-3">
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        SuperTrend ({indicators.superTrendPeriod}, {indicators.superTrendMultiplier})
                      </div>
                      <div
                        className={`font-mono tabular-nums font-semibold mt-0.5 ${
                          latestEnriched.superTrendTrend === 1
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {latestEnriched.superTrendTrend === 1 ? 'Bullish' : 'Bearish'} ·{' '}
                        {latestEnriched.superTrend?.toFixed(2) ?? '—'}
                      </div>
                    </div>

                    <div className="px-4 py-3">
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        MACD ({indicators.macdFast}, {indicators.macdSlow}, {indicators.macdSignal})
                      </div>
                      <div
                        className={`font-mono tabular-nums font-semibold mt-0.5 ${
                          (latestEnriched.macdHistogram ?? 0) >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {latestEnriched.macd?.toFixed(2) ?? '—'} /{' '}
                        {latestEnriched.macdSignal?.toFixed(2) ?? '—'}
                      </div>
                    </div>

                    <div className="px-4 py-3">
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        RSI ({indicators.rsiPeriod})
                      </div>
                      <div
                        className={`font-mono tabular-nums font-semibold mt-0.5 ${
                          (latestEnriched.rsi ?? 50) >= indicators.rsiOverbought
                            ? 'text-rose-600 dark:text-rose-400'
                            : (latestEnriched.rsi ?? 50) <= indicators.rsiOversold
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-violet-600 dark:text-violet-400'
                        }`}
                      >
                        {latestEnriched.rsi !== null ? latestEnriched.rsi.toFixed(1) : '—'} ·{' '}
                        {latestEnriched.rsi === null
                          ? '—'
                          : latestEnriched.rsi >= indicators.rsiOverbought
                          ? 'Overbought'
                          : latestEnriched.rsi <= indicators.rsiOversold
                          ? 'Oversold'
                          : 'Neutral'}
                      </div>
                    </div>

                    <div className="px-4 py-3">
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        20-Bar Breakout Levels
                      </div>
                      <div className="font-mono tabular-nums font-semibold text-slate-800 dark:text-slate-200 mt-0.5">
                        R {latestEnriched.resistance20?.toFixed(2) ?? '—'} · S{' '}
                        {latestEnriched.support20?.toFixed(2) ?? '—'}
                      </div>
                    </div>

                    <div className="px-4 py-3 flex items-center justify-between gap-2">
                      <div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Relative Volume
                        </div>
                        <div className="font-mono tabular-nums font-semibold text-slate-800 dark:text-slate-200 mt-0.5">
                          {(latestEnriched.rvol ?? 1).toFixed(2)}x Avg
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          void handleCreateAlertRule({
                            symbol: activeSymbol,
                            timeframe,
                            condition: 'BREAKOUT',
                            threshold: 0,
                          });
                          setActiveView('alerts');
                        }}
                        title="Create alert for this symbol"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800 shrink-0"
                      >
                        <Bell className="w-3 h-3" />
                        <span>Alert</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Right Sidebar: Watchlist */}
              <aside className="lg:col-span-3 bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded-lg flex flex-col overflow-hidden">
                <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-semibold font-display text-slate-900 dark:text-slate-100">
                      Watchlist
                    </h2>
                    <span className="text-[11px] font-mono tabular-nums text-slate-400">
                      {watchlist.length} symbols
                    </span>
                  </div>

                  {/* Exchange Filter Segmented Tabs */}
                  <div className="grid grid-cols-4 p-0.5 bg-slate-100 dark:bg-slate-900 rounded-md border border-slate-200 dark:border-slate-800">
                    {(['ALL', 'NSE', 'BSE', 'MCX'] as const).map((ex) => (
                      <button
                        key={ex}
                        type="button"
                        onClick={() => setWatchlistExchange(ex)}
                        className={`py-1 text-[11px] font-medium rounded transition-colors ${
                          watchlistExchange === ex
                            ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                            : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                        }`}
                      >
                        {ex === 'ALL' ? 'All' : ex}
                      </button>
                    ))}
                  </div>

                  <form onSubmit={handleAddWatchlist} className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={tickerInput}
                      onChange={(e) => setTickerInput(e.target.value.toUpperCase())}
                      placeholder={
                        addExchangeMode === 'MCX'
                          ? 'GOLD or CRUDEOIL'
                          : addExchangeMode === 'BSE'
                          ? 'WIPRO or 500325.BO'
                          : 'WIPRO or ^NSEI'
                      }
                      className="flex-1 min-w-0 px-2.5 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-sky-500"
                    />
                    <select
                      value={addExchangeMode}
                      onChange={(e) =>
                        setAddExchangeMode(e.target.value as 'NSE' | 'BSE' | 'MCX' | 'RAW')
                      }
                      aria-label="Exchange suffix"
                      className="px-1.5 py-1.5 text-[11px] font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-700 dark:text-slate-200 focus:outline-none"
                    >
                      <option value="NSE">NSE</option>
                      <option value="BSE">BSE</option>
                      <option value="MCX">MCX</option>
                      <option value="RAW">Raw</option>
                    </select>
                    <button
                      type="submit"
                      className="px-2.5 py-1.5 text-xs font-medium rounded-md bg-slate-900 text-white dark:bg-sky-600 hover:bg-slate-800 dark:hover:bg-sky-500 shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </form>
                </div>

                <ul className="flex-1 divide-y divide-slate-100 dark:divide-slate-800/70 overflow-y-auto max-h-[540px]">
                  {watchlist
                    .filter((sym) => {
                      if (watchlistExchange === 'ALL') return true;
                      const ex = quotes[sym]?.exchange ?? inferExchange(sym);
                      return ex === watchlistExchange;
                    })
                    .map((sym) => {
                      const q = quotes[sym];
                      const ex = q?.exchange ?? inferExchange(sym);
                      const sig = scannerSignals.find(
                        (s) => s.symbol === sym && s.timeframe === timeframe
                      );
                      const isSelected = sym === activeSymbol;
                      const up = (q?.change ?? 0) >= 0;

                      return (
                        <li
                          key={sym}
                          className={`group flex items-center justify-between gap-2 px-3.5 py-2.5 cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-sky-50/80 dark:bg-sky-950/35'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                          }`}
                          onClick={() => setActiveSymbol(sym)}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                                {sym}
                              </span>
                              <span className="text-[10px] font-mono text-slate-400">
                                · {ex}
                              </span>
                              {sig && (
                                <span
                                  className={`text-[10px] font-medium ${
                                    sig.type === 'BREAKOUT'
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : 'text-rose-600 dark:text-rose-400'
                                  }`}
                                >
                                  {sig.type === 'BREAKOUT' ? 'BO' : 'BD'}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[125px]">
                              {q?.name ?? 'Loading...'}
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <div className="text-right font-mono tabular-nums">
                              <div className="text-xs font-medium text-slate-900 dark:text-slate-100">
                                {q ? formatMoney(q.price, q.currency) : '—'}
                              </div>
                              <div
                                className={`text-[11px] inline-flex items-center gap-0.5 ${
                                  up
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-rose-600 dark:text-rose-400'
                                }`}
                              >
                                {up ? (
                                  <ArrowUpRight className="w-3 h-3" />
                                ) : (
                                  <ArrowDownRight className="w-3 h-3" />
                                )}
                                {q ? `${up ? '+' : ''}${q.changePercent.toFixed(2)}%` : '0.00%'}
                              </div>
                            </div>
                            {watchlist.length > 1 && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void handleRemoveWatchlist(sym);
                                }}
                                title={`Remove ${sym}`}
                                className="opacity-0 group-hover:opacity-100 p-1 text-slate-400 hover:text-rose-500 transition-opacity"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </li>
                      );
                    })}
                </ul>
              </aside>
            </div>

            {/* Breakout & Breakdown Scanner directly accessible below chart */}
            <SignalsPanel
              signals={scannerSignals}
              scanning={scanning}
              onRefreshScan={() => void runSignalScan()}
              onSelectSignal={inspectSymbolOnChart}
              activeSymbol={activeSymbol}
              activeTimeframe={timeframe}
            />
          </div>
        )}

        {activeView === 'signals' && (
          <SignalsPanel
            signals={scannerSignals}
            scanning={scanning}
            onRefreshScan={() => void runSignalScan()}
            onSelectSignal={inspectSymbolOnChart}
            activeSymbol={activeSymbol}
            activeTimeframe={timeframe}
          />
        )}

        {activeView === 'portfolio' && (
          <PortfolioView
            holdings={holdings}
            quotes={quotes}
            signals={scannerSignals}
            onAddHolding={handleAddHolding}
            onUpdateHolding={handleUpdateHolding}
            onDeleteHolding={handleDeleteHolding}
            onInspectSymbol={inspectSymbolOnChart}
          />
        )}

        {activeView === 'alerts' && (
          <AlertsView
            rules={alertRules}
            events={alertEvents}
            quotes={quotes}
            soundEnabled={soundEnabled}
            onToggleSound={() => setSoundEnabled((p) => !p)}
            onCreateRule={handleCreateAlertRule}
            onToggleRule={handleToggleAlertRule}
            onDeleteRule={handleDeleteAlertRule}
            onAcknowledgeEvent={handleAcknowledgeEvent}
            onClearEvents={handleClearEvents}
            onInspectSymbol={inspectSymbolOnChart}
          />
        )}
      </main>

      {/* Non-blocking Real-Time Alert Toasts */}
      {toasts.length > 0 && (
        <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none">
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className="pointer-events-auto bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700 rounded-lg shadow-lg p-3.5 flex items-start justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                  <span>{toast.symbol}</span>
                  <span className="text-slate-400" aria-hidden="true">·</span>
                  <span className="font-mono">{toast.timeframe === '45m' ? '45m' : '1D'}</span>
                  <span className="text-slate-400" aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {formatMoney(toast.price, quotes[toast.symbol]?.currency ?? 'INR')}
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                  {toast.message}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setToasts((prev) => prev.filter((t) => t.id !== toast.id))}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
