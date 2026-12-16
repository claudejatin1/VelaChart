// /backtest: chat with Claude about the user's scripts. ChartBE forwards the conversation to
// Claude, which backtests through ChartBE's MCP server; full results open on /result.
import './styles.css';
import { API_BASE, esc, fmtSigned, fmtNum, tone, listSavedResults, saveResult, resultUrl, type BacktestResult } from './common';
import { renderMarkdown } from './markdown';

type Block = { type: string; [k: string]: any };
type Message = { role: 'user' | 'assistant'; content: string | Block[] };
interface Script { id: string; name: string; source: string }

const CHAT_KEY = 'velachart.backtest.chat';
const SCRIPTS_KEY = 'velachart.backtest.scripts';
const ACCESS_KEY = 'velachart.backtest.key';
const PINE_EDITOR_KEY = 'velachart.pine-editor.source';
const SCRIPT_RE = /\n*<script name="([^"]*)">\n([\s\S]*?)\n<\/script>/g;

const SUGGESTIONS = [
    'Backtest an EMA 9/21 crossover on BTCUSD 1h over the last 90 days',
    'Test RSI(14) mean reversion on ETHUSD 4h: buy below 30, sell above 70, past year',
    'Backtest my attached script and suggest one improvement, then test that too',
    'Compare a Supertrend strategy on BTCUSD 15m vs 1h for the last 60 days',
];

const EXAMPLE_STRATEGY = `//@version=5
strategy("EMA cross", overlay=true, initial_capital=10000, default_qty_type=strategy.percent_of_equity, default_qty_value=100, commission_type=strategy.commission.percent, commission_value=0.05)
fastLen = input.int(9, "Fast length")
slowLen = input.int(21, "Slow length")
fast = ta.ema(close, fastLen)
slow = ta.ema(close, slowLen)
if ta.crossover(fast, slow)
    strategy.entry("Long", strategy.long)
if ta.crossunder(fast, slow)
    strategy.close("Long")
`;

// ---------------- state ----------------
const load = <T>(k: string, d: T): T => { try { return JSON.parse(localStorage.getItem(k) || '') ?? d; } catch { return d; } };
let messages: Message[] = load(CHAT_KEY, []);
let scripts: Script[] = load(SCRIPTS_KEY, []);
const attached = new Set<string>();
let busy = false;
let lastError = '';

if (!scripts.length) {
    const pine = localStorage.getItem(PINE_EDITOR_KEY);
    scripts = [{ id: crypto.randomUUID(), name: 'EMA cross (example)', source: EXAMPLE_STRATEGY }];
    if (pine?.trim()) scripts.unshift({ id: crypto.randomUUID(), name: scriptTitle(pine) ?? 'Pine editor script', source: pine });
    saveScripts();
}
// `?script=pine-editor` (from the chart's Pine editor): add that script and attach it.
const params = new URLSearchParams(location.search);
if (params.get('script') === 'pine-editor') {
    const src = localStorage.getItem(PINE_EDITOR_KEY);
    if (src?.trim()) {
        let s = scripts.find((x) => x.source === src);
        if (!s) { s = { id: crypto.randomUUID(), name: scriptTitle(src) ?? 'Pine editor script', source: src }; scripts.unshift(s); saveScripts(); }
        attached.add(s.id);
    }
    params.delete('script');
    history.replaceState(null, '', `${location.pathname}${params.size ? `?${params}` : ''}`);
}

