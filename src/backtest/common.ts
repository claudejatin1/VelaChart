// Shared bits for the /backtest chat and /result pages.

/** ChartBE base URL: `?api=<url>`, else VITE_API_BASE_URL at build time, else the Render deployment. */
export const API_BASE = (
    new URLSearchParams(location.search).get('api') ||
    (import.meta.env.VITE_API_BASE_URL as string | undefined) ||
    'https://chartbe.onrender.com'
).replace(/\/$/, '');

export interface Trade {
    n: number;
    side: 'long' | 'short';
    entry_id: string;
    entry_time: number;
    entry_price: number | null;
    exit_id: string | null;
    exit_time: number | null;
    exit_price: number | null;
    qty: number;
    profit: number | null;
    profit_pct: number | null;
    commission: number | null;
    open: boolean;
}

export interface Summary {
    initial_capital: number;
    final_equity: number | null;
    net_profit: number | null;
    net_profit_pct: number | null;
    open_profit: number | null;
    gross_profit: number | null;
    gross_loss: number | null;
    profit_factor: number | null;
    total_closed_trades: number;
    open_trades: number;
    winning_trades: number;
    losing_trades: number;
    win_rate_pct: number | null;
    avg_trade: number | null;
    avg_win: number | null;
    avg_loss: number | null;
    largest_win: number | null;
    largest_loss: number | null;
    max_drawdown: number | null;
    max_drawdown_pct: number | null;
    sharpe_ratio: number | null;
    sortino_ratio: number | null;
    cagr_pct: number | null;
    buy_and_hold_pct: number | null;
    commission_paid: number | null;
    currency: string;
}

export interface BacktestResult {
    id: string;
    created_at: string;
    symbol: string;
    resolution: string;
    from: string;
    to: string;
    bars: number;
    script: string;
    strategy_name: string | null;
    summary: Summary;
    trades: Trade[];
    equity: { time: number; equity: number; drawdown: number }[];
    prices: { time: number; close: number }[];
}

// ---- Results kept in the browser (the server only keeps them in memory) ----
const RESULTS_KEY = 'velachart.backtest.results';
const MAX_SAVED = 30;

type SavedIndex = { id: string; created_at: string; name: string; symbol: string; resolution: string; net_profit_pct: number | null }[];

export function saveResult(r: BacktestResult): void {
    const index = listSavedResults().filter((x) => x.id !== r.id);
    index.unshift({ id: r.id, created_at: r.created_at, name: r.strategy_name ?? 'Strategy', symbol: r.symbol, resolution: r.resolution, net_profit_pct: r.summary.net_profit_pct });
    for (const old of index.splice(MAX_SAVED)) localStorage.removeItem(`${RESULTS_KEY}.${old.id}`);
    try {
        localStorage.setItem(`${RESULTS_KEY}.${r.id}`, JSON.stringify(r));
    } catch {
        // Storage full: drop the oldest half and retry once.
        for (const old of index.splice(Math.ceil(index.length / 2))) localStorage.removeItem(`${RESULTS_KEY}.${old.id}`);
        try { localStorage.setItem(`${RESULTS_KEY}.${r.id}`, JSON.stringify(r)); } catch { /* give up; server copy remains */ }
    }
    localStorage.setItem(RESULTS_KEY, JSON.stringify(index));
}

export function listSavedResults(): SavedIndex {
    try {
        return JSON.parse(localStorage.getItem(RESULTS_KEY) || '[]');
    } catch {
        return [];
    }
}

export async function loadResult(id: string): Promise<BacktestResult> {
    const local = localStorage.getItem(`${RESULTS_KEY}.${id}`);
    if (local) return JSON.parse(local);
    const res = await fetch(`${API_BASE}/backtests/${encodeURIComponent(id)}`);
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
    saveResult(body);
    return body;
}

// ---- Formatting ----
export const esc = (s: unknown): string =>
    String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function fmtNum(v: number | null | undefined, digits = 2): string {
    if (v == null || !Number.isFinite(v)) return '–';
    return v.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function fmtSigned(v: number | null | undefined, digits = 2, suffix = ''): string {
    if (v == null || !Number.isFinite(v)) return '–';
    return `${v > 0 ? '+' : v < 0 ? '−' : ''}${fmtNum(Math.abs(v), digits)}${suffix}`;
}

export const tone = (v: number | null | undefined): string => (v == null || !Number.isFinite(v) || v === 0 ? '' : v > 0 ? 'pos' : 'neg');

export function fmtDate(t: number | string, withTime = true): string {
    const d = new Date(t);
    return withTime
        ? d.toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
        : d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

export function resultUrl(id: string): string {
    const api = new URLSearchParams(location.search).get('api');
    return `../result/?id=${encodeURIComponent(id)}${api ? `&api=${encodeURIComponent(api)}` : ''}`;
}
