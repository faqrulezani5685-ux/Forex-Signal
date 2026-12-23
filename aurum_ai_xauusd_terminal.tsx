import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  Activity,
  TrendingUp,
  TrendingDown,
  Minus,
  ShieldAlert,
  Bell,
  Settings,
  BarChart2,
  Layers,
  Calendar,
  History,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Info,
  Clock,
  Zap,
  Globe,
  Send,
  Search,
  Filter,
  Cpu,
  Target,
  Sliders,
  Radio,
  Lock,
  ExternalLink,
  X,
  ChevronRight
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RechartsTooltip,
  ReferenceLine
} from 'recharts';

// ============================================================================
// CONSTANTS & CONFIGURATION
// ============================================================================

const TIMEFRAMES = ['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1', 'W1'];

const TF_CONFIG = {
  M1: { label: '1m', volatility: 0.9, stepMs: 60 * 1000, count: 72 },
  M5: { label: '5m', volatility: 1.8, stepMs: 5 * 60 * 1000, count: 72 },
  M15: { label: '15m', volatility: 3.1, stepMs: 15 * 60 * 1000, count: 72 },
  M30: { label: '30m', volatility: 4.5, stepMs: 30 * 60 * 1000, count: 72 },
  H1: { label: '1H', volatility: 6.4, stepMs: 60 * 60 * 1000, count: 72 },
  H4: { label: '4H', volatility: 11.2, stepMs: 4 * 60 * 60 * 1000, count: 72 },
  D1: { label: '1D', volatility: 19.5, stepMs: 24 * 60 * 60 * 1000, count: 72 },
  W1: { label: '1W', volatility: 36.0, stepMs: 7 * 24 * 60 * 60 * 1000, count: 60 },
};

const INITIAL_BASE_PRICE = 2845.60;

// Deterministic pseudo-random helper for stable chart generation per timeframe
function seededRandom(seed) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

// ============================================================================
// TECHNICAL INDICATOR & SMC ENGINE
// ============================================================================

function calculateEMA(closes, period) {
  const k = 2 / (period + 1);
  const result = [];
  let ema = closes[0];
  for (let i = 0; i < closes.length; i++) {
    if (i === 0) {
      ema = closes[0];
    } else {
      ema = closes[i] * k + ema * (1 - k);
    }
    result.push(Number(ema.toFixed(2)));
  }
  return result;
}

function calculateBollingerBands(closes, period = 20, mult = 2) {
  return closes.map((_, i) => {
    const start = Math.max(0, i - period + 1);
    const slice = closes.slice(start, i + 1);
    const mean = slice.reduce((a, b) => a + b, 0) / slice.length;
    const variance = slice.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / slice.length;
    const std = Math.sqrt(variance);
    return {
      mid: mean,
      upper: mean + mult * std,
      lower: mean - mult * std,
    };
  });
}

function calculateRSI(closes, period = 14) {
  const rsi = new Array(closes.length).fill(50);
  let gains = 0;
  let losses = 0;
  for (let i = 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;
    if (i <= period) {
      gains += gain / period;
      losses += loss / period;
    } else {
      gains = (gains * (period - 1) + gain) / period;
      losses = (losses * (period - 1) + loss) / period;
    }
    const rs = losses === 0 ? 100 : gains / losses;
    rsi[i] = Number((100 - 100 / (1 + rs)).toFixed(1));
  }
  return rsi;
}

function calculateMACD(closes) {
  const ema12 = calculateEMA(closes, 12);
  const ema26 = calculateEMA(closes, 26);
  const macdLine = ema12.map((v, i) => Number((v - ema26[i]).toFixed(2)));
  const signalLine = calculateEMA(macdLine, 9);
  const histogram = macdLine.map((v, i) => Number((v - signalLine[i]).toFixed(2)));
  return { macdLine, signalLine, histogram };
}

function calculateATR(candles, period = 14) {
  const trs = candles.map((c, i) => {
    if (i === 0) return c.high - c.low;
    const prev = candles[i - 1].close;
    return Math.max(c.high - c.low, Math.abs(c.high - prev), Math.abs(c.low - prev));
  });
  const atr = [];
  let sum = 0;
  for (let i = 0; i < trs.length; i++) {
    if (i < period) {
      sum += trs[i];
      atr.push(Number((sum / (i + 1)).toFixed(2)));
    } else {
      const val = (atr[i - 1] * (period - 1) + trs[i]) / period;
      atr.push(Number(val.toFixed(2)));
    }
  }
  return atr;
}

function generateOHLCSeries(timeframe, livePrice, seedOffset = 0) {
  const cfg = TF_CONFIG[timeframe] || TF_CONFIG.M15;
  const seed = timeframe.split('').reduce((acc, ch) => acc + ch.charCodeAt(0) * 31, 1000) + seedOffset * 97;
  const rand = seededRandom(seed);
  const now = Date.now();
  const candles = [];

  // Walk backwards from livePrice so the last candle ends cleanly at livePrice
  let price = livePrice;
  const raw = [];
  for (let i = 0; i < cfg.count; i++) {
    const bias = Math.sin((i + seedOffset) / 9) * 0.25 + 0.04; // subtle bullish trend
    const change = (rand() - 0.5 + bias * 0.35) * cfg.volatility;
    const open = price - change;
    const close = price;
    const wickUp = rand() * cfg.volatility * 0.55;
    const wickDown = rand() * cfg.volatility * 0.55;
    const high = Math.max(open, close) + wickUp;
    const low = Math.min(open, close) - wickDown;
    const volume = Math.floor(850 + rand() * 3200 + Math.abs(change) * 140);
    raw.unshift({
      time: new Date(now - i * cfg.stepMs),
      open: Number(open.toFixed(2)),
      high: Number(high.toFixed(2)),
      low: Number(low.toFixed(2)),
      close: Number(close.toFixed(2)),
      volume,
    });
    price = open;
  }

  raw.forEach((c, idx) => candles.push({ ...c, idx }));

  const closes = candles.map((c) => c.close);
  const ema20 = calculateEMA(closes, 20);
  const ema50 = calculateEMA(closes, 50);
  const ema100 = calculateEMA(closes, 100);
  const ema200 = calculateEMA(closes, 200);
  const bb = calculateBollingerBands(closes, 20, 2);
  const rsi = calculateRSI(closes, 14);
  const macd = calculateMACD(closes);
  const atr = calculateATR(candles, 14);

  const highMax = Math.max(...candles.map((c) => c.high));
  const lowMin = Math.min(...candles.map((c) => c.low));
  const range = highMax - lowMin || 1;

  // Fibonacci retracement levels
  const fib = [
    { label: '0.0% (High)', ratio: 0, price: highMax },
    { label: '23.6%', ratio: 0.236, price: highMax - range * 0.236 },
    { label: '38.2%', ratio: 0.382, price: highMax - range * 0.382 },
    { label: '50.0% (EQ)', ratio: 0.5, price: highMax - range * 0.5 },
    { label: '61.8% (OTE)', ratio: 0.618, price: highMax - range * 0.618 },
    { label: '78.6%', ratio: 0.786, price: highMax - range * 0.786 },
    { label: '100% (Low)', ratio: 1, price: lowMin },
  ];

  // Support & Resistance levels
  const srLevels = [
    { type: 'R2', price: Number((highMax - range * 0.05).toFixed(2)), label: 'Major Resistance' },
    { type: 'R1', price: Number((highMax - range * 0.22).toFixed(2)), label: 'Intraday Supply' },
    { type: 'S1', price: Number((lowMin + range * 0.28).toFixed(2)), label: 'Demand Pivot' },
    { type: 'S2', price: Number((lowMin + range * 0.06).toFixed(2)), label: 'Major Support' },
  ];

  // Smart Money Concepts: Order Blocks & Fair Value Gaps
  const len = candles.length;
  const orderBlocks = [
    {
      type: 'BULLISH',
      label: 'Bullish OB',
      startIdx: Math.max(8, len - 28),
      endIdx: len - 1,
      top: Number((candles[Math.max(8, len - 28)].high).toFixed(2)),
      bottom: Number((candles[Math.max(8, len - 28)].low).toFixed(2)),
    },
    {
      type: 'BEARISH',
      label: 'Bearish OB',
      startIdx: Math.max(12, len - 46),
      endIdx: Math.max(20, len - 10),
      top: Number((highMax - range * 0.03).toFixed(2)),
      bottom: Number((highMax - range * 0.11).toFixed(2)),
    },
  ];

  const fvgs = [
    {
      type: 'BULLISH',
      label: 'FVG +',
      startIdx: Math.max(10, len - 19),
      endIdx: Math.min(len - 1, len - 2),
      top: Number((candles[Math.max(10, len - 19)].close + cfg.volatility * 0.45).toFixed(2)),
      bottom: Number((candles[Math.max(10, len - 19)].close - cfg.volatility * 0.15).toFixed(2)),
    },
    {
      type: 'BEARISH',
      label: 'FVG -',
      startIdx: Math.max(14, len - 36),
      endIdx: Math.max(18, len - 18),
      top: Number((candles[Math.max(14, len - 36)].open + cfg.volatility * 0.35).toFixed(2)),
      bottom: Number((candles[Math.max(14, len - 36)].open - cfg.volatility * 0.15).toFixed(2)),
    },
  ];

  // Structure & Liquidity markers
  const markers = [
    { idx: Math.max(6, len - 52), type: 'SWEEP', label: 'BSL Sweep', position: 'above', color: '#f59e0b' },
    { idx: Math.max(10, len - 34), type: 'CHoCH', label: 'CHoCH', position: 'below', color: '#06b6d4' },
    { idx: Math.max(14, len - 18), type: 'BOS', label: 'BOS ↑', position: 'above', color: '#10b981' },
    { idx: Math.max(16, len - 9), type: 'SWEEP', label: 'SSL Sweep', position: 'below', color: '#f59e0b' },
  ];

  return {
    candles,
    ema20,
    ema50,
    ema100,
    ema200,
    bb,
    rsi,
    macd,
    atr,
    fib,
    srLevels,
    orderBlocks,
    fvgs,
    markers,
    highMax,
    lowMin,
  };
}