function scriptTitle(src: string): string | null {
    return /(?:strategy|indicator|study)\s*\(\s*(?:title\s*=\s*)?["']([^"']+)["']/.exec(src)?.[1] ?? null;
}
function saveScripts() { localStorage.setItem(SCRIPTS_KEY, JSON.stringify(scripts)); }
function saveChat() {
    try { localStorage.setItem(CHAT_KEY, JSON.stringify(messages)); } catch { /* storage full: keep in memory */ }
}

// ---------------- layout ----------------
const app = document.getElementById('app')!;
app.innerHTML = `
<nav class="topnav">
  <span class="brand">VelaChart</span>
  <a href="../">Chart</a><a href="./" class="active">AI Backtest</a><a href="../result/">Results</a>
  <span class="spacer"></span>
  <button class="btn small only-mobile" data-act="toggle-scripts">Scripts</button>
  <button class="btn small" data-act="new-chat">New chat</button>
</nav>
<div class="chat-layout">
  <aside class="sidebar">
    <header><span>Your scripts</span><button class="btn small" data-act="add-script">+ New</button></header>
    <div class="hint">Tick scripts to attach them to your next message.</div>
    <div class="script-list"></div>
    <footer><button class="btn small" data-act="import-pine">Import from Pine editor</button></footer>
    <div class="recent"></div>
  </aside>
  <main class="chat-main">
    <div class="messages"></div>
    <div class="composer">
      <div class="attached"></div>
      <div class="row">
        <textarea rows="1" placeholder="Ask for a backtest, e.g. “test my script on ETHUSD 4h for the last 6 months”"></textarea>
        <button class="btn primary" data-act="send">Send</button>
      </div>
      <div class="note">Claude runs backtests on Delta Exchange India candles with PineTS. Results are simulations, not trading advice.</div>
    </div>
  </main>
</div>`;

const $ = <T extends Element>(sel: string) => app.querySelector<T>(sel)!;
const listEl = $<HTMLDivElement>('.script-list');
const recentEl = $<HTMLDivElement>('.recent');
const msgsEl = $<HTMLDivElement>('.messages');
const attachedEl = $<HTMLDivElement>('.composer .attached');
const input = $<HTMLTextAreaElement>('.composer textarea');
const sendBtn = $<HTMLButtonElement>('[data-act="send"]');

// ---------------- scripts panel ----------------
function renderScripts() {
    listEl.innerHTML = scripts.length
        ? scripts.map((s) => `
        <div class="script-item ${attached.has(s.id) ? 'attached' : ''}" data-id="${s.id}">
          <input type="checkbox" ${attached.has(s.id) ? 'checked' : ''} aria-label="Attach ${esc(s.name)}">
          <div class="name" title="${esc(s.name)}">${esc(s.name)}<div class="kind">${/\bstrategy\s*\(/.test(s.source) ? 'strategy' : /\bindicator\s*\(|\bstudy\s*\(/.test(s.source) ? 'indicator' : 'text'} · ${s.source.split('\n').length} lines</div></div>
          <button class="btn ghost small" data-act="edit" title="Edit">Edit</button>
          <button class="btn ghost small" data-act="delete" title="Delete">✕</button>
        </div>`).join('')
        : '<div class="hint">No scripts yet. Add one, or paste a script straight into the chat.</div>';
    attachedEl.innerHTML = scripts.filter((s) => attached.has(s.id)).map((s) => `<span class="chip">📎 ${esc(s.name)}</span>`).join('');
}

function renderRecent() {
    const saved = listSavedResults().slice(0, 8);
    recentEl.innerHTML = saved.length
        ? `<h4>Recent results</h4>${saved.map((r) => `<a href="${resultUrl(r.id)}"><span>${esc(r.name)} · ${esc(r.symbol)} ${esc(r.resolution)}</span><span class="${tone(r.net_profit_pct)}">${fmtSigned(r.net_profit_pct, 1, '%')}</span></a>`).join('')}`
        : '';
}

listEl.addEventListener('click', (e) => {
    const item = (e.target as Element).closest<HTMLElement>('.script-item');
    if (!item) return;
    const s = scripts.find((x) => x.id === item.dataset.id)!;
    const act = (e.target as HTMLElement).dataset.act;
    if (act === 'edit') return openScriptEditor(s);
    if (act === 'delete') {
        if (!confirmInline(item, `Delete “${s.name}”?`)) return;
        scripts = scripts.filter((x) => x !== s);
        attached.delete(s.id);
        saveScripts();
        return renderScripts();
    }
    attached.has(s.id) ? attached.delete(s.id) : attached.add(s.id);
    renderScripts();
});

/** Two-click delete without a browser dialog: first click arms the button. */
function confirmInline(item: HTMLElement, label: string): boolean {
    const btn = item.querySelector<HTMLButtonElement>('[data-act="delete"]')!;
    if (btn.dataset.armed) return true;
    btn.dataset.armed = '1';
    btn.textContent = 'Delete?';
    btn.title = label;
    setTimeout(() => { if (btn.isConnected) { delete btn.dataset.armed; btn.textContent = '✕'; } }, 3000);
    return false;
}

function openScriptEditor(existing?: Script) {
    const back = document.createElement('div');
    back.className = 'modal-backdrop';
    back.innerHTML = `
    <div class="modal" role="dialog" aria-label="Script editor">
      <header><input placeholder="Script name" value="${esc(existing?.name ?? '')}"><button class="btn" data-act="example">Example</button></header>
      <textarea class="code" spellcheck="false" wrap="off" placeholder="Paste a Pine Script strategy or indicator, or describe your rules in plain words."></textarea>
      <footer><button class="btn" data-act="cancel">Cancel</button><button class="btn primary" data-act="save">Save</button></footer>
    </div>`;
    document.body.appendChild(back);
    const name = back.querySelector('input')!;
    const ta = back.querySelector('textarea')!;
    ta.value = existing?.source ?? '';
    (existing ? ta : name).focus();
    const close = () => back.remove();
    back.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') close();
        if (e.key === 'Tab' && e.target === ta) { e.preventDefault(); ta.setRangeText('    ', ta.selectionStart, ta.selectionEnd, 'end'); }
    });
    back.addEventListener('click', (e) => {
        const act = (e.target as HTMLElement).dataset.act;
        if (e.target === back || act === 'cancel') return close();
        if (act === 'example') { ta.value = EXAMPLE_STRATEGY; if (!name.value) name.value = 'EMA cross'; }
        if (act === 'save') {
            const source = ta.value.replace(/\s+$/, '');
            if (!source.trim()) return ta.focus();
            const n = name.value.trim() || scriptTitle(source) || 'Untitled script';
            if (existing) Object.assign(existing, { name: n, source });
            else { const s = { id: crypto.randomUUID(), name: n, source }; scripts.unshift(s); attached.add(s.id); }
            saveScripts();
            renderScripts();
            close();
        }
    });
}

