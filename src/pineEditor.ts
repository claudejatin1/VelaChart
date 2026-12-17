import { registerIcon, registerWidgetAction } from '@luxalgo/vela/plugin';
import type { Vela } from '@luxalgo/vela';

const STORAGE_KEY = 'velachart.pine-editor.source';
const LIBRARY_KEY = 'velachart.pine-scripts';

/** A script the user added to the chart, kept in localStorage so it can be re-added later. */
interface SavedScript {
    id: string;
    name: string;
    source: string;
    savedAt: number;
}

function loadLibrary(): SavedScript[] {
    try {
        const list = JSON.parse(localStorage.getItem(LIBRARY_KEY) ?? '[]');
        return Array.isArray(list) ? list.filter((s) => s && typeof s.source === 'string') : [];
    } catch {
        return [];
    }
}

function storeLibrary(list: SavedScript[]): void {
    localStorage.setItem(LIBRARY_KEY, JSON.stringify(list));
}

/** Reads the title from indicator("…") / study("…") / strategy("…"). */
function scriptName(source: string): string {
    const m = /\b(?:indicator|study|strategy)\s*\(\s*(?:title\s*=\s*)?(["'])(.*?)\1/.exec(source);
    return m?.[2].trim() || 'Untitled script';
}

/** Saves a script, replacing an earlier one with the same name. Returns the saved entry. */
function saveScript(source: string): SavedScript {
    const name = scriptName(source);
    const list = loadLibrary();
    const existing = list.find((s) => s.name === name);
    const entry: SavedScript = {
        id: existing?.id ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
        name,
        source,
        savedAt: Date.now(),
    };
    storeLibrary([entry, ...list.filter((s) => s !== existing)]);
    return entry;
}

const EXAMPLE = `//@version=5
indicator("My EMA cross", overlay=true)
fastLen = input.int(9, "Fast length")
slowLen = input.int(21, "Slow length")
fast = ta.ema(close, fastLen)
slow = ta.ema(close, slowLen)
plot(fast, "Fast EMA", color.orange)
plot(slow, "Slow EMA", color.aqua)
plotshape(ta.crossover(fast, slow), "Bull cross", shape.triangleup, location.belowbar, color.green, size=size.small)
plotshape(ta.crossunder(fast, slow), "Bear cross", shape.triangledown, location.abovebar, color.red, size=size.small)
`;

const CSS = `
.pine-editor-backdrop { position: fixed; inset: 0; background: rgba(0,0,0,.45); z-index: 1000; display: flex; align-items: center; justify-content: center; }
.pine-editor { width: min(760px, 94vw); height: min(560px, 86vh); display: flex; flex-direction: column; background: #16181d; color: #d1d4dc; border: 1px solid #2a2e39; border-radius: 10px; box-shadow: 0 12px 40px rgba(0,0,0,.5); font: 13px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
.pine-editor header { display: flex; align-items: center; justify-content: space-between; padding: 12px 16px; border-bottom: 1px solid #2a2e39; font-weight: 600; font-size: 14px; }
.pine-editor header button { background: none; border: 0; color: #868993; font-size: 20px; cursor: pointer; line-height: 1; }
.pine-editor textarea { flex: 1; margin: 0; padding: 12px 16px; border: 0; resize: none; outline: none; background: #0f1115; color: #e0e3eb; font: 13px/1.5 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; tab-size: 4; }
.pine-editor footer { display: flex; align-items: center; gap: 8px; padding: 10px 16px; border-top: 1px solid #2a2e39; }
.pine-editor .status { flex: 1; color: #868993; white-space: pre-wrap; max-height: 4.2em; overflow: auto; }
.pine-editor .status.error { color: #f23645; }
.pine-editor .status.ok { color: #089981; }
.pine-editor footer button { padding: 6px 14px; border-radius: 6px; border: 1px solid #2a2e39; background: #2a2e39; color: #d1d4dc; cursor: pointer; font: inherit; }
.pine-editor footer button.primary { background: #2962ff; border-color: #2962ff; color: #fff; }
.pine-editor footer button:disabled { opacity: .5; cursor: default; }
.pine-library { width: min(520px, 94vw); height: auto; max-height: min(560px, 86vh); }
.pine-library ul { list-style: none; margin: 0; padding: 6px 0; overflow: auto; flex: 1; }
.pine-library li { display: flex; align-items: center; gap: 8px; padding: 8px 16px; }
.pine-library li:hover { background: #1e222d; }
.pine-library li .meta { flex: 1; min-width: 0; }
.pine-library li .name { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: #e0e3eb; }
.pine-library li .when { color: #868993; font-size: 12px; }
.pine-library li button { padding: 4px 10px; border-radius: 6px; border: 1px solid #2a2e39; background: #2a2e39; color: #d1d4dc; cursor: pointer; font: inherit; font-size: 12px; }
.pine-library li button.primary { background: #2962ff; border-color: #2962ff; color: #fff; }
.pine-library li button.danger:hover { background: #f23645; border-color: #f23645; color: #fff; }
.pine-library .empty { padding: 24px 16px; color: #868993; text-align: center; }
`;

registerIcon(
    'pine-code',
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M8 7l-5 5 5 5M16 7l5 5-5 5M13.5 5l-3 14"/></svg>',
);

registerIcon(
    'pine-saved',
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h12v18l-6-4-6 4z"/></svg>',
);

/** Adds "Pine Script" and "My scripts" buttons to the topbar that opens an editor for custom scripts. */
export function installPineEditor(): void {
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);

    registerWidgetAction({
        id: 'velachart.pine-editor',
        target: 'topbar',
        label: 'Pine Script',
        icon: 'pine-code',
        align: 'left',
        run: (ctx) => openEditor(ctx.chart),
    });

    registerWidgetAction({
        id: 'velachart.pine-library',
        target: 'topbar',
        label: 'My scripts',
        icon: 'pine-saved',
        align: 'left',
        run: (ctx) => openLibrary(ctx.chart),
    });
}

/** Adds a Pine script to the chart and reports the outcome. */
function runScript(
    chart: Vela,
    source: string,
    onDone: (error?: string) => void,
): void {
    try {
        const handle = chart.addIndicator(source, { language: 'pine' });
        handle.on('ready', () => onDone());
        handle.on('error', ({ error }: { error: unknown }) => {
            onDone(error instanceof Error ? error.message : String(error));
            handle.remove();
        });
    } catch (err) {
        onDone(err instanceof Error ? err.message : String(err));
    }
}

/** Lists saved scripts, with options to add one to the chart, edit it or delete it. */
function openLibrary(chart: Vela): void {
    if (document.querySelector('.pine-editor-backdrop')) return;

    const backdrop = document.createElement('div');
    backdrop.className = 'pine-editor-backdrop';
    backdrop.innerHTML = `
        <div class="pine-editor pine-library" role="dialog" aria-label="Saved Pine scripts">
            <header><span>My scripts</span><button type="button" aria-label="Close">×</button></header>
            <ul></ul>
            <footer>
                <div class="status">Scripts you add to the chart are saved in this browser.</div>
                <button type="button" data-act="new">New script</button>
            </footer>
        </div>`;
    document.body.appendChild(backdrop);

    const listEl = backdrop.querySelector('ul')!;
    const status = backdrop.querySelector<HTMLDivElement>('.status')!;
    const setStatus = (text: string, kind: '' | 'ok' | 'error' = '') => {
        status.textContent = text;
        status.className = `status ${kind}`;
    };
    const close = () => {
        backdrop.remove();
        document.removeEventListener('keydown', onKey, true);
    };
    const onKey = (e: KeyboardEvent) => {
        e.stopPropagation();
        if (e.key === 'Escape') close();
    };

    const render = () => {
        const list = loadLibrary();
        listEl.replaceChildren();
        if (!list.length) {
            const empty = document.createElement('li');
            empty.className = 'empty';
            empty.textContent = 'No saved scripts yet. Add a script from the Pine Script editor and it will show up here.';
            listEl.appendChild(empty);
            return;
        }
        for (const script of list) {
            const li = document.createElement('li');
            li.innerHTML = `
                <div class="meta"><div class="name"></div><div class="when"></div></div>
                <button type="button" class="primary" data-act="add">Add to chart</button>
                <button type="button" data-act="edit">Edit</button>
                <button type="button" class="danger" data-act="delete" aria-label="Delete">Delete</button>`;
            li.querySelector('.name')!.textContent = script.name;
            li.querySelector('.when')!.textContent = `Saved ${new Date(script.savedAt).toLocaleString()}`;
            const addBtn = li.querySelector<HTMLButtonElement>('[data-act="add"]')!;
            addBtn.addEventListener('click', () => {
                addBtn.disabled = true;
                setStatus(`Adding "${script.name}"…`);
                runScript(chart, script.source, (error) => {
                    addBtn.disabled = false;
                    if (error) setStatus(`Error: ${error}`, 'error');
                    else setStatus(`Added "${script.name}" to the chart.`, 'ok');
                });
            });
            li.querySelector('[data-act="edit"]')!.addEventListener('click', () => {
                close();
                openEditor(chart, script.source);
            });
            li.querySelector('[data-act="delete"]')!.addEventListener('click', () => {
                if (!confirm(`Delete "${script.name}" from your saved scripts?`)) return;
                storeLibrary(loadLibrary().filter((s) => s.id !== script.id));
                setStatus(`Deleted "${script.name}".`);
                render();
            });
            listEl.appendChild(li);
        }
    };

    backdrop.addEventListener('click', (e) => e.target === backdrop && close());
    backdrop.querySelector('header button')!.addEventListener('click', close);
    backdrop.querySelector('[data-act="new"]')!.addEventListener('click', () => {
        close();
        openEditor(chart);
    });
    document.addEventListener('keydown', onKey, true);
    render();
}

function openEditor(chart: Vela, initialSource?: string): void {
    if (document.querySelector('.pine-editor-backdrop')) return;

    const backdrop = document.createElement('div');
    backdrop.className = 'pine-editor-backdrop';
    backdrop.innerHTML = `
        <div class="pine-editor" role="dialog" aria-label="Pine Script editor">
            <header><span>Pine Script editor</span><button type="button" aria-label="Close">×</button></header>
            <textarea spellcheck="false" wrap="off"></textarea>
            <footer>
                <div class="status">Write or paste a Pine Script (v4, v5 or v6) indicator, then add it to the chart.</div>
                <button type="button" data-act="example">Load example</button>
                <button type="button" data-act="library">My scripts</button>
                <button type="button" class="primary" data-act="add">Add to chart</button>
            </footer>
        </div>`;
    document.body.appendChild(backdrop);

    const textarea = backdrop.querySelector('textarea')!;
    const status = backdrop.querySelector<HTMLDivElement>('.status')!;
    const addBtn = backdrop.querySelector<HTMLButtonElement>('[data-act="add"]')!;
    textarea.value = initialSource ?? localStorage.getItem(STORAGE_KEY) ?? EXAMPLE;

    const setStatus = (text: string, kind: '' | 'ok' | 'error' = '') => {
        status.textContent = text;
        status.className = `status ${kind}`;
    };
    const close = () => {
        localStorage.setItem(STORAGE_KEY, textarea.value);
        backdrop.remove();
        document.removeEventListener('keydown', onKey, true);
    };
    const onKey = (e: KeyboardEvent) => {
        // Keep chart shortcuts (symbol search on letters, etc.) from firing while typing.
        e.stopPropagation();
        if (e.key === 'Escape') close();
        else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) add();
        else if (e.key === 'Tab' && e.target === textarea) {
            e.preventDefault();
            textarea.setRangeText('    ', textarea.selectionStart, textarea.selectionEnd, 'end');
        }
    };

    const add = () => {
        const source = textarea.value.trim();
        if (!source) return setStatus('The script is empty.', 'error');
        localStorage.setItem(STORAGE_KEY, textarea.value);
        addBtn.disabled = true;
        setStatus('Compiling and running…');
        runScript(chart, source, (error) => {
            addBtn.disabled = false;
            if (error) return setStatus(`Error: ${error}`, 'error');
            const saved = saveScript(source);
            setStatus(`Added to the chart and saved as "${saved.name}" in My scripts.`, 'ok');
        });
    };

    backdrop.addEventListener('click', (e) => e.target === backdrop && close());
    backdrop.querySelector('header button')!.addEventListener('click', close);
    backdrop.querySelector('[data-act="example"]')!.addEventListener('click', () => {
        textarea.value = EXAMPLE;
        setStatus('Example loaded.');
    });
    backdrop.querySelector('[data-act="library"]')!.addEventListener('click', () => {
        close();
        openLibrary(chart);
    });
    addBtn.addEventListener('click', add);
    document.addEventListener('keydown', onKey, true);
    textarea.focus();
}