function generateAISignal(data, timeframe, modeOverride = null) {
  const { candles, ema20, ema50, ema200, rsi, macd, atr } = data;
  const last = candles[candles.length - 1];
  const lastPrice = last.close;
  const lastEma20 = ema20[ema20.length - 1];
  const lastEma50 = ema50[ema50.length - 1];
  const lastEma200 = ema200[ema200.length - 1];
  const lastRsi = rsi[rsi.length - 1];
  const lastHist = macd.histogram[macd.histogram.length - 1];
  const lastAtr = Math.max(1.2, atr[atr.length - 1]);

  // Confluence scoring
  let score = 50;
  if (lastPrice > lastEma20) score += 8; else score -= 8;
  if (lastEma20 > lastEma50) score += 10; else score -= 10;
  if (lastEma50 > lastEma200) score += 7; else score -= 7;
  if (lastRsi > 52 && lastRsi < 72) score += 7;
  if (lastRsi < 48 && lastRsi > 28) score -= 7;
  if (lastHist > 0) score += 6; else score -= 6;

  let direction = score >= 58 ? 'BUY' : score <= 42 ? 'SELL' : 'WAIT';
  if (modeOverride) direction = modeOverride;

  const confidence =
    direction === 'WAIT'
      ? 48 + Math.round(Math.abs(score - 50) * 0.4)
      : Math.min(91, Math.max(61, Math.round(55 + Math.abs(score - 50) * 1.15)));

  const riskDist = Number((lastAtr * 1.35).toFixed(2));
  let entryLow, entryHigh, sl, tp1, tp2, tp3, rr;

  if (direction === 'BUY') {
    entryLow = Number((lastPrice - lastAtr * 0.35).toFixed(2));
    entryHigh = Number((lastPrice + lastAtr * 0.1).toFixed(2));
    sl = Number((lastPrice - riskDist).toFixed(2));
    tp1 = Number((lastPrice + riskDist * 1.5).toFixed(2));
    tp2 = Number((lastPrice + riskDist * 2.5).toFixed(2));
    tp3 = Number((lastPrice + riskDist * 3.6).toFixed(2));
    rr = '1:2.5';
  } else if (direction === 'SELL') {
    entryLow = Number((lastPrice - lastAtr * 0.1).toFixed(2));
    entryHigh = Number((lastPrice + lastAtr * 0.35).toFixed(2));
    sl = Number((lastPrice + riskDist).toFixed(2));
    tp1 = Number((lastPrice - riskDist * 1.5).toFixed(2));
    tp2 = Number((lastPrice - riskDist * 2.5).toFixed(2));
    tp3 = Number((lastPrice - riskDist * 3.6).toFixed(2));
    rr = '1:2.5';
  } else {
    entryLow = Number((lastPrice - lastAtr * 0.4).toFixed(2));
    entryHigh = Number((lastPrice + lastAtr * 0.4).toFixed(2));
    sl = Number((lastPrice - riskDist).toFixed(2));
    tp1 = Number((lastPrice + riskDist * 1.2).toFixed(2));
    tp2 = Number((lastPrice + riskDist * 2.0).toFixed(2));
    tp3 = Number((lastPrice + riskDist * 2.8).toFixed(2));
    rr = 'N/A';
  }

  const rationales = {
    BUY: `Bullish confluence detected on ${timeframe}: Price holds above EMA 20/50 alignment with recent Break of Structure (BOS ↑) and bullish FVG defense. RSI (${lastRsi}) shows room to expand before overbought territory. Higher-timeframe H4 bias supports long continuation.`,
    SELL: `Bearish structure confirmed on ${timeframe}: Price rejected supply zone near Bearish Order Block with negative MACD histogram (${lastHist}). Awaiting minor pullback into entry zone before targeting lower liquidity pools.`,
    WAIT: `Mixed directional momentum on ${timeframe}: EMA stack is compressing near equilibrium with RSI (${lastRsi}) neutral. AI recommends preserving capital until a decisive BOS or liquidity sweep resolves the range.`,
  };

  const invalidation =
    direction === 'BUY'
      ? `Close below $${sl.toFixed(2)} (invalidates Bullish Order Block)`
      : direction === 'SELL'
      ? `Close above $${sl.toFixed(2)} (invalidates Bearish Supply)`
      : `Clean candle close outside $${(lastPrice - lastAtr).toFixed(2)} – $${(lastPrice + lastAtr).toFixed(2)}`;

  return {
    direction,
    timeframe,
    entryPrice: lastPrice,
    entryZone: `$${entryLow.toFixed(2)} – $${entryHigh.toFixed(2)}`,
    sl,
    tp1,
    tp2,
    tp3,
    rr,
    confidence,
    generatedAt: new Date(),
    expiry: timeframe === 'M1' || timeframe === 'M5' ? '45 mins' : timeframe === 'M15' ? '2 hours' : '6 hours',
    invalidation,
    rationale: rationales[direction],
    metrics: {
      rsi: lastRsi,
      macdHist: lastHist,
      atr: lastAtr,
      emaTrend: lastEma20 > lastEma50 ? 'Bullish Stack' : 'Bearish Stack',
      trendStrength: Math.min(96, Math.max(24, Math.round(Math.abs(lastEma20 - lastEma50) / lastAtr * 28 + 38))),
    },
  };
}

// ============================================================================
// MOCK DATA: ECONOMIC CALENDAR, MTF MATRIX & BACKTEST HISTORY
// ============================================================================

const ECONOMIC_EVENTS = [
  {
    id: 'ev1',
    time: 'Today, 21:30 SGT',
    countdown: '00:04:12',
    currency: 'USD',
    impact: 'HIGH',
    title: 'US Core CPI (MoM & YoY)',
    forecast: '0.3% / 2.9%',
    previous: '0.2% / 2.7%',
    dxyCorrelation: 'Strong Inverse',
    note: 'AI reduces signal confidence by 25% ±15m around release.',
  },
  {
    id: 'ev2',
    time: 'Tomorrow, 03:00 SGT',
    countdown: '05:34:12',
    currency: 'USD',
    impact: 'HIGH',
    title: 'FOMC Rate Decision & Statement',
    forecast: '4.25%',
    previous: '4.50%',
    dxyCorrelation: 'Extreme Inverse',
    note: 'Auto-switch to WAIT recommended during press conference.',
  },
  {
    id: 'ev3',
    time: 'Thu, 21:30 SGT',
    countdown: '24:04:00',
    currency: 'USD',
    impact: 'MEDIUM',
    title: 'Initial Jobless Claims',
    forecast: '220K',
    previous: '217K',
    dxyCorrelation: 'Moderate Inverse',
    note: 'Monitors labor resilience ahead of NFP.',
  },
  {
    id: 'ev4',
    time: 'Fri, 21:30 SGT',
    countdown: '48:04:00',
    currency: 'USD',
    impact: 'HIGH',
    title: 'Non-Farm Payrolls (NFP)',
    forecast: '185K',
    previous: '227K',
    dxyCorrelation: 'Extreme Inverse',
    note: 'Typical XAUUSD volatility spike: $18–$35 range.',
  },
  {
    id: 'ev5',
    time: 'Fri, 23:00 SGT',
    countdown: '49:34:00',
    currency: 'USD',
    impact: 'LOW',
    title: 'Michigan Consumer Sentiment',
    forecast: '74.1',
    previous: '74.0',
    dxyCorrelation: 'Mild Inverse',
    note: 'Watch 5-year inflation expectations component.',
  },
];

const MTF_MATRIX = [
  { tf: 'H4', role: 'Overall Direction', trend: 'BULLISH', rsi: 61.4, macd: '+4.28', structure: 'BOS ↑', alignment: 92, bias: 'Primary long bias above $2,812.40 demand zone' },
  { tf: 'H1', role: 'Trend Confirmation', trend: 'BULLISH', rsi: 58.2, macd: '+2.14', structure: 'BOS ↑', alignment: 86, bias: 'Clean higher highs & higher lows, EMA20 > EMA50' },
  { tf: 'M15', role: 'Trading Opportunities', trend: 'BULLISH', rsi: 55.7, macd: '+0.82', structure: 'CHoCH', alignment: 79, bias: 'Retesting unfilled bullish FVG ($2,838.5–$2,841.2)' },
  { tf: 'M5', role: 'Entry Points', trend: 'NEUTRAL', rsi: 49.8, macd: '-0.12', structure: 'SSL Sweep', alignment: 64, bias: 'Awaiting bullish engulfing rejection after sweep' },
  { tf: 'M1', role: 'Optional Refinement', trend: 'BEARISH', rsi: 43.1, macd: '-0.25', structure: 'Internal BOS', alignment: 48, bias: 'Micro pullback into M5 OB; wait for flip' },
];

const SIGNAL_HISTORY = [
  { id: 'SIG-1048', time: '2026-12-23 18:15', pair: 'XAUUSD', tf: 'M15', dir: 'BUY', entry: 2834.20, exit: 2845.10, hit: 'TP2', rMultiple: 2.5, spreadCost: 0.28, pnl: 1090, outcome: 'WIN' },
  { id: 'SIG-1047', time: '2026-12-23 14:00', pair: 'XAUUSD', tf: 'H1', dir: 'SELL', entry: 2848.80, exit: 2852.90, hit: 'SL', rMultiple: -1.0, spreadCost: 0.30, pnl: -440, outcome: 'LOSS' },
  { id: 'SIG-1046', time: '2026-12-23 09:30', pair: 'XAUUSD', tf: 'M15', dir: 'BUY', entry: 2826.50, exit: 2835.00, hit: 'TP1', rMultiple: 1.5, spreadCost: 0.25, pnl: 825, outcome: 'WIN' },
  { id: 'SIG-1045', time: '2026-12-22 21:00', pair: 'XAUUSD', tf: 'M30', dir: 'BUY', entry: 2815.40, exit: 2829.80, hit: 'TP3', rMultiple: 3.4, spreadCost: 0.32, pnl: 1408, outcome: 'WIN' },
  { id: 'SIG-1044', time: '2026-12-22 15:45', pair: 'XAUUSD', tf: 'M5', dir: 'SELL', entry: 2822.10, exit: 2821.80, hit: 'BE', rMultiple: 0.0, spreadCost: 0.26, pnl: -26, outcome: 'BE' },
  { id: 'SIG-1043', time: '2026-12-22 10:15', pair: 'XAUUSD', tf: 'H1', dir: 'BUY', entry: 2804.60, exit: 2817.40, hit: 'TP2', rMultiple: 2.3, spreadCost: 0.29, pnl: 1251, outcome: 'WIN' },
  { id: 'SIG-1042', time: '2026-12-21 19:00', pair: 'XAUUSD', tf: 'M15', dir: 'SELL', entry: 2811.00, exit: 2815.20, hit: 'SL', rMultiple: -1.0, spreadCost: 0.31, pnl: -451, outcome: 'LOSS' },
  { id: 'SIG-1041', time: '2026-12-21 11:30', pair: 'XAUUSD', tf: 'H4', dir: 'BUY', entry: 2788.50, exit: 2809.20, hit: 'TP2', rMultiple: 2.6, spreadCost: 0.35, pnl: 2035, outcome: 'WIN' },
];

