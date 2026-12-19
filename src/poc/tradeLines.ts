import { registerRendererLayer, type RendererLayerArgs } from '@luxalgo/vela/plugin';
import type { Vela } from '@luxalgo/vela';

/**
 * TradingView-style trading lines (position, order, TP/SL) drawn on a Vela SDK renderer
 * layer, with mouse dragging handled by this module. The lines themselves come from a
 * {@link TradeLinesSource} (the simulated broker on the POC page); this file only
 * paints them and turns pointer gestures into source calls.
 */

export const LAYER_ID = 'velachart-trade-lines';

export type LinePart = 'body' | 'tp' | 'sl' | 'close';

export interface Segment {
    text: string;
    /** `fill`: solid box in the line color; `outline`: dark box with a colored border. */
    style: 'fill' | 'outline';
    /** Text color override (e.g. P&L green/red). */
    color?: string;
    /** Which gesture a press on this segment starts. */
    part: LinePart;
}

export interface LineSpec {
    id: string;
    price: number;
    color: string;
    dashed: boolean;
    /** Body (line + label) can be dragged up and down. */
    draggable: boolean;
    segments: Segment[];
    /** Text of the price-axis tag. */
    axisText: string;
    /** Draw with less weight (e.g. bracket of a pending order). */
    faded?: boolean;
}

export interface TradeLinesSource {
    lines(): LineSpec[];
    /** Live move while dragging (`final` false) and the committed move on release (`final` true). */
    move(id: string, price: number, final: boolean): void;
    /** Start a TP/SL for `parentId` at `price`; returns the new line's id, or null if refused. */
    createBracket(parentId: string, kind: 'tp' | 'sl', price: number): string | null;
    /** A default price for a new TP/SL when it is clicked rather than dragged out. */
    defaultBracketPrice(parentId: string, kind: 'tp' | 'sl'): number | null;
    close(id: string): void;
    /** Escape during a drag: put everything back as it was. */
    snapshot(): unknown;
    restore(snapshot: unknown): void;
    /** Round a price to the instrument's tick. */
    roundPrice(price: number): number;
}

interface HitBox {
    id: string;
    part: LinePart;
    x: number;
    y: number;
    w: number;
    h: number;
}

interface AxisTag {
    text: string;
    color: string;
    y: number;
}

interface Geometry {
    args: RendererLayerArgs;
    canvas: HTMLCanvasElement;
}

interface Drag {
    id: string;
    pointerId: number;
    startY: number;
    startPrice: number;
    /** `relative`: keep the grab offset (moving an existing line); `absolute`: line follows the pointer (a new TP/SL). */
    mode: 'relative' | 'absolute';
    moved: boolean;
    snapshot: unknown;
    created: boolean;
}

const LABEL_H = 20;
const FONT = '600 11px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
const LINE_HIT = 5;
const DRAG_THRESHOLD = 3;

let active: TradeLinesController | null = null;

registerRendererLayer({
    id: LAYER_ID,
    placement: 'top',
    repaintOnCursor: true,
    create: () => {
        let canvas: HTMLCanvasElement | null = null;
        return {
            mount(c) {
                canvas = c;
            },
            render(args) {
                if (!canvas) return;
                if (active) active.paint(canvas, args);
                else canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
            },
        };
    },
});

export class TradeLinesController {
    private geo: Geometry | null = null;
    private hits: HitBox[] = [];
    private drag: Drag | null = null;
    private hover: HitBox | null = null;
    private version = 0;
    private tagRoot: HTMLDivElement | null = null;
    private readonly cleanup: Array<() => void> = [];

    constructor(
        private readonly chart: Vela,
        private readonly host: HTMLElement,
        private readonly source: TradeLinesSource,
    ) {
        active = this;
        const on = <K extends keyof WindowEventMap>(type: K, fn: (e: WindowEventMap[K]) => void) => {
            window.addEventListener(type, fn as EventListener, { capture: true, passive: false });
            this.cleanup.push(() => window.removeEventListener(type, fn as EventListener, { capture: true }));
        };
        on('pointerdown', (e) => this.onDown(e));
        on('pointermove', (e) => this.onMove(e));
        on('pointerup', (e) => this.onUp(e));
        on('pointercancel', (e) => this.onUp(e, true));
        on('keydown', (e) => {
            if (e.key === 'Escape' && this.drag) {
                e.stopPropagation();
                this.cancelDrag();
            }
        });
        // Swallow the mouse/touch events that follow a press we handled, so Vela does not pan.
        const swallow = (e: Event) => {
            if (this.drag) {
                e.stopPropagation();
                e.preventDefault();
            }
        };
        on('mousedown', swallow);
        on('touchstart', swallow);
        on('wheel', (e) => {
            if (this.drag) e.stopPropagation();
        });
    }

