import type { LineSpec, Segment, TradeLinesSource } from './tradeLines';

/**
 * A tiny simulated broker for the POC page: one net position, any number of pending
 * limit/stop orders, and TP/SL brackets on both. It feeds the trading lines and logs
 * every change so drag behaviour can be checked.
 */

export type Side = 'buy' | 'sell';
export type OrderType = 'limit' | 'stop';

export interface Order {
    id: string;
    side: Side;
    type: OrderType;
    qty: number;
    price: number;
    tp: number | null;
    sl: number | null;
}

export interface Position {
    side: Side;
    qty: number;
    entry: number;
    tp: number | null;
    sl: number | null;
}

interface State {
    position: Position | null;
    orders: Order[];
    realized: number;
    nextId: number;
}

export type BrokerEvent = { type: string; message: string; tone?: 'good' | 'bad' | 'info' };

const COLORS = {
    long: '#26a69a',
    short: '#ef5350',
    buyOrder: '#2962ff',
    sellOrder: '#ff9800',
    tp: '#26a69a',
    sl: '#ef5350',
};

const dir = (side: Side) => (side === 'buy' ? 1 : -1);
const BRACKET_PCT = 0.01;

export class SimBroker implements TradeLinesSource {
    private s: State = { position: null, orders: [], realized: 0, nextId: 1 };
    last = 0;
    tick = 0.01;
    onEvent: (e: BrokerEvent) => void = () => {};
    onChange: () => void = () => {};

    get position(): Position | null {
        return this.s.position;
    }

    get orders(): readonly Order[] {
        return this.s.orders;
    }

    get realized(): number {
        return this.s.realized;
    }

    get unrealized(): number {
        const p = this.s.position;
        return p ? (this.last - p.entry) * p.qty * dir(p.side) : 0;
    }

    fmt(price: number): string {
        return price.toFixed(2);
    }

    roundPrice(price: number): number {
        const decimals = Math.max(0, -Math.floor(Math.log10(this.tick)));
        return Number((Math.round(price / this.tick) * this.tick).toFixed(decimals));
    }

    // ── actions from the side panel ───────────────────────────────────────────────────

    market(side: Side, qty: number): void {
        this.fill(side, qty, this.last, null, null, 'Market');
    }

    place(side: Side, type: OrderType, qty: number, price: number): void {
        const o: Order = { id: `o${this.s.nextId++}`, side, type, qty, price: this.roundPrice(price), tp: null, sl: null };
        this.s.orders.push(o);
        this.emit('order_placed', `${o.side.toUpperCase()} ${o.type.toUpperCase()} ${qty} @ ${this.fmt(o.price)} (${o.id})`, 'info');
    }

    reset(): void {
        this.s = { position: null, orders: [], realized: 0, nextId: 1 };
        this.emit('reset', 'Cleared position, orders and P&L', 'info');
    }

    // ── price feed ────────────────────────────────────────────────────────────────────

    onPrice(price: number): void {
        this.last = price;
        // Pending orders.
        for (const o of [...this.s.orders]) {
            const hit =
                o.type === 'limit' ? (o.side === 'buy' ? price <= o.price : price >= o.price) : o.side === 'buy' ? price >= o.price : price <= o.price;
            if (hit) {
                this.s.orders = this.s.orders.filter((x) => x !== o);
                this.emit('order_filled', `${o.id} ${o.side.toUpperCase()} ${o.type.toUpperCase()} filled @ ${this.fmt(o.price)}`, 'info');
                this.fill(o.side, o.qty, o.price, o.tp, o.sl, o.id);
            }
        }
        // Brackets.
        const p = this.s.position;
        if (p) {
            const d = dir(p.side);
            if (p.tp != null && (price - p.tp) * d >= 0) this.closePosition(p.tp, 'Take profit hit');
            else if (p.sl != null && (price - p.sl) * d <= 0) this.closePosition(p.sl, 'Stop loss hit');
        }
        this.onChange();
    }