const EQUITY_CURVE_DATA = [
  { trade: 'T0', gross: 10000, net: 10000 },
  { trade: 'T1', gross: 10650, net: 10590 },
  { trade: 'T2', gross: 11200, net: 11080 },
  { trade: 'T3', gross: 10750, net: 10570 },
  { trade: 'T4', gross: 11850, net: 11610 },
  { trade: 'T5', gross: 12900, net: 12590 },
  { trade: 'T6', gross: 12500, net: 12120 },
  { trade: 'T7', gross: 13850, net: 13410 },
  { trade: 'T8', gross: 14920, net: 14415 },
  { trade: 'T9', gross: 14480, net: 13910 },
  { trade: 'T10', gross: 15890, net: 15250 },
  { trade: 'T11', gross: 16980, net: 16280 },
];

// ============================================================================
// HELPER: FORMAT TIME
// ============================================================================

function formatChartTime(date, tf) {
  if (tf === 'D1' || tf === 'W1') {
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  }
  return date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false });
}

// ============================================================================
// INTERACTIVE HIGH-PRECISION SVG CANDLESTICK CHART
// ============================================================================

function CandlestickChart({ data, signal, timeframe, overlays, subPane }) {
  const containerRef = useRef(null);
  const [hoverIdx, setHoverIdx] = useState(null);

  const { candles, ema20, ema50, ema100, ema200, bb, rsi, macd, atr, fib, srLevels, orderBlocks, fvgs, markers } = data;

  const width = 960;
  const mainHeight = 360;
  const subHeight = subPane !== 'NONE' ? 110 : 0;
  const pad = { top: 20, right: 74, bottom: 26, left: 10 };
  const plotW = width - pad.left - pad.right;
  const plotH = mainHeight - pad.top - pad.bottom;

  // Determine vertical price scale including signal lines if active
  const allPrices = candles.flatMap((c) => [c.high, c.low]);
  if (overlays.signalLines && signal) {
    allPrices.push(signal.sl, signal.tp2);
  }
  const minP = Math.min(...allPrices);
  const maxP = Math.max(...allPrices);
  const pPad = (maxP - minP) * 0.08 || 1;
  const yMin = minP - pPad;
  const yMax = maxP + pPad;

  const xScale = (i) => pad.left + (i / Math.max(1, candles.length - 1)) * plotW;
  const yScale = (p) => pad.top + ((yMax - p) / (yMax - yMin)) * plotH;
  const candleW = Math.max(3, Math.min(10, (plotW / candles.length) * 0.68));

  const handleMouseMove = (e) => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * width;
    const idx = Math.round(((relX - pad.left) / plotW) * (candles.length - 1));
    if (idx >= 0 && idx < candles.length) {
      setHoverIdx(idx);
    } else {
      setHoverIdx(null);
    }
  };

  const makeLinePath = (series) =>
    series.map((v, i) => `${i === 0 ? 'M' : 'L'} ${xScale(i).toFixed(1)} ${yScale(v).toFixed(1)}`).join(' ');

  const hoveredCandle = hoverIdx !== null ? candles[hoverIdx] : candles[candles.length - 1];

  // Grid ticks
  const yTicks = Array.from({ length: 6 }, (_, i) => yMin + ((yMax - yMin) * i) / 5);

  return (
    <div
      ref={containerRef}
      className="relative w-full select-none"
      onMouseMove={handleMouseMove}
      onMouseLeave={() => setHoverIdx(null)}
    >
      {/* Floating OHLCV Readout Strip */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-1.5 bg-[#0b0f19]/90 border-b border-[#1f2937] text-[11px] font-mono">
        <span className="text-amber-400 font-semibold">XAUUSD · {timeframe}</span>
        <span className="text-slate-400">
          O: <span className="text-slate-100">{hoveredCandle.open.toFixed(2)}</span>
        </span>
        <span className="text-slate-400">
          H: <span className="text-emerald-400">{hoveredCandle.high.toFixed(2)}</span>
        </span>
        <span className="text-slate-400">
          L: <span className="text-red-400">{hoveredCandle.low.toFixed(2)}</span>
        </span>
        <span className="text-slate-400">
          C:{' '}
          <span className={hoveredCandle.close >= hoveredCandle.open ? 'text-emerald-400' : 'text-red-400'}>
            {hoveredCandle.close.toFixed(2)}
          </span>
        </span>
        <span className="text-slate-400">
          Vol: <span className="text-cyan-400">{hoveredCandle.volume.toLocaleString()}</span>
        </span>
        {overlays.ema && (
          <span className="hidden sm:inline-flex gap-2 ml-auto text-[10px]">
            <span className="text-cyan-400">EMA20</span>
            <span className="text-amber-400">EMA50</span>
            <span className="text-purple-400">EMA100</span>
            <span className="text-slate-300">EMA200</span>
          </span>
        )}
      </div>

      {/* Main SVG Candlestick Canvas */}
      <svg viewBox={`0 0 ${width} ${mainHeight}`} className="w-full h-auto block bg-[#090d16]">
        {/* Horizontal Price Grid */}
        {yTicks.map((tick, idx) => (
          <g key={idx}>
            <line
              x1={pad.left}
              y1={yScale(tick)}
              x2={width - pad.right}
              y2={yScale(tick)}
              stroke="#1f2937"
              strokeDasharray="2 4"
              strokeWidth="1"
            />
            <text
              x={width - pad.right + 6}
              y={yScale(tick) + 3.5}
              fill="#64748b"
              fontSize="10"
              fontFamily="ui-monospace, monospace"
            >
              {tick.toFixed(2)}
            </text>
          </g>
        ))}

        {/* Fibonacci Retracement */}
        {overlays.fib &&
          fib.map((level, i) => (
            <g key={i}>
              <line
                x1={pad.left}
                y1={yScale(level.price)}
                x2={width - pad.right}
                y2={yScale(level.price)}
                stroke={level.ratio === 0.618 ? '#eab308' : '#334155'}
                strokeDasharray="4 4"
                strokeWidth="1"
              />
              <text
                x={pad.left + 4}
                y={yScale(level.price) - 3}
                fill={level.ratio === 0.618 ? '#eab308' : '#64748b'}
                fontSize="9"
                fontFamily="ui-monospace, monospace"
              >
                Fib {level.label} ({level.price.toFixed(2)})
              </text>
            </g>
          ))}

        {/* Support & Resistance Lines */}
        {overlays.sr &&
          srLevels.map((lv, i) => (
            <g key={i}>
              <line
                x1={pad.left}
                y1={yScale(lv.price)}
                x2={width - pad.right}
                y2={yScale(lv.price)}
                stroke={lv.type.startsWith('R') ? '#ef4444' : '#10b981'}
                strokeOpacity="0.45"
                strokeDasharray="6 3"
                strokeWidth="1.2"
              />
              <text
                x={pad.left + 6}
                y={yScale(lv.price) - 4}
                fill={lv.type.startsWith('R') ? '#f87171' : '#34d399'}
                fontSize="9"
                fontFamily="ui-monospace, monospace"
              >
                {lv.type}: {lv.label}
              </text>
            </g>
          ))}

        {/* SMC Order Blocks */}
        {overlays.ob &&
          orderBlocks.map((ob, i) => {
            const x1 = xScale(ob.startIdx);
            const x2 = xScale(ob.endIdx);
            const yTop = yScale(ob.top);
            const yBot = yScale(ob.bottom);
            const isBull = ob.type === 'BULLISH';
            return (
              <g key={i}>
                <rect
                  x={x1}
                  y={Math.min(yTop, yBot)}
                  width={Math.max(12, x2 - x1)}
                  height={Math.max(8, Math.abs(yBot - yTop))}
                  fill={isBull ? '#10b981' : '#ef4444'}
                  fillOpacity="0.13"
                  stroke={isBull ? '#10b981' : '#ef4444'}
                  strokeOpacity="0.45"
                  strokeWidth="1"
                />
                <text
                  x={x1 + 4}
                  y={Math.min(yTop, yBot) + 11}
                  fill={isBull ? '#34d399' : '#f87171'}
                  fontSize="9"
                  fontWeight="600"
                  fontFamily="ui-monospace, monospace"
                >
                  {ob.label}
                </text>
              </g>
            );
          })}

        {/* SMC Fair Value Gaps (FVG) */}
        {overlays.fvg &&
          fvgs.map((gap, i) => {
            const x1 = xScale(gap.startIdx);
            const x2 = xScale(gap.endIdx);
            const yTop = yScale(gap.top);
            const yBot = yScale(gap.bottom);
            const isBull = gap.type === 'BULLISH';
            return (
              <g key={i}>
                <rect
                  x={x1}
                  y={Math.min(yTop, yBot)}
                  width={Math.max(10, x2 - x1)}
                  height={Math.max(6, Math.abs(yBot - yTop))}
                  fill={isBull ? '#06b6d4' : '#f59e0b'}
                  fillOpacity="0.12"
                  stroke={isBull ? '#06b6d4' : '#f59e0b'}
                  strokeDasharray="3 2"
                  strokeOpacity="0.6"
                />
                <text
                  x={x1 + 4}
                  y={Math.min(yTop, yBot) + 10}
                  fill={isBull ? '#22d3ee' : '#fbbf24'}
                  fontSize="8.5"
                  fontFamily="ui-monospace, monospace"
                >
                  {gap.label}
                </text>
              </g>
            );
          })}

        {/* Bollinger Bands */}
        {overlays.bb && (
          <g>
            <path d={makeLinePath(bb.map((b) => b.upper))} fill="none" stroke="#38bdf8" strokeOpacity="0.35" strokeWidth="1" />
            <path d={makeLinePath(bb.map((b) => b.lower))} fill="none" stroke="#38bdf8" strokeOpacity="0.35" strokeWidth="1" />
            <path d={makeLinePath(bb.map((b) => b.mid))} fill="none" stroke="#38bdf8" strokeOpacity="0.25" strokeDasharray="3 3" strokeWidth="1" />
          </g>
        )}

        {/* EMAs */}
        {overlays.ema && (
          <g>
            <path d={makeLinePath(ema20)} fill="none" stroke="#06b6d4" strokeWidth="1.4" />
            <path d={makeLinePath(ema50)} fill="none" stroke="#f59e0b" strokeWidth="1.3" />
            <path d={makeLinePath(ema100)} fill="none" stroke="#a855f7" strokeWidth="1.2" strokeOpacity="0.8" />
            <path d={makeLinePath(ema200)} fill="none" stroke="#cbd5e1" strokeWidth="1.2" strokeDasharray="4 2" strokeOpacity="0.7" />
          </g>
        )}

        {/* Candles */}
        {candles.map((c, i) => {
          const x = xScale(i);
          const isBull = c.close >= c.open;
          const color = isBull ? '#10b981' : '#ef4444';
          const bodyTop = yScale(Math.max(c.open, c.close));
          const bodyBot = yScale(Math.min(c.open, c.close));
          const bodyH = Math.max(1.5, bodyBot - bodyTop);
          return (
            <g key={i}>
              <line x1={x} y1={yScale(c.high)} x2={x} y2={yScale(c.low)} stroke={color} strokeWidth="1.1" />
              <rect
                x={x - candleW / 2}
                y={bodyTop}
                width={candleW}
                height={bodyH}
                fill={color}
                rx="0.6"
              />
            </g>
          );
        })}

        {/* BOS / CHoCH / Liquidity Sweep Markers */}
        {overlays.smcMarkers &&
          markers.map((m, i) => {
            const c = candles[m.idx];
            if (!c) return null;
            const x = xScale(m.idx);
            const y = m.position === 'above' ? yScale(c.high) - 12 : yScale(c.low) + 18;
            return (
              <g key={i}>
                <rect x={x - 24} y={y - 9} width="48" height="13" rx="3" fill="#0f172a" stroke={m.color} strokeWidth="0.9" />
                <text
                  x={x}
                  y={y + 0.5}
                  textAnchor="middle"
                  fill={m.color}
                  fontSize="8"
                  fontWeight="700"
                  fontFamily="ui-monospace, monospace"
                >
                  {m.label}
                </text>
              </g>
            );
          })}

        {/* Active AI Signal Entry / SL / TP Lines */}
        {overlays.signalLines && signal && (
          <g>
            {[
              { label: 'ENTRY', price: signal.entryPrice, color: '#eab308' },
              { label: 'SL', price: signal.sl, color: '#ef4444' },
              { label: 'TP1', price: signal.tp1, color: '#10b981' },
              { label: 'TP2', price: signal.tp2, color: '#10b981' },
              { label: 'TP3', price: signal.tp3, color: '#059669' },
            ].map((item, idx) => {
              const y = yScale(item.price);
              if (y < pad.top || y > mainHeight - pad.bottom) return null;
              return (
                <g key={idx}>
                  <line
                    x1={pad.left}
                    y1={y}
                    x2={width - pad.right}
                    y2={y}
                    stroke={item.color}
                    strokeWidth="1.2"
                    strokeDasharray="5 3"
                  />
                  <rect x={width - pad.right} y={y - 8} width="68" height="16" rx="2" fill={item.color} />
                  <text
                    x={width - pad.right + 34}
                    y={y + 3}
                    textAnchor="middle"
                    fill="#090d16"
                    fontSize="8.5"
                    fontWeight="700"
                    fontFamily="ui-monospace, monospace"
                  >
                    {item.label} {item.price.toFixed(1)}
                  </text>
                </g>
              );
            })}
          </g>
        )}

        {/* X-Axis Timestamps */}
        {candles
          .filter((_, i) => i % Math.ceil(candles.length / 8) === 0 || i === candles.length - 1)
          .map((c) => (
            <text
              key={c.idx}
              x={xScale(c.idx)}
              y={mainHeight - 8}
              textAnchor="middle"
              fill="#64748b"
              fontSize="9.5"
              fontFamily="ui-monospace, monospace"
            >
              {formatChartTime(c.time, timeframe)}
            </text>
          ))}

        {/* Interactive Crosshair */}
        {hoverIdx !== null && (
          <g>
            <line
              x1={xScale(hoverIdx)}
              y1={pad.top}
              x2={xScale(hoverIdx)}
              y2={mainHeight - pad.bottom}
              stroke="#64748b"
              strokeDasharray="3 3"
              strokeWidth="1"
            />
            <circle cx={xScale(hoverIdx)} cy={yScale(hoveredCandle.close)} r="3.5" fill="#eab308" stroke="#090d16" strokeWidth="1.5" />
          </g>
        )}
      </svg>

      {/* Sub-Pane Oscillator (RSI / MACD / ATR) */}
      {subPane !== 'NONE' && (
        <div className="border-t border-[#1f2937] bg-[#080c14]">
          <div className="flex items-center justify-between px-3 py-1 text-[10px] font-mono text-slate-400">
            <span>
              {subPane === 'RSI' && `RSI (14): ${rsi[rsi.length - 1]}`}
              {subPane === 'MACD' && `MACD (12, 26, 9): ${macd.macdLine[macd.macdLine.length - 1]} | Sig: ${macd.signalLine[macd.signalLine.length - 1]}`}
              {subPane === 'ATR' && `ATR (14) Volatility: $${atr[atr.length - 1]}`}
            </span>
            <span className="text-slate-500">Oscillator Sub-Pane</span>
          </div>
          <svg viewBox={`0 0 ${width} ${subHeight}`} className="w-full h-auto block">
            {subPane === 'RSI' && (
              <>
                <line x1={pad.left} y1={18 + (70 / 100) * 74} x2={width - pad.right} y2={18 + (70 / 100) * 74} stroke="#1f2937" strokeDasharray="3 3" />
                <line x1={pad.left} y1={18 + (30 / 100) * 74} x2={width - pad.right} y2={18 + (30 / 100) * 74} stroke="#1f2937" strokeDasharray="3 3" />
                <path
                  d={rsi.map((v, i) => `${i === 0 ? 'M' : 'L'} ${xScale(i)} ${18 + ((100 - v) / 100) * 74}`).join(' ')}
                  fill="none"
                  stroke="#a855f7"
                  strokeWidth="1.5"
                />
                <text x={width - pad.right + 6} y={24} fill="#64748b" fontSize="9" fontFamily="monospace">70</text>
                <text x={width - pad.right + 6} y={90} fill="#64748b" fontSize="9" fontFamily="monospace">30</text>
              </>
            )}
            {subPane === 'MACD' && (() => {
              const maxAbs = Math.max(0.5, ...macd.histogram.map(Math.abs), ...macd.macdLine.map(Math.abs));
              const midY = subHeight / 2;
              const yM = (v) => midY - (v / maxAbs) * (subHeight * 0.38);
              return (
                <>
                  <line x1={pad.left} y1={midY} x2={width - pad.right} y2={midY} stroke="#334155" strokeWidth="1" />
                  {macd.histogram.map((h, i) => (
                    <rect
                      key={i}
                      x={xScale(i) - 2}
                      y={h >= 0 ? yM(h) : midY}
                      width="4"
                      height={Math.max(1, Math.abs(yM(h) - midY))}
                      fill={h >= 0 ? '#10b981' : '#ef4444'}
                      fillOpacity="0.65"
                    />
                  ))}
                  <path d={macd.macdLine.map((v, i) => `${i === 0 ? 'M' : 'L'} ${xScale(i)} ${yM(v)}`).join(' ')} fill="none" stroke="#06b6d4" strokeWidth="1.2" />
                  <path d={macd.signalLine.map((v, i) => `${i === 0 ? 'M' : 'L'} ${xScale(i)} ${yM(v)}`).join(' ')} fill="none" stroke="#f59e0b" strokeWidth="1.2" />
                </>
              );
            })()}
            {subPane === 'ATR' && (() => {
              const minA = Math.min(...atr);
              const maxA = Math.max(...atr) || 1;
              const yA = (v) => 14 + ((maxA - v) / Math.max(0.1, maxA - minA)) * (subHeight - 28);
              return (
                <>
                  <path d={atr.map((v, i) => `${i === 0 ? 'M' : 'L'} ${xScale(i)} ${yA(v)}`).join(' ')} fill="none" stroke="#eab308" strokeWidth="1.5" />
                  <text x={width - pad.right + 6} y={24} fill="#eab308" fontSize="9" fontFamily="monospace">${maxA.toFixed(1)}</text>
                  <text x={width - pad.right + 6} y={92} fill="#64748b" fontSize="9" fontFamily="monospace">${minA.toFixed(1)}</text>
                </>
              );
            })()}
          </svg>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// MAIN APPLICATION COMPONENT
// ============================================================================

export default function App() {
  // Navigation State
  const [activeTab, setActiveTab] = useState('dashboard');

  // Live Simulated XAUUSD Market State
  const [spotPrice, setSpotPrice] = useState(INITIAL_BASE_PRICE);
  const [prevPrice, setPrevPrice] = useState(INITIAL_BASE_PRICE);
  const [spread, setSpread] = useState(0.25);
  const [change24h, setChange24h] = useState(14.80);
  const [clock, setClock] = useState(new Date());

  // Chart & AI Analysis State
  const [timeframe, setTimeframe] = useState('M15');
  const [seedOffset, setSeedOffset] = useState(0);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [signalOverride, setSignalOverride] = useState(null);
  const [subPane, setSubPane] = useState('RSI');
  const [overlays, setOverlays] = useState({
    ema: true,
    bb: false,
    sr: true,
    fib: false,
    ob: true,
    fvg: true,
    smcMarkers: true,
    signalLines: true,
  });

  // Economic Calendar Filters
  const [impactFilter, setImpactFilter] = useState('ALL');
  const [currencyFilter, setCurrencyFilter] = useState('ALL');

  // Signal History Filters
  const [historySearch, setHistorySearch] = useState('');
  const [historyFilter, setHistoryFilter] = useState('ALL');

  // Alerts & Settings State
  const [alertRules, setAlertRules] = useState({
    newBuy: true,
    newSell: true,
    shiftWait: true,
    tpSlHit: true,
    targetPrice: true,
    volatilitySpike: true,
  });
  const [telegramToken, setTelegramToken] = useState('');
  const [telegramChatId, setTelegramChatId] = useState('');
  const [dataSource, setDataSource] = useState('DEMO');

  // Toast Notifications
  const [toasts, setToasts] = useState([]);

  const addToast = useCallback((title, message, type = 'info') => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev.slice(-3), { id, title, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  // Simulated Real-Time Micro-Ticks every 1.5s
  useEffect(() => {
    const tickInterval = setInterval(() => {
      setSpotPrice((prev) => {
        setPrevPrice(prev);
        const delta = (Math.random() - 0.495) * 0.65;
        const next = Number(Math.max(2750, Math.min(2950, prev + delta)).toFixed(2));
        setChange24h((c) => Number((c + delta).toFixed(2)));
        return next;
      });
      setSpread(Number((0.22 + Math.random() * 0.08).toFixed(2)));
      setClock(new Date());
    }, 1500);
    return () => clearInterval(tickInterval);
  }, []);

  // Generate OHLC + Technical Indicators + AI Signal
  const chartData = useMemo(
    () => generateOHLCSeries(timeframe, spotPrice, seedOffset),
    [timeframe, Math.round(spotPrice * 2), seedOffset]
  );

  const aiSignal = useMemo(
    () => generateAISignal(chartData, timeframe, signalOverride),
    [chartData, timeframe, signalOverride]
  );

  const handleReAnalyze = () => {
    setIsAnalyzing(true);
    setTimeout(() => {
      setSeedOffset((s) => s + 1);
      const nextModes = [null, 'BUY', 'SELL', 'WAIT'];
      const picked = nextModes[Math.floor(Math.random() * nextModes.length)];
      setSignalOverride(picked);
      setIsAnalyzing(false);
      addToast(
        'AI Re-Analysis Complete',
        `Updated confluence scan on ${timeframe}. Signal state refreshed.`,
        'success'
      );
    }, 900);
  };

  const toggleOverlay = (key) => {
    setOverlays((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleBrowserNotificationTest = () => {
    try {
      if (typeof Notification !== 'undefined') {
        if (Notification.permission === 'granted') {
          new Notification('AURUM AI // XAUUSD Signal', {
            body: `${aiSignal.direction} XAUUSD @ $${spotPrice.toFixed(2)} (${aiSignal.confidence}% confidence)`,
          });
          addToast('Browser Notification Sent', 'Delivered via Web Notification API.', 'success');
        } else if (Notification.permission !== 'denied') {
          Notification.requestPermission().then((perm) => {
            if (perm === 'granted') {
              new Notification('AURUM AI Connected', { body: 'Live XAUUSD signal alerts enabled.' });
              addToast('Notifications Enabled', 'Browser notifications granted.', 'success');
            } else {
              addToast('Fallback Alert Active', 'Browser permission declined — using in-app toasts.', 'warning');
            }
          });
        } else {
          addToast('Fallback Alert Active', 'Browser notifications blocked — using in-app toasts.', 'warning');
        }
      } else {
        addToast('Fallback Alert Active', 'Web Notification API unavailable — using in-app toasts.', 'info');
      }
    } catch {
      addToast('Fallback Alert Active', 'Simulated notification triggered in-app.', 'info');
    }
  };

  const handleTelegramTest = () => {
    if (!telegramToken || !telegramChatId) {
      addToast('Missing Credentials', 'Enter both Bot Token and Chat ID to test Telegram webhook.', 'warning');
      return;
    }
    addToast('Telegram Test Queued', `Simulated payload sent to Chat ID ${telegramChatId}.`, 'success');
  };

  const bidPrice = (spotPrice - spread / 2).toFixed(2);
  const askPrice = (spotPrice + spread / 2).toFixed(2);
  const changePct = ((change24h / INITIAL_BASE_PRICE) * 100).toFixed(2);
  const isUpTick = spotPrice >= prevPrice;

  const sgtTime = clock.toLocaleTimeString('en-SG', { timeZone: 'Asia/Singapore', hour12: false });
  const utcTime = clock.toISOString().slice(11, 19);

  const signalStyles = {
    BUY: {
      bg: 'bg-emerald-500/10 border-emerald-500/40',
      badge: 'bg-emerald-500 text-slate-950',
      text: 'text-emerald-400',
      bar: 'bg-emerald-500',
      icon: TrendingUp,
    },
    SELL: {
      bg: 'bg-red-500/10 border-red-500/40',
      badge: 'bg-red-500 text-white',
      text: 'text-red-400',
      bar: 'bg-red-500',
      icon: TrendingDown,
    },
    WAIT: {
      bg: 'bg-amber-500/10 border-amber-500/40',
      badge: 'bg-amber-500 text-slate-950',
      text: 'text-amber-400',
      bar: 'bg-amber-500',
      icon: Minus,
    },
  }[aiSignal.direction];

  const SignalIcon = signalStyles.icon;

  // Filtered Calendar & History
  const filteredEvents = ECONOMIC_EVENTS.filter((ev) => {
    if (impactFilter !== 'ALL' && ev.impact !== impactFilter) return false;
    if (currencyFilter !== 'ALL' && ev.currency !== currencyFilter) return false;
    return true;
  });

  const filteredHistory = SIGNAL_HISTORY.filter((row) => {
    if (historyFilter !== 'ALL' && row.outcome !== historyFilter) return false;
    if (historySearch && !`${row.id} ${row.dir} ${row.tf} ${row.outcome}`.toLowerCase().includes(historySearch.toLowerCase())) {
      return false;
    }
    return true;
  });

  return (
    <div className="min-h-screen bg-[#0b0f19] text-slate-100 font-sans selection:bg-amber-500/30 selection:text-amber-200">
      {/* ====================================================================
          TOP HEADER BAR & LIVE TICKER STRIP
      ==================================================================== */}
      <header className="sticky top-0 z-40 bg-[#0b0f19]/95 backdrop-blur-md border-b border-[#1f2937]">
        <div className="max-w-[1600px] mx-auto px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
          {/* Logo */}
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-amber-400 to-yellow-600 flex items-center justify-center shadow-lg shadow-amber-500/15">
              <Zap className="w-5 h-5 text-slate-950 fill-slate-950" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-sm sm:text-base font-bold tracking-tight text-white">
                  AURUM AI <span className="text-amber-400 font-mono text-xs">// XAUUSD</span>
                </h1>
                <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  LDN / NY OVERLAP
                </span>
              </div>
              <p className="text-[10px] font-mono text-amber-400/90 tracking-wide">
                SIMULATED FEED / DEMO MODE — Connect API for Live Data
              </p>
            </div>
          </div>

          {/* Live Ticker Strip */}
          <div className="flex flex-wrap items-center gap-4 bg-[#111827] border border-[#1f2937] rounded-lg px-3.5 py-1.5 font-mono">
            <div>
              <div className="text-[9px] text-slate-400 uppercase tracking-wider">XAUUSD Spot</div>
              <div className={`text-lg font-bold leading-tight transition-colors ${isUpTick ? 'text-emerald-400' : 'text-red-400'}`}>
                ${spotPrice.toFixed(2)}
              </div>
            </div>
            <div className="h-7 w-px bg-[#1f2937]" />
            <div className="text-xs">
              <div className="text-[9px] text-slate-400 uppercase">Bid / Ask</div>
              <div>
                <span className="text-slate-200">{bidPrice}</span>
                <span className="text-slate-500 mx-1">/</span>
                <span className="text-slate-200">{askPrice}</span>
              </div>
            </div>
            <div className="text-xs">
              <div className="text-[9px] text-slate-400 uppercase">Spread</div>
              <div className="text-cyan-400">{spread.toFixed(2)}</div>
            </div>
            <div className="text-xs hidden sm:block">
              <div className="text-[9px] text-slate-400 uppercase">24h Chg</div>
              <div className={change24h >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                {change24h >= 0 ? '+' : ''}${change24h.toFixed(2)} ({changePct}%)
              </div>
            </div>
            <div className="hidden lg:block h-7 w-px bg-[#1f2937]" />
            <div className="hidden lg:block text-[10px] text-slate-400 leading-tight">
              <div>UTC: <span className="text-slate-200">{utcTime}</span></div>
              <div>SGT: <span className="text-slate-200">{sgtTime}</span></div>
            </div>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="max-w-[1600px] mx-auto px-4 border-t border-[#1f2937]/70 flex items-center gap-1 overflow-x-auto">
          {[
            { id: 'dashboard', label: 'Dashboard', icon: BarChart2 },
            { id: 'smc', label: 'SMC & Multi-Timeframe', icon: Layers },
            { id: 'calendar', label: 'Economic Calendar', icon: Calendar },
            { id: 'history', label: 'Signal History & Performance', icon: History },
            { id: 'settings', label: 'Alerts & Settings', icon: Settings },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-2 px-3.5 py-2.5 text-xs font-medium whitespace-nowrap border-b-2 transition-colors ${
                  active
                    ? 'border-amber-400 text-amber-400 bg-amber-500/5'
                    : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-800/40'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </header>

      {/* ====================================================================
          MAIN CONTENT CONTAINER
      ==================================================================== */}
      <main className="max-w-[1600px] mx-auto p-4 space-y-4">
        {/* VIEW 1: MAIN TRADING DASHBOARD */}
        {activeTab === 'dashboard' && (
          <>
            {/* Top AI Signal Hero Banner */}
            <section className={`rounded-xl border p-4 ${signalStyles.bg} transition-all`}>
              <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
                {/* Left: Badge + Direction + Rationale */}
                <div className="flex items-start gap-4 flex-1">
                  <div className={`px-4 py-3 rounded-lg font-mono font-black text-xl flex items-center gap-2 shadow-lg shrink-0 ${signalStyles.badge}`}>
                    <SignalIcon className="w-6 h-6" />
                    {aiSignal.direction}
                  </div>
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                      <span className="text-white font-semibold">XAUUSD · {aiSignal.timeframe}</span>
                      <span className="text-slate-500">•</span>
                      <span className="text-slate-300">R:R <strong className="text-amber-400">{aiSignal.rr}</strong></span>
                      <span className="text-slate-500">•</span>
                      <span className="text-slate-400">Expires: {aiSignal.expiry}</span>
                      <span className="text-slate-500">•</span>
                      <span className="text-slate-400">Gen: {aiSignal.generatedAt.toLocaleTimeString('en-US', { hour12: false })}</span>
                    </div>
                    <p className="text-xs sm:text-sm text-slate-200 leading-relaxed max-w-3xl">
                      {aiSignal.rationale}
                    </p>
                    <p className="text-[11px] font-mono text-slate-400">
                      <span className="text-amber-400">Invalidation:</span> {aiSignal.invalidation}
                    </p>
                  </div>
                </div>

                {/* Right: Entry/SL/TP Grid + Confidence + Re-Analyze */}
                <div className="flex flex-wrap items-center gap-3">
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 font-mono text-xs bg-[#0b0f19]/80 border border-[#1f2937] rounded-lg p-2.5">
                    <div>
                      <div className="text-[9px] text-slate-400">ENTRY ZONE</div>
                      <div className="text-amber-400 font-semibold whitespace-nowrap">{aiSignal.entryZone}</div>
                    </div>
                    <div>
                      <div className="text-[9px] text-slate-400">STOP LOSS</div>
                      <div className="text-red-400 font-semibold">${aiSignal.sl.toFixed(2)}</div>
                    </div>
                    <div>
                      <div className="text-[9px] text-slate-400">TP 1</div>
                      <div className="text-emerald-400 font-semibold">${aiSignal.tp1.toFixed(2)}</div>
                    </div>
                    <div>
                      <div className="text-[9px] text-slate-400">TP 2</div>
                      <div className="text-emerald-400 font-semibold">${aiSignal.tp2.toFixed(2)}</div>
                    </div>
                    <div>
                      <div className="text-[9px] text-slate-400">TP 3</div>
                      <div className="text-emerald-300 font-semibold">${aiSignal.tp3.toFixed(2)}</div>
                    </div>
                  </div>

                  {/* Confidence Meter */}
                  <div className="bg-[#0b0f19]/80 border border-[#1f2937] rounded-lg p-2.5 min-w-[170px]">
                    <div className="flex items-center justify-between text-[10px] font-mono mb-1">
                      <span className="text-slate-400">CONFIDENCE</span>
                      <span className={`font-bold ${signalStyles.text}`}>{aiSignal.confidence}%</span>
                    </div>
                    <div className="h-2 bg-slate-800 rounded-full overflow-hidden mb-1">
                      <div className={`h-full transition-all duration-500 ${signalStyles.bar}`} style={{ width: `${aiSignal.confidence}%` }} />
                    </div>
                    <div className="text-[9px] text-slate-500 leading-tight">
                      Calibrated vs. historical backtest — not guaranteed.
                    </div>
                  </div>

                  {/* Re-Analyze Button */}
                  <button
                    onClick={handleReAnalyze}
                    disabled={isAnalyzing}
                    className="flex items-center gap-2 px-4 py-3 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-slate-950 font-semibold text-xs transition-colors shadow-lg shadow-amber-500/10"
                  >
                    <RefreshCw className={`w-4 h-4 ${isAnalyzing ? 'animate-spin' : ''}`} />
                    {isAnalyzing ? 'Scanning...' : 'Run AI Re-Analysis'}
                  </button>
                </div>
              </div>
            </section>

            {/* Main Grid: Chart + Right Confluence Panel */}
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
              {/* Interactive Candlestick Chart Panel */}
              <div className="xl:col-span-8 bg-[#111827] border border-[#1f2937] rounded-xl overflow-hidden flex flex-col">
                {/* Chart Toolbar */}
                <div className="px-3 py-2 border-b border-[#1f2937] flex flex-wrap items-center justify-between gap-2 bg-[#0f1623]">
                  {/* Timeframe Buttons */}
                  <div className="flex items-center gap-1 flex-wrap">
                    {TIMEFRAMES.map((tf) => (
                      <button
                        key={tf}
                        onClick={() => setTimeframe(tf)}
                        className={`px-2 py-1 rounded text-[11px] font-mono font-semibold transition-colors ${
                          timeframe === tf
                            ? 'bg-amber-500 text-slate-950'
                            : 'text-slate-400 hover:text-white hover:bg-slate-800'
                        }`}
                      >
                        {tf}
                      </button>
                    ))}
                  </div>

                  {/* Overlay Toggles */}
                  <div className="flex items-center gap-1 flex-wrap text-[10px] font-mono">
                    {[
                      { key: 'ema', label: 'EMA' },
                      { key: 'bb', label: 'BB' },
                      { key: 'sr', label: 'S/R' },
                      { key: 'fib', label: 'Fib' },
                      { key: 'ob', label: 'OB' },
                      { key: 'fvg', label: 'FVG' },
                      { key: 'smcMarkers', label: 'BOS/CHoCH' },
                      { key: 'signalLines', label: 'Signal' },
                    ].map((item) => (
                      <button
                        key={item.key}
                        onClick={() => toggleOverlay(item.key)}
                        className={`px-2 py-1 rounded border transition-colors ${
                          overlays[item.key]
                            ? 'bg-cyan-500/15 border-cyan-500/50 text-cyan-300'
                            : 'bg-slate-900 border-[#1f2937] text-slate-500 hover:text-slate-300'
                        }`}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Candlestick Chart */}
                <CandlestickChart
                  data={chartData}
                  signal={aiSignal}
                  timeframe={timeframe}
                  overlays={overlays}
                  subPane={subPane}
                />

                {/* Sub-Pane Selector Footer */}
                <div className="px-3 py-2 border-t border-[#1f2937] bg-[#0f1623] flex items-center justify-between text-[11px] font-mono">
                  <div className="flex items-center gap-1.5">
                    <span className="text-slate-400">Sub-Pane:</span>
                    {['RSI', 'MACD', 'ATR', 'NONE'].map((p) => (
                      <button
                        key={p}
                        onClick={() => setSubPane(p)}
                        className={`px-2 py-0.5 rounded transition-colors ${
                          subPane === p ? 'bg-slate-700 text-amber-400' : 'text-slate-500 hover:text-slate-200'
                        }`}
                      >
                        {p}
                      </button>
                    ))}
                  </div>
                  <span className="text-slate-500 hidden sm:inline">Hover chart for crosshair OHLCV inspection</span>
                </div>
              </div>

              {/* Right Panel: Confluence & AI Prediction */}
              <div className="xl:col-span-4 space-y-4">
                {/* Multi-Factor Confluence Scorecard */}
                <div className="bg-[#111827] border border-[#1f2937] rounded-xl p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-xs font-bold uppercase tracking-wider text-slate-200 flex items-center gap-2">
                      <Cpu className="w-4 h-4 text-cyan-400" />
                      Multi-Factor Confluence
                    </h2>
                    <span className="text-[10px] font-mono text-slate-400">12 Indicators</span>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 font-mono">
                    <div className="bg-[#0b0f19] border border-[#1f2937] rounded-lg p-2.5">
                      <div className="text-[10px] text-slate-400">Trend Strength</div>
                      <div className="text-sm font-bold text-emerald-400 mt-0.5">{aiSignal.metrics.trendStrength}/100</div>
                      <div className="text-[10px] text-slate-500">{aiSignal.metrics.emaTrend}</div>
                    </div>
                    <div className="bg-[#0b0f19] border border-[#1f2937] rounded-lg p-2.5">
                      <div className="text-[10px] text-slate-400">Volatility (ATR 14)</div>
                      <div className="text-sm font-bold text-amber-400 mt-0.5">${aiSignal.metrics.atr.toFixed(2)}</div>
                      <div className="text-[10px] text-slate-500">Moderate-High</div>
                    </div>
                    <div className="bg-[#0b0f19] border border-[#1f2937] rounded-lg p-2.5">
                      <div className="text-[10px] text-slate-400">RSI (14)</div>
                      <div className="text-sm font-bold text-purple-400 mt-0.5">{aiSignal.metrics.rsi}</div>
                      <div className="text-[10px] text-slate-500">
                        {aiSignal.metrics.rsi > 70 ? 'Overbought' : aiSignal.metrics.rsi < 30 ? 'Oversold' : 'Neutral-Bullish'}
                      </div>
                    </div>
                    <div className="bg-[#0b0f19] border border-[#1f2937] rounded-lg p-2.5">
                      <div className="text-[10px] text-slate-400">MACD Histogram</div>
                      <div className={`text-sm font-bold mt-0.5 ${aiSignal.metrics.macdHist >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                        {aiSignal.metrics.macdHist >= 0 ? '+' : ''}{aiSignal.metrics.macdHist}
                      </div>
                      <div className="text-[10px] text-slate-500">Momentum Shift</div>
                    </div>
                  </div>

                  {/* Key S&R Table */}
                  <div className="pt-1">
                    <div className="text-[10px] font-mono text-slate-400 uppercase mb-2">Key Support & Resistance Levels</div>
                    <div className="space-y-1.5 font-mono text-xs">
                      {chartData.srLevels.map((lv) => (
                        <div key={lv.type} className="flex items-center justify-between px-2.5 py-1.5 rounded bg-[#0b0f19] border border-[#1f2937]">
                          <span className={lv.type.startsWith('R') ? 'text-red-400 font-bold' : 'text-emerald-400 font-bold'}>{lv.type}</span>
                          <span className="text-slate-400 text-[11px]">{lv.label}</span>
                          <span className="text-slate-100 font-semibold">${lv.price.toFixed(2)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* AI Market Prediction Module */}
                <div className="bg-[#111827] border border-[#1f2937] rounded-xl p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-xs font-bold uppercase tracking-wider text-slate-200 flex items-center gap-2">
                      <Target className="w-4 h-4 text-amber-400" />
                      AI Scenario Projection
                    </h2>
                    <span className="text-[10px] font-mono text-amber-400/90">Probabilistic</span>
                  </div>

                  <div className="space-y-2 text-xs">
                    {[
                      { label: 'Bullish Continuation', prob: 54, target: `$${(spotPrice + 18.4).toFixed(2)}`, color: 'bg-emerald-500' },
                      { label: 'Sideways Consolidation', prob: 28, target: `$${(spotPrice - 5).toFixed(0)} – $${(spotPrice + 6).toFixed(0)}`, color: 'bg-amber-500' },
                      { label: 'Bearish Reversal', prob: 18, target: `$${(spotPrice - 16.2).toFixed(2)}`, color: 'bg-red-500' },
                    ].map((s) => (
                      <div key={s.label} className="space-y-1">
                        <div className="flex justify-between font-mono text-[11px]">
                          <span className="text-slate-300">{s.label}</span>
                          <span className="text-slate-100 font-semibold">{s.prob}% → {s.target}</span>
                        </div>
                        <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden">
                          <div className={`h-full ${s.color}`} style={{ width: `${s.prob}%` }} />
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="flex items-start gap-2 p-2.5 rounded-lg bg-amber-500/5 border border-amber-500/20 text-[11px] text-slate-400">
                    <Info className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                    <span>AI models evaluate statistical momentum and structure; markets cannot be predicted with certainty.</span>
                  </div>
                </div>
              </div>
            </div>
          </>
        )}

        {/* VIEW 2: SMC & MULTI-TIMEFRAME ANALYSIS */}
        {activeTab === 'smc' && (
          <div className="space-y-4">
            <div className="bg-[#111827] border border-[#1f2937] rounded-xl p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <div>
                  <h2 className="text-base font-bold text-white flex items-center gap-2">
                    <Layers className="w-5 h-5 text-cyan-400" />
                    Multi-Timeframe (MTF) Alignment Matrix
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    The AI prioritizes execution signals aligned with H4/H1 higher-timeframe institutional bias.
                  </p>
                </div>
                <span className="px-3 py-1 rounded-full text-xs font-mono bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">
                  HTF Bias: BULLISH (89% Alignment)
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse font-mono text-xs">
                  <thead>
                    <tr className="border-b border-[#1f2937] text-slate-400 text-[10px] uppercase">
                      <th className="py-2.5 px-3">Timeframe</th>
                      <th className="py-2.5 px-3">Role</th>
                      <th className="py-2.5 px-3">Trend</th>
                      <th className="py-2.5 px-3">RSI (14)</th>
                      <th className="py-2.5 px-3">MACD</th>
                      <th className="py-2.5 px-3">Structure</th>
                      <th className="py-2.5 px-3">Score</th>
                      <th className="py-2.5 px-3">AI Context</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1f2937]/60">
                    {MTF_MATRIX.map((row) => (
                      <tr key={row.tf} className="hover:bg-slate-800/30 transition-colors">
                        <td className="py-3 px-3 font-bold text-amber-400">{row.tf}</td>
                        <td className="py-3 px-3 text-slate-300 font-sans">{row.role}</td>
                        <td className="py-3 px-3">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                              row.trend === 'BULLISH'
                                ? 'bg-emerald-500/15 text-emerald-400'
                                : row.trend === 'BEARISH'
                                ? 'bg-red-500/15 text-red-400'
                                : 'bg-amber-500/15 text-amber-400'
                            }`}
                          >
                            {row.trend}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-slate-200">{row.rsi}</td>
                        <td className={`py-3 px-3 ${row.macd.startsWith('+') ? 'text-emerald-400' : 'text-red-400'}`}>{row.macd}</td>
                        <td className="py-3 px-3 text-cyan-400">{row.structure}</td>
                        <td className="py-3 px-3 font-bold text-white">{row.alignment}%</td>
                        <td className="py-3 px-3 text-slate-400 font-sans text-xs">{row.bias}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* SMC Concept Breakdown Cards */}
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
              {[
                {
                  title: 'Active Order Blocks',
                  status: '2 Zones Tracked',
                  color: 'text-emerald-400',
                  border: 'border-emerald-500/30',
                  items: [
                    'Bullish OB: $2,836.20 – $2,840.80 (Mitigated)',
                    'Bearish OB: $2,854.10 – $2,859.40 (Unmitigated)',
                  ],
                },
                {
                  title: 'Fair Value Gaps (FVG)',
                  status: 'Unfilled Imbalance',
                  color: 'text-cyan-400',
                  border: 'border-cyan-500/30',
                  items: [
                    'M15 Bullish FVG: $2,838.50 – $2,841.20',
                    'H1 Bearish FVG: $2,851.00 – $2,853.60',
                  ],
                },
                {
                  title: 'Liquidity Sweeps',
                  status: 'Recent SSL Sweep',
                  color: 'text-amber-400',
                  border: 'border-amber-500/30',
                  items: [
                    'Sell-Side Liquidity swept below $2,835.10',
                    'Buy-Side Liquidity target resting at $2,856.00',
                  ],
                },
                {
                  title: 'Breakout & Retest',
                  status: 'Confirmed on M15',
                  color: 'text-purple-400',
                  border: 'border-purple-500/30',
                  items: [
                    'Clean BOS above $2,841.50 swing high',
                    'Holding above equilibrium (50% Fib)',
                  ],
                },
              ].map((card) => (
                <div key={card.title} className={`bg-[#111827] border ${card.border} rounded-xl p-4 space-y-2.5`}>
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-white">{card.title}</h3>
                  </div>
                  <div className={`text-xs font-mono font-semibold ${card.color}`}>{card.status}</div>
                  <ul className="space-y-1.5 text-xs text-slate-300 font-mono">
                    {card.items.map((it) => (
                      <li key={it} className="flex items-start gap-2">
                        <ChevronRight className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" />
                        <span>{it}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* VIEW 3: ECONOMIC NEWS MONITORING */}
        {activeTab === 'calendar' && (
          <div className="space-y-4">
            {/* High-Impact Volatility Warning Banner */}
            <div className="rounded-xl bg-red-500/10 border border-red-500/40 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <AlertTriangle className="w-6 h-6 text-red-400 shrink-0 mt-0.5" />
                <div>
                  <h2 className="text-sm font-bold text-red-300">
                    HIGH-IMPACT NEWS WARNING: US Core CPI (MoM & YoY)
                  </h2>
                  <p className="text-xs text-slate-300 mt-0.5">
                    Approaching high-volatility event. AI engine automatically reduces signal confidence or shifts to WAIT ±15 mins around release.
                  </p>
                </div>
              </div>
              <div className="bg-[#0b0f19] border border-red-500/40 rounded-lg px-4 py-2 font-mono text-center shrink-0">
                <div className="text-[9px] text-slate-400">COUNTDOWN</div>
                <div className="text-lg font-bold text-red-400">00:04:12</div>
              </div>
            </div>

            {/* Filters & Calendar Table */}
            <div className="bg-[#111827] border border-[#1f2937] rounded-xl p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-amber-400" />
                  XAUUSD Macro & Economic Calendar
                </h3>
                <div className="flex items-center gap-2 font-mono text-xs">
                  <select
                    value={impactFilter}
                    onChange={(e) => setImpactFilter(e.target.value)}
                    className="bg-[#0b0f19] border border-[#1f2937] rounded-lg px-2.5 py-1.5 text-slate-200 focus:outline-none focus:border-amber-400"
                  >
                    <option value="ALL">All Impacts</option>
                    <option value="HIGH">High Impact</option>
                    <option value="MEDIUM">Medium Impact</option>
                    <option value="LOW">Low Impact</option>
                  </select>
                  <select
                    value={currencyFilter}
                    onChange={(e) => setCurrencyFilter(e.target.value)}
                    className="bg-[#0b0f19] border border-[#1f2937] rounded-lg px-2.5 py-1.5 text-slate-200 focus:outline-none focus:border-amber-400"
                  >
                    <option value="ALL">All Currencies</option>
                    <option value="USD">USD</option>
                  </select>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse font-mono text-xs">
                  <thead>
                    <tr className="border-b border-[#1f2937] text-slate-400 text-[10px] uppercase">
                      <th className="py-2.5 px-3">Time</th>
                      <th className="py-2.5 px-3">CCY</th>
                      <th className="py-2.5 px-3">Impact</th>
                      <th className="py-2.5 px-3">Event</th>
                      <th className="py-2.5 px-3">Forecast</th>
                      <th className="py-2.5 px-3">Previous</th>
                      <th className="py-2.5 px-3">DXY Corr</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1f2937]/60">
                    {filteredEvents.map((ev) => (
                      <tr key={ev.id} className="hover:bg-slate-800/30">
                        <td className="py-3 px-3 text-slate-300">{ev.time}</td>
                        <td className="py-3 px-3 font-bold text-white">{ev.currency}</td>
                        <td className="py-3 px-3">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                              ev.impact === 'HIGH'
                                ? 'bg-red-500/20 text-red-400'
                                : ev.impact === 'MEDIUM'
                                ? 'bg-amber-500/20 text-amber-400'
                                : 'bg-slate-700 text-slate-300'
                            }`}
                          >
                            {ev.impact}
                          </span>
                        </td>
                        <td className="py-3 px-3 font-sans">
                          <div className="text-slate-100 font-semibold">{ev.title}</div>
                          <div className="text-[11px] text-slate-400">{ev.note}</div>
                        </td>
                        <td className="py-3 px-3 text-amber-400">{ev.forecast}</td>
                        <td className="py-3 px-3 text-slate-400">{ev.previous}</td>
                        <td className="py-3 px-3 text-cyan-400">{ev.dxyCorrelation}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* VIEW 4: SIGNAL HISTORY & PERFORMANCE */}
        {activeTab === 'history' && (
          <div className="space-y-4">
            {/* KPI Summary Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 font-mono">
              {[
                { label: 'Historical Win Rate', value: '62.5%', sub: 'Sample Backtest', color: 'text-emerald-400' },
                { label: 'Average R:R', value: '1 : 2.38', sub: 'Net of Spreads', color: 'text-amber-400' },
                { label: 'Max Drawdown', value: '-4.2%', sub: 'Peak-to-Trough', color: 'text-red-400' },
                { label: 'Profit Factor', value: '2.14', sub: 'Gross Win / Loss', color: 'text-cyan-400' },
                { label: 'Total Net R', value: '+24.8R', sub: 'Incl. 0.28 pt spread', color: 'text-emerald-400' },
              ].map((kpi) => (
                <div key={kpi.label} className="bg-[#111827] border border-[#1f2937] rounded-xl p-4">
                  <div className="text-[10px] text-slate-400 uppercase">{kpi.label}</div>
                  <div className={`text-xl font-bold mt-1 ${kpi.color}`}>{kpi.value}</div>
                  <div className="text-[10px] text-slate-500 mt-0.5">{kpi.sub}</div>
                </div>
              ))}
            </div>

            {/* Equity Curve Chart (Recharts) */}
            <div className="bg-[#111827] border border-[#1f2937] rounded-xl p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div>
                  <h2 className="text-sm font-bold text-white">Cumulative Equity Curve (Gross vs. Net)</h2>
                  <p className="text-xs text-slate-400">
                    Sample backtest data factoring in simulated spreads (0.25–0.35 pts) & commissions.
                  </p>
                </div>
                <div className="flex items-center gap-4 text-[11px] font-mono">
                  <span className="flex items-center gap-1.5 text-cyan-400">
                    <span className="w-2.5 h-2.5 rounded-sm bg-cyan-400 inline-block" /> Gross ($)
                  </span>
                  <span className="flex items-center gap-1.5 text-emerald-400">
                    <span className="w-2.5 h-2.5 rounded-sm bg-emerald-400 inline-block" /> Net After Fees ($)
                  </span>
                </div>
              </div>
              <div className="h-[260px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={EQUITY_CURVE_DATA}>
                    <defs>
                      <linearGradient id="netGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#10b981" stopOpacity={0.35} />
                        <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1f2937" />
                    <XAxis dataKey="trade" stroke="#64748b" fontSize={11} />
                    <YAxis stroke="#64748b" fontSize={11} domain={[9500, 17500]} />
                    <RechartsTooltip
                      contentStyle={{ backgroundColor: '#0b0f19', borderColor: '#334155', fontSize: 12, fontFamily: 'monospace' }}
                    />
                    <Area type="monotone" dataKey="gross" stroke="#06b6d4" strokeDasharray="4 3" fill="none" strokeWidth={1.8} />
                    <Area type="monotone" dataKey="net" stroke="#10b981" fill="url(#netGrad)" strokeWidth={2.2} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Signal History Table */}
            <div className="bg-[#111827] border border-[#1f2937] rounded-xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-white">Executed Signal Log</h3>
                <div className="flex items-center gap-2 font-mono text-xs">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-2" />
                    <input
                      type="text"
                      placeholder="Search ID, TF, dir..."
                      value={historySearch}
                      onChange={(e) => setHistorySearch(e.target.value)}
                      className="bg-[#0b0f19] border border-[#1f2937] rounded-lg pl-8 pr-3 py-1.5 text-slate-200 focus:outline-none focus:border-amber-400"
                    />
                  </div>
                  <select
                    value={historyFilter}
                    onChange={(e) => setHistoryFilter(e.target.value)}
                    className="bg-[#0b0f19] border border-[#1f2937] rounded-lg px-2.5 py-1.5 text-slate-200"
                  >
                    <option value="ALL">All Outcomes</option>
                    <option value="WIN">WIN</option>
                    <option value="LOSS">LOSS</option>
                    <option value="BE">BE</option>
                  </select>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse font-mono text-xs">
                  <thead>
                    <tr className="border-b border-[#1f2937] text-slate-400 text-[10px] uppercase">
                      <th className="py-2.5 px-3">ID</th>
                      <th className="py-2.5 px-3">Time</th>
                      <th className="py-2.5 px-3">TF</th>
                      <th className="py-2.5 px-3">Dir</th>
                      <th className="py-2.5 px-3">Entry</th>
                      <th className="py-2.5 px-3">Exit</th>
                      <th className="py-2.5 px-3">Hit</th>
                      <th className="py-2.5 px-3">Spread Cost</th>
                      <th className="py-2.5 px-3">R-Mult</th>
                      <th className="py-2.5 px-3">Outcome</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1f2937]/60">
                    {filteredHistory.map((row) => (
                      <tr key={row.id} className="hover:bg-slate-800/30">
                        <td className="py-2.5 px-3 text-slate-300">{row.id}</td>
                        <td className="py-2.5 px-3 text-slate-400">{row.time}</td>
                        <td className="py-2.5 px-3 text-amber-400">{row.tf}</td>
                        <td className={`py-2.5 px-3 font-bold ${row.dir === 'BUY' ? 'text-emerald-400' : 'text-red-400'}`}>{row.dir}</td>
                        <td className="py-2.5 px-3 text-slate-200">${row.entry.toFixed(2)}</td>
                        <td className="py-2.5 px-3 text-slate-200">${row.exit.toFixed(2)}</td>
                        <td className="py-2.5 px-3 text-cyan-400">{row.hit}</td>
                        <td className="py-2.5 px-3 text-slate-400">${row.spreadCost.toFixed(2)}</td>
                        <td className={`py-2.5 px-3 font-bold ${row.rMultiple > 0 ? 'text-emerald-400' : row.rMultiple < 0 ? 'text-red-400' : 'text-slate-400'}`}>
                          {row.rMultiple > 0 ? '+' : ''}{row.rMultiple}R
                        </td>
                        <td className="py-2.5 px-3">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                              row.outcome === 'WIN'
                                ? 'bg-emerald-500/20 text-emerald-400'
                                : row.outcome === 'LOSS'
                                ? 'bg-red-500/20 text-red-400'
                                : 'bg-slate-700 text-slate-300'
                            }`}
                          >
                            {row.outcome}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* VIEW 5: ALERTS & SETTINGS */}
        {activeTab === 'settings' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Alert Rules */}
            <div className="bg-[#111827] border border-[#1f2937] rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-white flex items-center gap-2">
                  <Bell className="w-4 h-4 text-amber-400" />
                  Trading Alert Rules
                </h2>
                <button
                  onClick={handleBrowserNotificationTest}
                  className="px-3 py-1.5 rounded-lg bg-cyan-500/15 border border-cyan-500/40 text-cyan-300 hover:bg-cyan-500/25 text-xs font-mono transition-colors"
                >
                  Test Browser Notification
                </button>
              </div>
              <div className="space-y-2.5">
                {[
                  { key: 'newBuy', label: 'New BUY Signal Appears' },
                  { key: 'newSell', label: 'New SELL Signal Appears' },
                  { key: 'shiftWait', label: 'Signal Shifts to WAIT' },
                  { key: 'tpSlHit', label: 'Take Profit or Stop Loss Hit' },
                  { key: 'targetPrice', label: 'Key Target Price Level Crossed' },
                  { key: 'volatilitySpike', label: 'High-Impact News / Volatility Spike' },
                ].map((item) => (
                  <label
                    key={item.key}
                    className="flex items-center justify-between p-3 rounded-lg bg-[#0b0f19] border border-[#1f2937] cursor-pointer hover:border-slate-700"
                  >
                    <span className="text-xs text-slate-200">{item.label}</span>
                    <input
                      type="checkbox"
                      checked={alertRules[item.key]}
                      onChange={() => setAlertRules((prev) => ({ ...prev, [item.key]: !prev[item.key] }))}
                      className="w-4 h-4 accent-amber-500"
                    />
                  </label>
                ))}
              </div>
            </div>

            {/* Telegram & Market Data API Config */}
            <div className="space-y-4">
              <div className="bg-[#111827] border border-[#1f2937] rounded-xl p-5 space-y-3">
                <h2 className="text-sm font-bold text-white flex items-center gap-2">
                  <Send className="w-4 h-4 text-cyan-400" />
                  Telegram Bot Alert Integration
                </h2>
                <div className="space-y-2.5 font-mono text-xs">
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">BOT TOKEN</label>
                    <input
                      type="password"
                      placeholder="123456:ABC-DEF1234ghIkl-zyx57W2v1u123ew11"
                      value={telegramToken}
                      onChange={(e) => setTelegramToken(e.target.value)}
                      className="w-full bg-[#0b0f19] border border-[#1f2937] rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-amber-400"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">CHAT ID</label>
                    <input
                      type="text"
                      placeholder="-1001234567890"
                      value={telegramChatId}
                      onChange={(e) => setTelegramChatId(e.target.value)}
                      className="w-full bg-[#0b0f19] border border-[#1f2937] rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-amber-400"
                    />
                  </div>
                  <button
                    onClick={handleTelegramTest}
                    className="w-full py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold transition-colors"
                  >
                    Send Test Telegram Alert
                  </button>
                </div>
              </div>

              <div className="bg-[#111827] border border-[#1f2937] rounded-xl p-5 space-y-3">
                <h2 className="text-sm font-bold text-white flex items-center gap-2">
                  <Radio className="w-4 h-4 text-emerald-400" />
                  Market Data API Feed Selector
                </h2>
                <select
                  value={dataSource}
                  onChange={(e) => {
                    setDataSource(e.target.value);
                    addToast('Data Source Selected', `Active feed switched to ${e.target.value}.`, 'info');
                  }}
                  className="w-full bg-[#0b0f19] border border-[#1f2937] rounded-lg px-3 py-2 font-mono text-xs text-slate-200 focus:outline-none focus:border-amber-400"
                >
                  <option value="DEMO">Simulated Demo Feed (Active — No Key Required)</option>
                  <option value="TWELVEDATA">Twelve Data WebSocket API</option>
                  <option value="ALPHAVANTAGE">Alpha Vantage FX/Metals</option>
                  <option value="POLYGON">Polygon.io Commodities</option>
                  <option value="MT5">MetaTrader 5 Local Bridge</option>
                </select>
                <p className="text-[11px] text-slate-400">
                  Live API adapters require server-side proxy authentication to keep API keys secure.
                </p>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* ====================================================================
          SLEEK IN-APP TOAST NOTIFICATIONS
      ==================================================================== */}
      <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-full px-4 sm:px-0 pointer-events-none">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className="pointer-events-auto bg-[#111827] border border-[#334155] rounded-xl p-3.5 shadow-2xl flex items-start gap-3 animate-in fade-in slide-in-from-bottom-2"
          >
            {toast.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            ) : toast.type === 'warning' ? (
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            ) : (
              <Info className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
            )}
            <div className="flex-1 min-w-0">
              <div className="text-xs font-bold text-white">{toast.title}</div>
              <div className="text-[11px] text-slate-400 mt-0.5">{toast.message}</div>
            </div>
            <button
              onClick={() => setToasts((prev) => prev.filter((t) => t.id !== toast.id))}
              className="text-slate-500 hover:text-white"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}