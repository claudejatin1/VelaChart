// /result: full report for one backtest (?id=...), or the list of saved results.
import './styles.css';
import { esc, fmtDate, fmtNum, fmtSigned, tone, listSavedResults, loadResult, resultUrl, type BacktestResult } from './common';
import { lineChart, type Marker } from './charts';

const app = document.getElementById('app')!;
const nav = `<nav class="topnav"><span class="brand">VelaChart</span><a href="../">Chart</a><a href="../backtest/">AI Backtest</a><a href="./" class="active">Results</a></nav>`;
const id = new URLSearchParams(location.search).get('id');

if (!id) renderList();
else {
    app.innerHTML = `${nav}<div class="notice">Loading result…</div>`;
    loadResult(id).then(renderResult, (e) => {
        app.innerHTML = `${nav}<div class="notice"><p>Could not load this result: ${esc(e instanceof Error ? e.message : e)}</p>
          <p>Results are kept in this browser and, until it restarts, on the server. Ask the AI to run the backtest again.</p>
          <p><a href="../backtest/">Back to AI Backtest</a></p></div>`;
    });
}

function renderList() {
    const saved = listSavedResults();
    app.innerHTML = `${nav}<div class="result-page"><div class="result-head"><h1>Backtest results</h1></div>
      ${saved.length
        ? `<div class="card saved-list">${saved.map((r) => `<a href="${resultUrl(r.id)}"><span>${esc(r.name)} · ${esc(r.symbol)} ${esc(r.resolution)} <span style="color:var(--muted)">· ${fmtDate(r.created_at)}</span></span><span class="${tone(r.net_profit_pct)}">${fmtSigned(r.net_profit_pct, 2, '%')}</span></a>`).join('')}</div>`
        : `<div class="notice">No results yet. <a href="../backtest/">Ask the AI to run a backtest.</a></div>`}
    </div>`;
}