    /** Repaint after the source's state changed. */
    invalidate(): void {
        this.chart.renderer.setLayerData(LAYER_ID, ++this.version);
    }

    get dragging(): string | null {
        return this.drag?.id ?? null;
    }

    destroy(): void {
        for (const c of this.cleanup) c();
        this.tagRoot?.remove();
        if (active === this) active = null;
        this.invalidate();
    }

    // ── painting ────────────────────────────────────────────────────────────────────

    paint(canvas: HTMLCanvasElement, args: RendererLayerArgs): void {
        this.geo = { args, canvas };
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        const dpr = args.coords.dpr || 1;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.font = FONT;
        ctx.textBaseline = 'middle';

        const width = args.coords.width;
        const { top, height } = args.bounds;
        const hits: HitBox[] = [];
        const tags: AxisTag[] = [];
        const lines = this.source.lines();
        // Paint the dragged line last so it sits on top.
        lines.sort((a, b) => Number(a.id === this.drag?.id) - Number(b.id === this.drag?.id));

        for (const line of lines) {
            const yRaw = args.coords.priceToY(line.price, args.scale, args.bounds);
            const offscreen = yRaw < top || yRaw > top + height;
            const y = Math.round(Math.min(top + height - 1, Math.max(top + 1, yRaw))) + 0.5;
            const isDrag = this.drag?.id === line.id;
            const isHover = this.hover?.id === line.id;
            const alpha = line.faded && !isDrag && !isHover ? 0.75 : 1;
            ctx.globalAlpha = alpha;

            // The line itself (pinned to the edge, dotted, when the price is off screen).
            ctx.strokeStyle = line.color;
            ctx.lineWidth = isDrag || isHover ? 2 : 1;
            ctx.setLineDash(offscreen ? [2, 3] : line.dashed ? [6, 4] : []);
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(width, y);
            ctx.stroke();
            ctx.setLineDash([]);

            tags.push({ text: line.axisText, color: line.color, y });

            // Label segments, right-aligned a little left of the price axis.
            const widths = line.segments.map((s) => Math.ceil(ctx.measureText(s.text).width) + (s.text.length <= 2 ? 12 : 14));
            const total = widths.reduce((a, b) => a + b, 0);
            let x = Math.max(8, width - 60 - total);
            const boxY = y - LABEL_H / 2;
            line.segments.forEach((seg, i) => {
                const w = widths[i]!;
                roundRect(ctx, x, boxY, w, LABEL_H, i === 0 ? [3, 0, 0, 3] : i === line.segments.length - 1 ? [0, 3, 3, 0] : 0);
                const hot = this.hover && this.hover.id === line.id && this.hover.part === seg.part && seg.part !== 'body';
                if (seg.style === 'fill') {
                    ctx.fillStyle = line.color;
                    ctx.fill();
                } else {
                    ctx.fillStyle = hot ? '#2a2f3a' : '#161a22';
                    ctx.fill();
                    ctx.strokeStyle = line.color;
                    ctx.lineWidth = 1;
                    ctx.stroke();
                }
                ctx.fillStyle = seg.color ?? (seg.style === 'fill' ? '#fff' : line.color);
                ctx.textAlign = 'center';
                ctx.fillText(seg.text, x + w / 2, y);
                hits.push({ id: line.id, part: seg.part, x, y: boxY, w, h: LABEL_H });
                x += w;
            });
            if (line.draggable) hits.push({ id: line.id, part: 'body', x: 0, y: y - LINE_HIT, w: width, h: LINE_HIT * 2 });
            ctx.globalAlpha = 1;
        }
        this.paintAxisTags(canvas, width, tags);
        // Later (topmost) lines win hit tests: reverse so they come first; labels before line bodies.
        this.hits = hits.reverse().sort((a, b) => Number(a.w === width) - Number(b.w === width));
    }

    /**
     * Price tags go on the price axis. The axis canvas is stacked above this layer, so
     * they are small DOM elements laid over it instead.
     */
    private paintAxisTags(canvas: HTMLCanvasElement, plotWidth: number, tags: AxisTag[]): void {
        if (!this.tagRoot) {
            this.tagRoot = document.createElement('div');
            this.tagRoot.className = 'tl-axis-tags';
            Object.assign(this.tagRoot.style, { position: 'absolute', inset: '0', pointerEvents: 'none', zIndex: '5', overflow: 'hidden' });
            this.host.appendChild(this.tagRoot);
            if (getComputedStyle(this.host).position === 'static') this.host.style.position = 'relative';
        }
        const hostRect = this.host.getBoundingClientRect();
        const r = canvas.getBoundingClientRect();
        const left = r.left - hostRect.left + plotWidth; // the axis starts where the plot ends
        const top = r.top - hostRect.top;
        const root = this.tagRoot;
        while (root.childElementCount > tags.length) root.lastElementChild!.remove();
        while (root.childElementCount < tags.length) {
            const el = document.createElement('div');
            Object.assign(el.style, {
                position: 'absolute',
                height: `${LABEL_H - 2}px`,
                lineHeight: `${LABEL_H - 2}px`,
                padding: '0 6px',
                borderRadius: '2px',
                color: '#fff',
                font: FONT,
                fontVariantNumeric: 'tabular-nums',
                transform: 'translateY(-50%)',
            });
            root.appendChild(el);
        }
        tags.forEach((t, i) => {
            const el = root.children[i] as HTMLElement;
            el.textContent = t.text;
            el.style.background = t.color;
            el.style.left = `${left + 1}px`;
            el.style.top = `${top + t.y}px`;
        });
    }

