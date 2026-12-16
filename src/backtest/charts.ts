// Dependency-free SVG line/area charts with a crosshair tooltip, for the /result page.
import { esc } from './common';

export interface Marker { x: number; y: number; kind: 'long' | 'short' | 'exit'; label: string }
export interface LineOpts {
    height?: number;
    color: string;
    area?: 'below' | 'none';
    /** Horizontal reference line (e.g. initial capital, zero). */
    ref?: number;
    fmtY: (v: number) => string;
    fmtX: (t: number) => string;
    tipLabel: string;
    markers?: Marker[];
    yMaxZero?: boolean;
}

const NS = 'http://www.w3.org/2000/svg';
const PAD = { l: 64, r: 12, t: 10, b: 24 };

function niceTicks(min: number, max: number, count = 5): number[] {
    if (min === max) return [min];
    const span = max - min;
    const step0 = span / count;
    const mag = 10 ** Math.floor(Math.log10(step0));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= count) ?? 10 * mag;
    const out: number[] = [];
    for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) out.push(+v.toFixed(10));
    return out;
}

export function lineChart(host: HTMLElement, pts: { x: number; y: number }[], o: LineOpts): void {
    host.classList.add('chart');
    host.innerHTML = '';
    if (pts.length < 2) { host.textContent = 'Not enough data.'; return; }
    const W = Math.max(320, host.clientWidth || 800);
    const H = o.height ?? 260;
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    const x0 = xs[0]!, x1 = xs[xs.length - 1]!;
    let y0 = Math.min(...ys, o.ref ?? Infinity, ...(o.markers ?? []).map((m) => m.y));
    let y1 = Math.max(...ys, o.ref ?? -Infinity, ...(o.markers ?? []).map((m) => m.y));
    if (o.yMaxZero) y1 = 0;
    const padY = (y1 - y0) * 0.06 || Math.abs(y1) * 0.05 || 1;
    y0 -= padY; if (!o.yMaxZero) y1 += padY;
    const sx = (x: number) => PAD.l + ((x - x0) / (x1 - x0 || 1)) * (W - PAD.l - PAD.r);
    const sy = (y: number) => PAD.t + (1 - (y - y0) / (y1 - y0 || 1)) * (H - PAD.t - PAD.b);

    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.setAttribute('height', String(H));
    svg.setAttribute('role', 'img');
    const parts: string[] = [];
    // grid + y axis
    const yt = niceTicks(y0, y1, 5);
    parts.push('<g class="grid">', ...yt.map((v) => `<line x1="${PAD.l}" x2="${W - PAD.r}" y1="${sy(v)}" y2="${sy(v)}"/>`), '</g>');
    parts.push('<g class="axis">', ...yt.map((v) => `<text x="${PAD.l - 8}" y="${sy(v) + 4}" text-anchor="end">${esc(o.fmtY(v))}</text>`));
    const nx = Math.max(2, Math.floor((W - PAD.l - PAD.r) / 130));
    for (let i = 0; i <= nx; i++) {
        const t = x0 + ((x1 - x0) * i) / nx;
        parts.push(`<text x="${sx(t)}" y="${H - 6}" text-anchor="${i === 0 ? 'start' : i === nx ? 'end' : 'middle'}">${esc(o.fmtX(t))}</text>`);
    }
    parts.push('</g>');
    if (o.ref != null) parts.push(`<line x1="${PAD.l}" x2="${W - PAD.r}" y1="${sy(o.ref)}" y2="${sy(o.ref)}" stroke="#868993" stroke-dasharray="4 4" stroke-width="1"/>`);
    const path = pts.map((p, i) => `${i ? 'L' : 'M'}${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`).join('');
    if (o.area === 'below') {
        const base = o.yMaxZero ? sy(0) : H - PAD.b;
        const id = `g${Math.random().toString(36).slice(2)}`;
        parts.push(`<defs><linearGradient id="${id}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${o.color}" stop-opacity="${o.yMaxZero ? 0.05 : 0.28}"/><stop offset="1" stop-color="${o.color}" stop-opacity="${o.yMaxZero ? 0.3 : 0.02}"/></linearGradient></defs>`);
        parts.push(`<path d="${path}L${sx(x1)},${base}L${sx(x0)},${base}Z" fill="url(#${id})"/>`);
    }
    parts.push(`<path d="${path}" fill="none" stroke="${o.color}" stroke-width="2" stroke-linejoin="round"/>`);
    for (const m of o.markers ?? []) {
        const cx = sx(m.x), cy = sy(m.y);
        if (m.kind === 'exit') parts.push(`<circle cx="${cx}" cy="${cy}" r="4" fill="#0b0e14" stroke="#d1d4dc" stroke-width="1.5"/>`);
        else {
            const up = m.kind === 'long';
            const c = up ? '#22ab94' : '#f7525f';
            const d = up ? `M${cx},${cy + 3}l-5,9h10z` : `M${cx},${cy - 3}l-5,-9h10z`;
            parts.push(`<path d="${d}" fill="${c}" stroke="#0b0e14" stroke-width="2" paint-order="stroke"/>`);
        }
    }
    parts.push(`<line class="xhair" y1="${PAD.t}" y2="${H - PAD.b}" stroke="#868993" stroke-width="1" visibility="hidden"/><circle class="xdot" r="4" fill="${o.color}" stroke="#0b0e14" stroke-width="2" visibility="hidden"/>`);
    svg.innerHTML = parts.join('');
    host.appendChild(svg);

    const tip = document.createElement('div');
    tip.className = 'tip';
    host.appendChild(tip);
    const xhair = svg.querySelector<SVGLineElement>('.xhair')!;
    const xdot = svg.querySelector<SVGCircleElement>('.xdot')!;
    const markers = (o.markers ?? []).map((m) => ({ m, px: sx(m.x), py: sy(m.y) }));

    const hide = () => { tip.style.display = 'none'; xhair.setAttribute('visibility', 'hidden'); xdot.setAttribute('visibility', 'hidden'); };
    svg.addEventListener('pointerleave', hide);
    svg.addEventListener('pointermove', (e) => {
        const rect = svg.getBoundingClientRect();
        const scale = W / rect.width;
        const px = (e.clientX - rect.left) * scale, py = (e.clientY - rect.top) * scale;
        if (px < PAD.l || px > W - PAD.r) return hide();
        // nearest marker within 10px wins, else nearest point on the line
        const near = markers.find((k) => Math.abs(k.px - px) < 10 && Math.abs(k.py - py) < 14);
        let html: string, ax: number, ay: number;
        if (near) {
            ax = near.px; ay = near.py;
            html = `${esc(o.fmtX(near.m.x))}<br>${esc(near.m.label)}`;
        } else {
            const t = x0 + ((px - PAD.l) / (W - PAD.l - PAD.r)) * (x1 - x0);
            let lo = 0, hi = pts.length - 1;
            while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (pts[mid]!.x < t) lo = mid; else hi = mid; }
            const p = Math.abs(pts[lo]!.x - t) < Math.abs(pts[hi]!.x - t) ? pts[lo]! : pts[hi]!;
            ax = sx(p.x); ay = sy(p.y);
            html = `${esc(o.fmtX(p.x))}<br>${esc(o.tipLabel)} <b>${esc(o.fmtY(p.y))}</b>`;
        }
        xhair.setAttribute('x1', String(ax)); xhair.setAttribute('x2', String(ax)); xhair.setAttribute('visibility', 'visible');
        xdot.setAttribute('cx', String(ax)); xdot.setAttribute('cy', String(ay)); xdot.setAttribute('visibility', near ? 'hidden' : 'visible');
        tip.innerHTML = html;
        tip.style.display = 'block';
        const left = ax / scale + 12;
        tip.style.left = `${Math.min(left, rect.width - tip.offsetWidth - 4)}px`;
        tip.style.top = `${Math.max(0, ay / scale - tip.offsetHeight - 8)}px`;
    });
}