    private fill(side: Side, qty: number, price: number, tp: number | null, sl: number | null, source: string): void {
        const p = this.s.position;
        if (!p) {
            this.s.position = { side, qty, entry: price, tp, sl };
            this.emit('position_opened', `${source}: ${side === 'buy' ? 'LONG' : 'SHORT'} ${qty} @ ${this.fmt(price)}`, 'info');
        } else if (p.side === side) {
            p.entry = (p.entry * p.qty + price * qty) / (p.qty + qty);
            p.qty += qty;
            if (tp != null) p.tp = tp;
            if (sl != null) p.sl = sl;
            this.emit('position_increased', `${source}: now ${p.qty} @ ${this.fmt(p.entry)}`, 'info');
        } else {
            const closed = Math.min(p.qty, qty);
            this.realize((price - p.entry) * closed * dir(p.side));
            if (qty < p.qty) {
                p.qty -= qty;
                this.emit('position_reduced', `${source}: reduced to ${p.qty}`, 'info');
            } else if (qty === p.qty) {
                this.s.position = null;
                this.emit('position_closed', `${source}: closed @ ${this.fmt(price)}`, 'info');
            } else {
                this.s.position = { side, qty: qty - p.qty, entry: price, tp, sl };
                this.emit('position_flipped', `${source}: flipped to ${side === 'buy' ? 'LONG' : 'SHORT'} ${qty - p.qty}`, 'info');
            }
        }
        this.onChange();
    }

    private closePosition(price: number, why: string): void {
        const p = this.s.position;
        if (!p) return;
        const pnl = (price - p.entry) * p.qty * dir(p.side);
        this.realize(pnl);
        this.s.position = null;
        this.emit('position_closed', `${why}: closed ${p.qty} @ ${this.fmt(price)} (${signed(pnl)})`, pnl >= 0 ? 'good' : 'bad');
    }

    private realize(pnl: number): void {
        this.s.realized += pnl;
    }

    private emit(type: string, message: string, tone?: BrokerEvent['tone']): void {
        this.onEvent({ type, message, tone });
        this.onChange();
    }

    // ── TradeLinesSource ──────────────────────────────────────────────────────────────

    /** Resolve a line id to the thing it edits. Ids: `pos`, `pos:tp`, `pos:sl`, `o3`, `o3:tp`, `o3:sl`. */
    private target(id: string): { parent: Position | Order; kind: 'main' | 'tp' | 'sl'; entry: number; side: Side } | null {
        const [base, kind] = id.split(':') as [string, 'tp' | 'sl' | undefined];
        const parent = base === 'pos' ? this.s.position : this.s.orders.find((o) => o.id === base);
        if (!parent) return null;
        const entry = 'entry' in parent ? parent.entry : parent.price;
        return { parent, kind: kind ?? 'main', entry, side: parent.side };
    }

    lines(): LineSpec[] {
        const out: LineSpec[] = [];
        const p = this.s.position;
        if (p) {
            const color = p.side === 'buy' ? COLORS.long : COLORS.short;
            const pnl = this.unrealized;
            out.push({
                id: 'pos',
                price: p.entry,
                color,
                dashed: false,
                draggable: false,
                axisText: this.fmt(p.entry),
                segments: [
                    { text: p.side === 'buy' ? 'LONG' : 'SHORT', style: 'fill', part: 'body' },
                    { text: signed(pnl), style: 'outline', color: pnl >= 0 ? COLORS.long : COLORS.short, part: 'body' },
                    { text: String(p.qty), style: 'outline', part: 'body' },
                    ...this.bracketButtons(p),
                    { text: '×', style: 'outline', part: 'close' },
                ],
            });
            out.push(...this.bracketLines('pos', p, p.entry, p.qty, false));
        }
        for (const o of this.s.orders) {
            const color = o.side === 'buy' ? COLORS.buyOrder : COLORS.sellOrder;
            out.push({
                id: o.id,
                price: o.price,
                color,
                dashed: true,
                draggable: true,
                axisText: this.fmt(o.price),
                segments: [
                    { text: `${o.side.toUpperCase()} ${o.type.toUpperCase()}`, style: 'fill', part: 'body' },
                    { text: String(o.qty), style: 'outline', part: 'body' },
                    ...this.bracketButtons(o),
                    { text: '×', style: 'outline', part: 'close' },
                ],
            });
            out.push(...this.bracketLines(o.id, o, o.price, o.qty, true));
        }
        return out;
    }