// ---------------- messages ----------------
function userText(m: Message): { text: string; scripts: string[] } {
    const raw = typeof m.content === 'string' ? m.content : m.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n');
    const names: string[] = [];
    const text = raw.replace(SCRIPT_RE, (_, n) => { names.push(n); return ''; }).trim();
    return { text, scripts: names };
}

function toolLabel(b: Block): string {
    const a = b.input || {};
    switch (b.name) {
        case 'run_backtest': return `Backtest ${esc(a.symbol || 'BTCUSD')} ${esc(a.resolution || '1h')}${a.start ? ` from ${esc(a.start)}` : a.days ? `, last ${esc(a.days)} days` : ''}`;
        case 'get_candles': return `Candles ${esc(a.symbol)} ${esc(a.resolution)}`;
        case 'list_markets': return `List markets${a.filter ? ` matching ${esc(a.filter)}` : ''}`;
        case 'get_backtest_trades': return 'Read trade list';
        default: return esc(b.name);
    }
}

function resultCard(r: BacktestResult): string {
    const s = r.summary;
    const stat = (label: string, value: string, cls = '') => `<div><label>${label}</label><b class="${cls}">${value}</b></div>`;
    return `<div class="result-card">
      <div class="title"><strong>${esc(r.strategy_name ?? 'Strategy')} · ${esc(r.symbol)} ${esc(r.resolution)}</strong><span>${new Date(r.from).toLocaleDateString()} – ${new Date(r.to).toLocaleDateString()} · ${r.bars.toLocaleString()} bars</span></div>
      <div class="stats">
        ${stat('Net profit', fmtSigned(s.net_profit_pct, 2, '%'), tone(s.net_profit_pct))}
        ${stat('Trades', String(s.total_closed_trades + s.open_trades))}
        ${stat('Win rate', s.win_rate_pct == null ? '–' : `${fmtNum(s.win_rate_pct, 1)}%`)}
        ${stat('Profit factor', fmtNum(s.profit_factor, 2))}
        ${stat('Max drawdown', s.max_drawdown_pct == null ? '–' : `${fmtNum(s.max_drawdown_pct, 2)}%`)}
        ${stat('Sharpe', fmtNum(s.sharpe_ratio, 2))}
        ${stat('Buy & hold', fmtSigned(s.buy_and_hold_pct, 2, '%'), tone(s.buy_and_hold_pct))}
        ${stat('Final equity', `${fmtNum(s.final_equity, 0)} ${esc(s.currency)}`)}
      </div>
      <a class="btn primary small" href="${resultUrl(r.id)}">View full results →</a>
    </div>`;
}