    // ── pointer handling ────────────────────────────────────────────────────────────

    private local(e: PointerEvent): { x: number; y: number } | null {
        if (!this.geo) return null;
        const r = this.geo.canvas.getBoundingClientRect();
        const x = e.clientX - r.left;
        const y = e.clientY - r.top;
        if (x < 0 || y < 0 || x > r.width || y > r.height) return null;
        return { x, y };
    }

    private hitTest(p: { x: number; y: number }): HitBox | null {
        return this.hits.find((h) => p.x >= h.x && p.x <= h.x + h.w && p.y >= h.y && p.y <= h.y + h.h) ?? null;
    }

    private priceAt(y: number): number {
        const { args } = this.geo!;
        return args.coords.yToPrice(y, args.scale, args.bounds);
    }

    private onDown(e: PointerEvent): void {
        if (e.button !== 0 || this.drag) return;
        const p = this.local(e);
        if (!p) return;
        const hit = this.hitTest(p);
        if (!hit) return;
        e.stopPropagation();
        e.preventDefault();

        if (hit.part === 'close') {
            this.source.close(hit.id);
            this.hover = null;
            this.invalidate();
            return;
        }
        const snapshot = this.source.snapshot();
        if (hit.part === 'tp' || hit.part === 'sl') {
            const start = this.source.defaultBracketPrice(hit.id, hit.part);
            const id = start == null ? null : this.source.createBracket(hit.id, hit.part, start);
            if (!id || start == null) return;
            this.drag = { id, pointerId: e.pointerId, startY: p.y, startPrice: start, mode: 'absolute', moved: false, snapshot, created: true };
        } else {
            const line = this.source.lines().find((l) => l.id === hit.id);
            if (!line?.draggable) return;
            this.drag = { id: hit.id, pointerId: e.pointerId, startY: p.y, startPrice: line.price, mode: 'relative', moved: false, snapshot, created: false };
        }
        this.setCursor('grabbing');
        this.invalidate();
    }

    private onMove(e: PointerEvent): void {
        const d = this.drag;
        if (d && e.pointerId === d.pointerId && this.geo) {
            e.stopPropagation();
            const r = this.geo.canvas.getBoundingClientRect();
            const y = e.clientY - r.top;
            if (!d.moved && Math.abs(y - d.startY) < DRAG_THRESHOLD) return;
            d.moved = true;
            const price = d.mode === 'absolute' ? this.priceAt(y) : d.startPrice + (this.priceAt(y) - this.priceAt(d.startY));
            this.source.move(d.id, this.source.roundPrice(price), false);
            this.invalidate();
            return;
        }
        if (d) return;
        const p = this.local(e);
        const hit = p ? this.hitTest(p) : null;
        if (hit?.id !== this.hover?.id || hit?.part !== this.hover?.part) {
            this.hover = hit;
            this.invalidate();
        }
        this.setCursor(!hit ? null : hit.part === 'body' ? 'ns-resize' : 'pointer');
    }

    private onUp(e: PointerEvent, cancelled = false): void {
        const d = this.drag;
        if (!d || e.pointerId !== d.pointerId) return;
        e.stopPropagation();
        if (cancelled) return this.cancelDrag();
        this.drag = null;
        this.setCursor(null);
        const line = this.source.lines().find((l) => l.id === d.id);
        // A click on a TP/SL button places it at its default distance; a click on a line changes nothing.
        if (line && (d.moved || d.created)) this.source.move(d.id, line.price, true);
        this.invalidate();
    }

    private cancelDrag(): void {
        if (!this.drag) return;
        this.source.restore(this.drag.snapshot);
        this.drag = null;
        this.setCursor(null);
        this.invalidate();
    }

    private setCursor(cursor: string | null): void {
        this.host.classList.toggle('tl-cursor', cursor != null);
        if (cursor) this.host.style.setProperty('--tl-cursor', cursor);
    }
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number | number[]): void {
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, r);
    else ctx.rect(x, y, w, h);
}
