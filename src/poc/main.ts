import './styles.css';
import { VelaWorkspace } from '@luxalgo/vela/workspace';
import type { Vela } from '@luxalgo/vela';
import { SimProvider, SIM_SYMBOL } from './simProvider';
import { SimBroker, type BrokerEvent, type OrderType, type Side } from './broker';
import { TradeLinesController } from './tradeLines';

const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;

const api = new URLSearchParams(location.search).get('api');
if (api) $<HTMLAnchorElement>('.poc-back').href = `../../?api=${encodeURIComponent(api)}`;

const sim = new SimProvider();
const broker = new SimBroker();
broker.last = sim.lastPrice;

const ws = new VelaWorkspace('#chart', {
    layout: false,
    symbol: SIM_SYMBOL,
    timeframe: '1',
    theme: 'dark',
    live: true,
    providers: { sim: () => sim },
});
const chart: Vela = ws.chart;
const lines = new TradeLinesController(chart, $('#chart'), broker);
Object.assign(window as object, { workspace: ws, chart, broker, sim, tradeLines: lines });

// ── state → UI ─────────────────────────────────────────────────────────────────────

const lastEl = $('#last');
const statsEl = $('#stats');
const logEl = $('#log');

let pending = false;
broker.onChange = () => {
    lines.invalidate();
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => {
        pending = false;
        renderStats();
    });
};

function renderStats(): void {
    lastEl.textContent = broker.fmt(broker.last);
    const p = broker.position;
    const cls = (n: number) => (n > 0 ? 'good' : n < 0 ? 'bad' : '');
    const sgn = (n: number) => `${n >= 0 ? '+' : ''}${n.toFixed(2)}`;
    const rows: [string, string, string?][] = [
        ['Position', p ? `${p.side === 'buy' ? 'LONG' : 'SHORT'} ${p.qty} @ ${broker.fmt(p.entry)}` : 'flat'],
        ['Take profit', p?.tp != null ? broker.fmt(p.tp) : '–'],
        ['Stop loss', p?.sl != null ? broker.fmt(p.sl) : '–'],
        ['Unrealized P&L', sgn(broker.unrealized), cls(broker.unrealized)],
        ['Realized P&L', sgn(broker.realized), cls(broker.realized)],
        ['Open orders', String(broker.orders.length)],
    ];
    statsEl.innerHTML = rows.map(([k, v, c]) => `<dt>${k}</dt><dd class="${c ?? ''}">${v}</dd>`).join('');
}

broker.onEvent = (e: BrokerEvent) => {
    const li = document.createElement('li');
    const t = new Date().toLocaleTimeString([], { hour12: false });
    li.innerHTML = `<time>${t}</time><span class="type"></span><span class="msg"></span>`;
    li.querySelector('.type')!.textContent = e.type;
    const msg = li.querySelector<HTMLElement>('.msg')!;
    msg.textContent = e.message;
    if (e.tone === 'good' || e.tone === 'bad') msg.className = `msg ${e.tone}`;
    logEl.prepend(li);
    while (logEl.childElementCount > 200) logEl.lastElementChild!.remove();
    console.log(`[poc] ${e.type}: ${e.message}`);
};

// ── controls ───────────────────────────────────────────────────────────────────────

sim.onTick((price) => broker.onPrice(price));

const playBtn = $<HTMLButtonElement>('#play');
const setPlaying = (on: boolean) => {
    if (on) sim.start();
    else sim.stop();
    playBtn.textContent = on ? 'Pause ticks' : 'Resume ticks';
};
playBtn.addEventListener('click', () => setPlaying(!sim.running));

const qtyEl = $<HTMLInputElement>('#qty');
const qty = () => Math.max(1, Math.round(Number(qtyEl.value) || 1));
qtyEl.addEventListener('keydown', (e) => e.stopPropagation()); // keep chart shortcuts out of the input

for (const btn of document.querySelectorAll<HTMLButtonElement>('[data-act]')) {
    btn.addEventListener('click', () => {
        const [kind, side] = btn.dataset.act!.split('-') as ['market' | OrderType, Side];
        if (kind === 'market') return broker.market(side, qty());
        // Limit orders rest on the better side of the market, stops on the worse side.
        const away = (kind === 'limit') === (side === 'buy') ? -0.01 : 0.01;
        broker.place(side, kind, qty(), broker.last * (1 + away));
    });
}
$('#reset').addEventListener('click', () => broker.reset());
$('#clearlog').addEventListener('click', () => (logEl.innerHTML = ''));

chart.ready().then(() => {
    renderStats();
    setPlaying(true);
    // Start with something to drag: a long position with a TP, and a buy limit below.
    broker.market('buy', 1);
    const pos = broker.position!;
    pos.tp = broker.roundPrice(pos.entry * 1.012);
    broker.place('buy', 'limit', 1, broker.last * 0.985);
    lines.invalidate();
});