function parseToolResult(b: Block): { text: string; json: any } {
    const text = (Array.isArray(b.content) ? b.content : [{ type: 'text', text: String(b.content ?? '') }])
        .filter((p: Block) => p.type === 'text').map((p: Block) => p.text).join('\n');
    let json: any = null;
    try { json = JSON.parse(text); } catch { /* plain text */ }
    return { text, json };
}

function renderAssistant(blocks: Block[], results: Map<string, BacktestResult>): string {
    const out: string[] = [];
    const uses = new Map<string, Block>();
    for (const b of blocks) {
        if (b.type === 'text' && b.text?.trim()) out.push(`<div class="body">${renderMarkdown(b.text)}</div>`);
        else if (b.type === 'mcp_tool_use' || b.type === 'tool_use') uses.set(b.id, b);
        else if (b.type === 'mcp_tool_result' || b.type === 'tool_result') {
            const use = uses.get(b.tool_use_id);
            const { text, json } = parseToolResult(b);
            const failed = b.is_error || /^Error:/.test(text);
            const detail = failed ? `<span class="detail">${esc(text.replace(/^Error:\s*/, '').slice(0, 300))}</span>` : '';
            const raw = use?.input?.script ? `<details><summary>script</summary><pre>${esc(use.input.script)}</pre></details>` : '';
            out.push(`<div class="tool ${failed ? 'err' : 'ok'}"><span class="dot"></span><span>${use ? toolLabel(use) : 'Tool'}</span>${detail}${raw}</div>`);
            const r = json?.result_id ? results.get(json.result_id) : null;
            if (r) out.push(resultCard(r));
            else if (json?.result_id && json.summary) out.push(`<div class="result-card"><div class="title"><strong>${esc(json.strategy_name ?? 'Strategy')} · ${esc(json.symbol)} ${esc(json.resolution)}</strong></div><a class="btn small" href="${resultUrl(json.result_id)}">View full results →</a></div>`);
        }
    }
    return out.join('');
}

function savedResults(): Map<string, BacktestResult> {
    const map = new Map<string, BacktestResult>();
    for (const r of listSavedResults()) {
        const raw = localStorage.getItem(`velachart.backtest.results.${r.id}`);
        if (raw) try { map.set(r.id, JSON.parse(raw)); } catch { /* skip */ }
    }
    return map;
}

function renderMessages() {
    if (!messages.length && !busy) {
        msgsEl.innerHTML = `<div class="empty"><h2>Backtest with AI</h2>
          <p>Attach your Pine Script from the left, or describe a strategy. Claude writes or fixes the strategy, runs it on real Delta Exchange India candles, and explains the results.</p>
          <div class="suggestions">${SUGGESTIONS.map((s) => `<button data-suggest="${esc(s)}">${esc(s)}</button>`).join('')}</div></div>`;
        return;
    }
    const results = savedResults();
    const html: string[] = [];
    for (const m of messages) {
        if (m.role === 'user') {
            if (Array.isArray(m.content) && m.content.every((b) => b.type === 'tool_result')) continue;
            const { text, scripts: names } = userText(m);
            html.push(`<div class="msg user"><div class="bubble">${esc(text || '(script attached)')}</div>${names.length ? `<div class="chips">${names.map((n) => `<span class="chip">📎 ${esc(n)}</span>`).join('')}</div>` : ''}</div>`);
        } else {
            html.push(`<div class="msg assistant">${renderAssistant(typeof m.content === 'string' ? [{ type: 'text', text: m.content }] : m.content, results)}</div>`);
        }
    }
    if (lastError) html.push(`<div class="error-box">${esc(lastError)}</div>`);
    if (busy) html.push(`<div class="msg assistant"><div class="thinking"><span class="spinner"></span><span>Working on it… backtests can take a minute, and the server may need up to a minute to wake up.</span></div></div>`);
    msgsEl.innerHTML = html.join('');
    msgsEl.scrollTop = msgsEl.scrollHeight;
}

msgsEl.addEventListener('click', (e) => {
    const s = (e.target as HTMLElement).closest<HTMLElement>('[data-suggest]')?.dataset.suggest;
    if (s) { input.value = s; autosize(); input.focus(); }
});