    private bracketButtons(x: Position | Order): Segment[] {
        const s: Segment[] = [];
        if (x.tp == null) s.push({ text: 'TP', style: 'outline', color: COLORS.tp, part: 'tp' });
        if (x.sl == null) s.push({ text: 'SL', style: 'outline', color: COLORS.sl, part: 'sl' });
        return s;
    }

    private bracketLines(id: string, x: Position | Order, entry: number, qty: number, faded: boolean): LineSpec[] {
        const out: LineSpec[] = [];
        for (const kind of ['tp', 'sl'] as const) {
            const price = x[kind];
            if (price == null) continue;
            const pnl = (price - entry) * qty * dir(x.side);
            const pct = ((price - entry) / entry) * 100 * dir(x.side);
            out.push({
                id: `${id}:${kind}`,
                price,
                color: COLORS[kind],
                dashed: true,
                draggable: true,
                faded,
                axisText: this.fmt(price),
                segments: [
                    { text: kind.toUpperCase(), style: 'fill', part: 'body' },
                    { text: `${signed(pnl)} (${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%)`, style: 'outline', part: 'body' },
                    { text: String(qty), style: 'outline', part: 'body' },
                    { text: '×', style: 'outline', part: 'close' },
                ],
            });
        }
        return out;
    }

    /** Keep a TP on the profit side and an SL on the loss side of the entry. */
    private clampBracket(kind: 'tp' | 'sl', side: Side, entry: number, price: number): number {
        const d = dir(side) * (kind === 'tp' ? 1 : -1);
        const min = entry + d * this.tick;
        return (price - min) * d < 0 ? this.roundPrice(min) : price;
    }

    move(id: string, price: number, final: boolean): void {
        const t = this.target(id);
        if (!t) return;
        price = Math.max(this.tick, price);
        let from: number;
        if (t.kind === 'main') {
            if ('entry' in t.parent) return; // the position itself does not move
            const o = t.parent;
            from = o.price;
            const delta = price - o.price;
            o.price = price;
            // Brackets of a pending order travel with it.
            if (o.tp != null) o.tp = this.roundPrice(o.tp + delta);
            if (o.sl != null) o.sl = this.roundPrice(o.sl + delta);
        } else {
            price = this.clampBracket(t.kind, t.side, t.entry, price);
            from = t.parent[t.kind]!;
            t.parent[t.kind] = price;
        }
        if (final) this.emit(`${t.kind === 'main' ? 'order' : t.kind}_moved`, `${id} moved to ${this.fmt(price)}`, 'info');
        else if (from !== price) this.onChange();
    }

    defaultBracketPrice(parentId: string, kind: 'tp' | 'sl'): number | null {
        const t = this.target(parentId);
        if (!t) return null;
        const d = dir(t.side) * (kind === 'tp' ? 1 : -1);
        return this.roundPrice(t.entry * (1 + d * BRACKET_PCT));
    }

    createBracket(parentId: string, kind: 'tp' | 'sl', price: number): string | null {
        const t = this.target(parentId);
        if (!t || t.kind !== 'main' || t.parent[kind] != null) return null;
        t.parent[kind] = this.clampBracket(kind, t.side, t.entry, price);
        this.emit(`${kind}_created`, `${parentId}:${kind} added @ ${this.fmt(t.parent[kind]!)}`, 'info');
        return `${parentId}:${kind}`;
    }

    close(id: string): void {
        const t = this.target(id);
        if (!t) return;
        if (t.kind !== 'main') {
            t.parent[t.kind] = null;
            this.emit(`${t.kind}_removed`, `${id} removed`, 'info');
        } else if ('entry' in t.parent) {
            this.closePosition(this.last, 'Closed at market');
        } else {
            this.s.orders = this.s.orders.filter((o) => o.id !== id);
            this.emit('order_cancelled', `${id} cancelled`, 'info');
        }
    }

    snapshot(): unknown {
        return structuredClone(this.s);
    }

    restore(snapshot: unknown): void {
        this.s = structuredClone(snapshot as State);
        this.emit('drag_cancelled', 'Drag cancelled (Esc), restored', 'info');
    }
}

function signed(n: number): string {
    return `${n >= 0 ? '+' : ''}${n.toFixed(2)}`;
}