function renderResult(r: BacktestResult) {
    document.title = `${r.strategy_name ?? 'Backtest'} · ${r.symbol} ${r.resolution} · VelaChart`;
    const s = r.summary;
    const cur = s.currency;
    const money = (v: number | null) => (v == null ? '–' : `${fmtSigned(v, 2)} ${cur}`);
    const pct = (v: number | null) => (v == null ? '–' : `${fmtNum(v, 2)}%`);
    const kpi = (label: string, value: string, cls = '', sub = '') => `<div class="kpi"><label>${label}</label><b class="${cls}">${value}</b>${sub ? `<small>${sub}</small>` : ''}</div>`;
    const row = (label: string, value: string, cls = '') => `<tr><td>${label}</td><td class="${cls}">${value}</td></tr>`;
    const closed = r.trades.filter((t) => !t.open);
    const longs = closed.filter((t) => t.side === 'long'), shorts = closed.filter((t) => t.side === 'short');
    const sideStats = (ts: typeof closed) => {
        if (!ts.length) return 'none';
        const w = ts.filter((t) => (t.profit ?? 0) > 0).length;
        const net = ts.reduce((a, t) => a + (t.profit ?? 0), 0);
        return `${ts.length} trades · ${ts.length ? fmtNum((w / ts.length) * 100, 1) : '–'}% win · <span class="${tone(net)}">${fmtSigned(net, 2)}</span>`;
    };

    app.innerHTML = `${nav}<div class="result-page">
      <div class="result-head">
        <div><h1>${esc(r.strategy_name ?? 'Strategy')}</h1>
          <div class="meta">${esc(r.symbol)} · ${esc(r.resolution)} · ${fmtDate(r.from, false)} – ${fmtDate(r.to, false)} · ${r.bars.toLocaleString()} bars · Delta Exchange India</div></div>
        <div style="display:flex;gap:8px"><a class="btn" href="../backtest/">Back to chat</a><button class="btn" data-act="csv">Export trades (CSV)</button></div>
      </div>
      <div class="kpis">
        ${kpi('Net profit', `${fmtSigned(s.net_profit_pct, 2, '%')}`, tone(s.net_profit_pct), money(s.net_profit))}
        ${kpi('Final equity', `${fmtNum(s.final_equity, 2)}`, '', `from ${fmtNum(s.initial_capital, 0)} ${cur}`)}
        ${kpi('Total trades', String(s.total_closed_trades + s.open_trades), '', `${s.winning_trades} won · ${s.losing_trades} lost${s.open_trades ? ` · ${s.open_trades} open` : ''}`)}
        ${kpi('Win rate', pct(s.win_rate_pct))}
        ${kpi('Profit factor', fmtNum(s.profit_factor, 2))}
        ${kpi('Max drawdown', pct(s.max_drawdown_pct), '', s.max_drawdown == null ? '' : `${fmtNum(s.max_drawdown, 2)} ${cur}`)}
        ${kpi('Sharpe / Sortino', `${fmtNum(s.sharpe_ratio, 2)} / ${fmtNum(s.sortino_ratio, 2)}`)}
        ${kpi('Buy & hold', fmtSigned(s.buy_and_hold_pct, 2, '%'), tone(s.buy_and_hold_pct))}
      </div>
      <div class="card"><h2>Equity <small>mark-to-market, dashed line = initial capital</small></h2><div id="equity"></div></div>
      <div class="card"><h2>Drawdown <small>distance below the running equity peak</small></h2><div id="drawdown"></div></div>
      <div class="card"><h2>Price and trades <small>▲ long entry · ▼ short entry · ○ exit</small></h2><div id="price"></div></div>
      <div class="two-col">
        <div class="card"><h2>Performance</h2><table class="stat-table">
          ${row('Net profit', money(s.net_profit), tone(s.net_profit))}
          ${row('Open P&amp;L', money(s.open_profit), tone(s.open_profit))}
          ${row('Gross profit', money(s.gross_profit))}
          ${row('Gross loss', money(s.gross_loss == null ? null : -Math.abs(s.gross_loss)))}
          ${row('Commission paid', `${fmtNum(s.commission_paid, 2)} ${cur}`)}
          ${row('CAGR', s.cagr_pct == null ? '–' : fmtSigned(s.cagr_pct, 2, '%'), tone(s.cagr_pct))}
          ${row('Strategy vs buy &amp; hold', s.net_profit_pct == null || s.buy_and_hold_pct == null ? '–' : fmtSigned(s.net_profit_pct - s.buy_and_hold_pct, 2, ' pts'), tone(s.net_profit_pct != null && s.buy_and_hold_pct != null ? s.net_profit_pct - s.buy_and_hold_pct : null))}
        </table></div>
        <div class="card"><h2>Trades</h2><table class="stat-table">
          ${row('Average trade', money(s.avg_trade), tone(s.avg_trade))}
          ${row('Average win / loss', `${fmtNum(s.avg_win, 2)} / ${fmtNum(s.avg_loss, 2)}`)}
          ${row('Largest win', money(s.largest_win), tone(s.largest_win))}
          ${row('Largest loss', money(s.largest_loss), tone(s.largest_loss))}
          ${row('Longs', sideStats(longs))}
          ${row('Shorts', sideStats(shorts))}
        </table></div>
      </div>
      <div class="card"><h2>List of trades <small>${r.trades.length} trades</small></h2><div class="table-wrap"><table class="data">
        <thead><tr><th>#</th><th>Side</th><th>Entry time</th><th>Entry</th><th>Exit time</th><th>Exit</th><th>Qty</th><th>P&amp;L</th><th>P&amp;L %</th></tr></thead>
        <tbody>${r.trades.map((t) => `<tr><td>${t.n}</td><td class="${t.side === 'long' ? 'pos' : 'neg'}">${t.side === 'long' ? 'Long' : 'Short'}${t.open ? ' (open)' : ''}</td>
          <td>${fmtDate(t.entry_time)}</td><td>${fmtNum(t.entry_price, 2)}</td><td>${t.exit_time ? fmtDate(t.exit_time) : '–'}</td><td>${fmtNum(t.exit_price, 2)}</td>
          <td>${fmtNum(t.qty, 4)}</td><td class="${tone(t.profit)}">${fmtSigned(t.profit, 2)}</td><td class="${tone(t.profit_pct)}">${fmtSigned(t.profit_pct, 2, '%')}</td></tr>`).join('')}</tbody>
      </table></div></div>
      <div class="card"><h2>Script</h2><pre class="script-src"><code>${esc(r.script)}</code></pre></div>
    </div>`;

    const spanDays = (Date.parse(r.to) - Date.parse(r.from)) / 86400000;
    const fmtX = (t: number) => spanDays > 3 ? new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(spanDays > 300 ? { year: '2-digit' } : {}) }) : new Date(t).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
    const compact = (v: number) => Math.abs(v) >= 1e6 ? `${fmtNum(v / 1e6, 2)}M` : Math.abs(v) >= 1e4 ? `${fmtNum(v / 1e3, 1)}k` : fmtNum(v, Math.abs(v) < 10 ? 2 : 0);

    const markers: Marker[] = [];
    for (const t of r.trades.slice(-400)) {
        if (t.entry_price != null) markers.push({ x: t.entry_time, y: t.entry_price, kind: t.side, label: `#${t.n} ${t.side} entry @ ${fmtNum(t.entry_price, 2)}` });
        if (t.exit_time && t.exit_price != null) markers.push({ x: t.exit_time, y: t.exit_price, kind: 'exit', label: `#${t.n} exit @ ${fmtNum(t.exit_price, 2)} · P&L ${fmtSigned(t.profit, 2)}` });
    }
    const draw = () => {
        lineChart(document.getElementById('equity')!, r.equity.map((p) => ({ x: p.time, y: p.equity })), { color: '#2962ff', area: 'below', ref: s.initial_capital, fmtY: compact, fmtX, tipLabel: 'Equity' });
        lineChart(document.getElementById('drawdown')!, r.equity.map((p) => ({ x: p.time, y: p.drawdown })), { height: 150, color: '#f7525f', area: 'below', yMaxZero: true, fmtY: compact, fmtX, tipLabel: 'Drawdown' });
        lineChart(document.getElementById('price')!, r.prices.map((p) => ({ x: p.time, y: p.close })), { height: 300, color: '#868993', fmtY: compact, fmtX, tipLabel: 'Close', markers });
    };
    draw();
    let raf = 0;
    addEventListener('resize', () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(draw); });

    app.querySelector('[data-act="csv"]')!.addEventListener('click', () => {
        const head = ['n', 'side', 'entry_time', 'entry_price', 'exit_time', 'exit_price', 'qty', 'profit', 'profit_pct', 'commission', 'open'];
        const iso = (t: number | null) => (t ? new Date(t).toISOString() : '');
        const lines = [head.join(','), ...r.trades.map((t) => [t.n, t.side, iso(t.entry_time), t.entry_price, iso(t.exit_time), t.exit_price, t.qty, t.profit, t.profit_pct, t.commission, t.open].map((v) => v ?? '').join(','))];
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' }));
        a.download = `${(r.strategy_name ?? 'backtest').replace(/[^\w-]+/g, '_')}_${r.symbol}_${r.resolution}_trades.csv`;
        a.click();
        URL.revokeObjectURL(a.href);
    });
}
