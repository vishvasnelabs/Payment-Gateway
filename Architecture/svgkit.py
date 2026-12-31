"""Minimal SVG diagram toolkit for the Nelabs payment architecture document."""
import os, html

W, H = 1000, 560
NAVY = "#0B1F3A"; BLUE = "#0066FF"; PALE = "#E8F2FB"; LINE = "#9AA7BA"
GREY = "#6B7280"; INK = "#111827"; WARN = "#B45309"; OK = "#047857"; RED = "#B91C1C"
FONT = "Helvetica Neue, Helvetica, Arial, sans-serif"

def esc(s): return html.escape(s, quote=True)

def svg(w, h, body, title=""):
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="100%" role="img" aria-label="{esc(title)}">
<defs>
  <marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
    <path d="M 0 0 L 10 5 L 0 10 z" fill="{NAVY}"/>
  </marker>
  <marker id="arw" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
    <path d="M 0 0 L 10 5 L 0 10 z" fill="{WARN}"/>
  </marker>
  <marker id="arg" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
    <path d="M 0 0 L 10 5 L 0 10 z" fill="{OK}"/>
  </marker>
</defs>
<rect width="{w}" height="{h}" fill="#ffffff"/>
{body}
</svg>'''

def box(x, y, w, h, lines, fill="#FFFFFF", stroke=LINE, rx=6, size=14, bold_first=True, dash=None, color=INK):
    if isinstance(lines, str): lines = [lines]
    d = f' stroke-dasharray="{dash}"' if dash else ""
    out = [f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{rx}" fill="{fill}" stroke="{stroke}" stroke-width="1.2"{d}/>']
    n = len(lines)
    lh = size + 4
    y0 = y + h/2 - (n - 1) * lh / 2 + size * 0.35
    for i, ln in enumerate(lines):
        weight = "700" if (i == 0 and bold_first) else "400"
        fs = size if i == 0 else size - 1.6
        col = color if i == 0 else GREY
        out.append(f'<text x="{x + w/2}" y="{y0 + i*lh}" text-anchor="middle" font-family="{FONT}" font-size="{fs}" font-weight="{weight}" fill="{col}">{esc(ln)}</text>')
    return "\n".join(out)

def zone(x, y, w, h, label, dash="5 4", color=LINE, fs=11.5):
    return (f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="10" fill="none" stroke="{color}" stroke-width="1.1" stroke-dasharray="{dash}"/>'
            f'<text x="{x + 10}" y="{y + 15}" font-family="{FONT}" font-size="{fs}" font-weight="700" fill="{color}" letter-spacing="0.6">{esc(label.upper())}</text>')

def text(x, y, s, size=12, anchor="start", weight="400", color=GREY, style=""):
    return f'<text x="{x}" y="{y}" text-anchor="{anchor}" font-family="{FONT}" font-size="{size}" font-weight="{weight}" fill="{color}" {style}>{esc(s)}</text>'

def arrow(x1, y1, x2, y2, label=None, dash=None, marker="ar", color=NAVY, lpos=0.5, ldy=-6):
    d = f' stroke-dasharray="{dash}"' if dash else ""
    out = [f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" stroke="{color}" stroke-width="1.3" marker-end="url(#{marker})"{d}/>']
    if label:
        lx = x1 + (x2 - x1) * lpos
        ly = y1 + (y2 - y1) * lpos + ldy
        out.append(text(lx, ly, label, 12, "middle", "400", "#4B5563"))
    return "\n".join(out)

def path(d, label=None, lx=0, ly=0, marker="ar", dash=None):
    dd = f' stroke-dasharray="{dash}"' if dash else ""
    out = [f'<path d="{d}" fill="none" stroke="{NAVY}" stroke-width="1.3" marker-end="url(#{marker})"{dd}/>']
    if label: out.append(text(lx, ly, label, 12, "middle", "400", "#4B5563"))
    return "\n".join(out)

def grid_rows(rows, x0=60, y0=70, box_w=190, box_h=54, gap_x=26, gap_y=64, fill="#FFFFFF"):
    """rows: list of rows; each row is list of (label_lines). Returns (svg_body, positions)."""
    out, pos = [], {}
    y = y0
    for ri, row in enumerate(rows):
        n = len(row)
        total = n * box_w + (n - 1) * gap_x
        x = x0 + max(0, (880 - total) / 2)
        for ni, item in enumerate(row):
            key, lines = item if isinstance(item, tuple) else (item, item)
            out.append(box(x, y, box_w, box_h, lines, fill=fill))
            pos[key] = (x, y, box_w, box_h)
            x += box_w + gap_x
        y += box_h + gap_y
    return "\n".join(out), pos

def seq_diagram(actors, messages, w=980, top=60, note=None):
    """actors: list of labels; messages: list of (from_idx, to_idx, text, dashed_bool)."""
    n = len(actors); col = (w - 120) / max(1, n - 1)
    xs = [60 + i * col for i in range(n)]
    out = []
    for i, a in enumerate(actors):
        out.append(box(xs[i] - 78, top, 156, 40, a, fill=PALE, stroke=BLUE, size=10.8))
        out.append(f'<line x1="{xs[i]}" y1="{top+40}" x2="{xs[i]}" y2="{top + 80 + len(messages)*26}" stroke="{LINE}" stroke-width="1" stroke-dasharray="4 4"/>')
    y = top + 74
    for (f, t, label, dashed) in messages:
        if f == t:
            out.append(f'<path d="M {xs[f]} {y} h 40 v 14 h -40" fill="none" stroke="{NAVY}" stroke-width="1.2" marker-end="url(#ar)"/>')
            out.append(text(xs[f] + 46, y + 4, label, 9))
        else:
            d = "5 4" if dashed else None
            out.append(arrow(xs[f], y, xs[t], y, label, dash=d, ldy=-5))
        y += 26
    return "\n".join(out), y + 20


def legend(x, y, items=(("solid", "request / call"), ("dashed", "event / async"))):
    out = [f'<rect x="{x}" y="{y-11}" width="176" height="{18*len(items)+8}" rx="4" fill="#FFFFFF" stroke="{LINE}" stroke-width="0.8"/>']
    yy = y + 2
    for kind, label in items:
        if kind == "solid":
            out.append(f'<line x1="{x+8}" y1="{yy}" x2="{x+34}" y2="{yy}" stroke="{NAVY}" stroke-width="1.3" marker-end="url(#ar)"/>')
        else:
            out.append(f'<line x1="{x+8}" y1="{yy}" x2="{x+34}" y2="{yy}" stroke="{NAVY}" stroke-width="1.3" stroke-dasharray="5 4" marker-end="url(#ar)"/>')
        out.append(text(x+42, yy+3.5, label, 10.5, "start", "400", GREY))
        yy += 18
    return "\n".join(out)