// ---------------- sending ----------------
function askAccessKey(): Promise<string | null> {
    return new Promise((resolve) => {
        const back = document.createElement('div');
        back.className = 'modal-backdrop';
        back.innerHTML = `<div class="modal small" role="dialog" aria-label="Access key"><div class="content">
            <strong>Chat access key</strong>
            <span style="color:var(--muted)">This server asks for an access key before it spends AI credits. It is the CHAT_ACCESS_KEY value set on ChartBE.</span>
            <input type="password" placeholder="Access key" autocomplete="off"></div>
            <footer><button class="btn" data-act="cancel">Cancel</button><button class="btn primary" data-act="ok">Save</button></footer></div>`;
        document.body.appendChild(back);
        const inp = back.querySelector('input')!;
        inp.focus();
        const done = (v: string | null) => { back.remove(); resolve(v); };
        back.addEventListener('click', (e) => {
            const act = (e.target as HTMLElement).dataset.act;
            if (act === 'cancel' || e.target === back) done(null);
            if (act === 'ok') done(inp.value.trim() || null);
        });
        inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') done(inp.value.trim() || null); if (e.key === 'Escape') done(null); });
    });
}

async function send(text: string) {
    if (busy) return;
    const picked = scripts.filter((s) => attached.has(s.id));
    if (!text.trim() && !picked.length) return;
    const body = (text.trim() || 'Backtest the attached script.') + picked.map((s) => `\n\n<script name="${s.name.replace(/"/g, "'")}">\n${s.source}\n</script>`).join('');
    messages.push({ role: 'user', content: [{ type: 'text', text: body }] });
    attached.clear();
    input.value = '';
    autosize();
    renderScripts();
    saveChat();
    await request();
}

async function request(): Promise<void> {
    busy = true;
    lastError = '';
    sendBtn.disabled = true;
    renderMessages();
    try {
        const res = await fetch(`${API_BASE}/ai/chat`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', ...(localStorage.getItem(ACCESS_KEY) ? { 'x-chat-key': localStorage.getItem(ACCESS_KEY)! } : {}) },
            body: JSON.stringify({ messages }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.status === 401 && data.code === 'access_key') {
            busy = false;
            const key = await askAccessKey();
            if (key) { localStorage.setItem(ACCESS_KEY, key); return request(); }
            throw new Error('An access key is needed to use the chat.');
        }
        if (!res.ok) throw new Error(data.error || `Server error ${res.status}`);
        for (const r of data.results as BacktestResult[]) saveResult(r);
        messages.push({ role: 'assistant', content: data.content });
        if (data.stop_reason === 'refusal') lastError = 'Claude declined to answer this request.';
        else if (data.stop_reason === 'max_tokens') lastError = 'The reply was cut off. Ask Claude to continue.';
        saveChat();
        renderRecent();
    } catch (e) {
        lastError = `${e instanceof Error ? e.message : String(e)}${e instanceof TypeError ? ` (could not reach ${API_BASE})` : ''}`;
        // Remove the unanswered user turn so the conversation stays valid; put the text back.
        const last = messages.at(-1);
        if (last?.role === 'user') {
            messages.pop();
            const { text } = userText(last);
            if (!input.value) input.value = text;
            for (const m of (typeof last.content === 'string' ? last.content : last.content.map((b) => b.text ?? '').join('')).matchAll(SCRIPT_RE)) {
                const s = scripts.find((x) => x.name.replace(/"/g, "'") === m[1]);
                if (s) attached.add(s.id);
            }
            renderScripts();
            saveChat();
        }
    } finally {
        busy = false;
        sendBtn.disabled = false;
        renderMessages();
    }
}

function autosize() {
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight, 220)}px`;
}
input.addEventListener('input', autosize);
input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(input.value); }
});

app.addEventListener('click', (e) => {
    const act = (e.target as HTMLElement).closest<HTMLElement>('[data-act]')?.dataset.act;
    if (act === 'send') send(input.value);
    if (act === 'add-script') openScriptEditor();
    if (act === 'toggle-scripts') $('.sidebar').classList.toggle('open');
    if (act === 'new-chat' && !busy) { messages = []; lastError = ''; saveChat(); renderMessages(); input.focus(); }
    if (act === 'import-pine') {
        const src = localStorage.getItem(PINE_EDITOR_KEY);
        if (!src?.trim()) return openScriptEditor();
        if (!scripts.some((s) => s.source === src)) scripts.unshift({ id: crypto.randomUUID(), name: scriptTitle(src) ?? 'Pine editor script', source: src });
        attached.add(scripts.find((s) => s.source === src)!.id);
        saveScripts();
        renderScripts();
    }
});

renderScripts();
renderRecent();
renderMessages();
input.focus();
