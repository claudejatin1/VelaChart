// Small, safe Markdown renderer for chat replies: everything is HTML-escaped first.
import { esc } from './common';

function inline(s: string): string {
    const codes: string[] = [];
    s = s.replace(/`([^`]+)`/g, (_, c) => `\u0000${codes.push(c) - 1}\u0000`);
    s = esc(s)
        .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
        .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>')
        .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
    return s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${esc(codes[+i])}</code>`);
}

const isTableSep = (l: string) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l);
const cells = (l: string) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());

export function renderMarkdown(src: string): string {
    const lines = src.replace(/\r\n/g, '\n').split('\n');
    const out: string[] = [];
    let i = 0;
    while (i < lines.length) {
        const line = lines[i]!;
        const fence = /^```(\w*)/.exec(line);
        if (fence) {
            const body: string[] = [];
            i++;
            while (i < lines.length && !/^```/.test(lines[i]!)) body.push(lines[i++]!);
            i++;
            out.push(`<pre><code>${esc(body.join('\n'))}</code></pre>`);
            continue;
        }
        if (/^\s*$/.test(line)) { i++; continue; }
        const h = /^(#{1,4})\s+(.*)$/.exec(line);
        if (h) { out.push(`<h${h[1]!.length + 2}>${inline(h[2]!)}</h${h[1]!.length + 2}>`); i++; continue; }
        if (line.includes('|') && i + 1 < lines.length && isTableSep(lines[i + 1]!)) {
            const head = cells(line);
            i += 2;
            const rows: string[][] = [];
            while (i < lines.length && lines[i]!.includes('|') && lines[i]!.trim()) rows.push(cells(lines[i++]!));
            out.push(`<div class="md-table"><table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
            continue;
        }
        const li = /^\s*([-*]|\d+\.)\s+/;
        if (li.test(line)) {
            const ordered = /^\s*\d+\./.test(line);
            const items: string[] = [];
            while (i < lines.length && li.test(lines[i]!)) items.push(lines[i++]!.replace(li, ''));
            out.push(`<${ordered ? 'ol' : 'ul'}>${items.map((t) => `<li>${inline(t)}</li>`).join('')}</${ordered ? 'ol' : 'ul'}>`);
            continue;
        }
        if (/^>\s?/.test(line)) {
            const q: string[] = [];
            while (i < lines.length && /^>\s?/.test(lines[i]!)) q.push(lines[i++]!.replace(/^>\s?/, ''));
            out.push(`<blockquote>${inline(q.join(' '))}</blockquote>`);
            continue;
        }
        const para: string[] = [];
        while (i < lines.length && lines[i]!.trim() && !/^(```|#{1,4}\s|\s*([-*]|\d+\.)\s|>)/.test(lines[i]!) && !(lines[i]!.includes('|') && i + 1 < lines.length && isTableSep(lines[i + 1]!))) para.push(lines[i++]!);
        out.push(`<p>${para.map(inline).join('<br>')}</p>`);
    }
    return out.join('');
}
