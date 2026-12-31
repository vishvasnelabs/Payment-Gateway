"""SVG page kit for the Nelabs payment-platform visual architecture deck."""
W, H = 1600, 1000
INK, BODY, MUTE = "#111827", "#374151", "#6B7280"
RULE = "#E5E7EB"
BLUE = ("#EAF1FB", "#3B6FB6")
PURPLE = ("#F2EEFC", "#6D5BD0")
GREEN = ("#E8F5EE", "#2F855A")
AMBER = ("#FDF3E4", "#B7791F")
RED = ("#FDECEC", "#C0392B")
GREY = ("#F5F6F8", "#6B7280")
TEAL = ("#E7F3F3", "#2C7A7B")
WHITE = ("#FFFFFF", "#D1D5DB")

def esc(s):
    return str(s).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")

def tw(s, size):
    return len(str(s)) * size * 0.545

def wrap(text, width, size):
    words, lines, cur = str(text).split(), [], ""
    for word in words:
        trial = (cur + " " + word).strip()
        if tw(trial, size) <= width or not cur:
            cur = trial
        else:
            lines.append(cur); cur = word
    if cur: lines.append(cur)
    return lines

class Page:
    def __init__(self, num, section, title, rule):
        self.num, self.section, self.title, self.rule = num, section, title, rule
        self.o = []
        self.boxes = {}
        self.total = 20

    def add(self, s): self.o.append(s)

    def header(self):
        self.add(f'<rect width="{W}" height="{H}" fill="#FFFFFF"/>')
        self.add(f'<text x="48" y="52" font-family="Helvetica,Arial" font-size="11" font-weight="700" fill="{MUTE}" letter-spacing="2.2">DIAGRAM {self.num:02d} · {esc(self.section).upper()}</text>')
        self.add(f'<text x="48" y="88" font-family="Helvetica,Arial" font-size="29" font-weight="800" fill="{INK}">{esc(self.title)}</text>')
        for i, line in enumerate(wrap(self.rule, 1180, 13)):
            self.add(f'<text x="48" y="{112 + i*18}" font-family="Helvetica,Arial" font-size="13" fill="{BODY}">{esc(line)}</text>')
        self.add(f'<line x1="48" y1="146" x2="{W-48}" y2="146" stroke="{RULE}" stroke-width="1"/>')

    def footer(self, label="Nelabs · Payments Platform · Visual architecture · v1.2 · December 2026"):
        self.add(f'<line x1="48" y1="946" x2="{W-48}" y2="946" stroke="{RULE}" stroke-width="1"/>')
        self.add(f'<text x="48" y="968" font-family="Helvetica,Arial" font-size="10.5" fill="{MUTE}">{esc(label)}</text>')
        self.add(f'<text x="{W-48}" y="968" text-anchor="end" font-family="Helvetica,Arial" font-size="10.5" font-weight="700" fill="{MUTE}">{self.num:02d} / {self.total}</text>')

    def zone(self, x, y, w, h, label, color=BLUE, tag=None, dash=False, fill_op=1.0):
        f, s = color
        d = ' stroke-dasharray="6 4"' if dash else ""
        self.add(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="9" fill="{f}" fill-opacity="{fill_op}" stroke="{s}" stroke-width="1.4"{d}/>')
        self.add(f'<text x="{x+14}" y="{y+21}" font-family="Helvetica,Arial" font-size="10.5" font-weight="700" fill="{s}" letter-spacing="1.4">{esc(label).upper()}</text>')
        if tag:
            self.add(f'<text x="{x+w-14}" y="{y+21}" text-anchor="end" font-family="Helvetica,Arial" font-size="10" font-style="italic" fill="{s}" opacity="0.85">{esc(tag)}</text>')

    def box(self, x, y, w, h, name, sub="", color=BLUE, dash=False, size=12.5, icon=None, bid=None):
        f, s = color
        if bid: self.boxes[bid] = (x, y, w, h)
        d = ' stroke-dasharray="5 4"' if dash else ""
        self.add(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="5" fill="#FFFFFF" stroke="{s}" stroke-width="1.2"{d}/>')
        cy = y + h/2
        if sub:
            self.add(f'<text x="{x+w/2}" y="{cy-2}" text-anchor="middle" font-family="Helvetica,Arial" font-size="{size}" font-weight="700" fill="{INK}">{esc(name)}</text>')
            for i, line in enumerate(wrap(sub, w-16, size-2.2)):
                self.add(f'<text x="{x+w/2}" y="{cy+13+i*12}" text-anchor="middle" font-family="Helvetica,Arial" font-size="{size-2.2}" fill="{MUTE}">{esc(line)}</text>')
        else:
            for i, line in enumerate(wrap(name, w-14, size)):
                self.add(f'<text x="{x+w/2}" y="{cy+4+i*14 - (len(wrap(name,w-14,size))-1)*7}" text-anchor="middle" font-family="Helvetica,Arial" font-size="{size}" font-weight="700" fill="{INK}">{esc(line)}</text>')

    def store(self, x, y, w, h, name, sub="", color=GREEN):
        f, s = color
        self.add(f'<path d="M {x} {y+10} a {w/2} 10 0 0 0 {w} 0 v {h-20} a {w/2} 10 0 0 1 -{w} 0 z" fill="#FFFFFF" stroke="{s}" stroke-width="1.2"/>')
        self.add(f'<ellipse cx="{x+w/2}" cy="{y+10}" rx="{w/2}" ry="10" fill="{f}" stroke="{s}" stroke-width="1.2"/>')
        self.add(f'<text x="{x+w/2}" y="{y+h/2+2}" text-anchor="middle" font-family="Helvetica,Arial" font-size="12" font-weight="700" fill="{INK}">{esc(name)}</text>')
        if sub:
            self.add(f'<text x="{x+w/2}" y="{y+h/2+17}" text-anchor="middle" font-family="Helvetica,Arial" font-size="10" fill="{MUTE}">{esc(sub)}</text>')

    def pill(self, x, y, text, color=GREEN, size=9.5):
        f, s = color
        w = tw(text, size) + 18
        self.add(f'<rect x="{x}" y="{y}" width="{w}" height="18" rx="9" fill="{f}" stroke="{s}" stroke-width="1"/>')
        self.add(f'<text x="{x+w/2}" y="{y+12.5}" text-anchor="middle" font-family="Helvetica,Arial" font-size="{size}" font-weight="700" fill="{s}">{esc(text)}</text>')
        return w


    def badge(self, x, y, n, color="#3B6FB6", r=10, size=9):
        self.add(f'<circle cx="{x}" cy="{y}" r="{r}" fill="{color}"/>')
        self.add(f'<text x="{x}" y="{y+3.2}" text-anchor="middle" font-family="Helvetica,Arial" font-size="{size}" font-weight="700" fill="#FFFFFF">{n}</text>')

    def step(self, x, y, w, h, n, name, sub="", module="", color=BLUE, dash=False):
        self.box(x, y, w, h, name, sub, color, dash, size=11, bid=f"step{n}")
        self.badge(x + 13, y - 1, n)
        if module:
            self.add(f'<text x="{x+w-7}" y="{y+h-6}" text-anchor="end" font-family="Helvetica,Arial" font-size="8" font-weight="700" fill="{color[1]}" opacity="0.9">{esc(module)}</text>')

    def diamond(self, cx, cy, w, h, text, color=AMBER, size=9.5):
        pts = f"{cx},{cy-h/2} {cx+w/2},{cy} {cx},{cy+h/2} {cx-w/2},{cy}"
        self.add(f'<polygon points="{pts}" fill="#FFFFFF" stroke="{color[1]}" stroke-width="1.3"/>')
        for i, line in enumerate(wrap(text, w*0.62, size)):
            self.add(f'<text x="{cx}" y="{cy + 3 + (i - (len(wrap(text,w*0.62,size))-1)/2)*11}" text-anchor="middle" font-family="Helvetica,Arial" font-size="{size}" font-weight="700" fill="{INK}">{esc(line)}</text>')

    def db(self, cx, cy, w, h, name, sub="", color=TEAL):
        self.store(cx - w/2, cy - h/2, w, h, name, sub, color)

    def job(self, x, y, w, h, name, sub=""):
        self.box(x, y, w, h, name, sub, GREY, dash=True, size=10)

    def seql(self, actors, msgs, y0=196, gap=42, color="#4B5563"):
        """Lifeline sequence. actors: [(label, module)]; msgs: (from_i, to_i, label, dash, db)"""
        n = len(actors); x0, x1 = 92, W - 92
        step = (x1 - x0) / max(n - 1, 1)
        xs = [x0 + i * step for i in range(n)]
        for i, (lab, mod) in enumerate(actors):
            self.box(xs[i] - 84, y0, 168, 46, lab, mod, BLUE, size=10)
            self.add(f'<line x1="{xs[i]}" y1="{y0+46}" x2="{xs[i]}" y2="900" stroke="#CBD5E1" stroke-width="1" stroke-dasharray="3 4"/>')
        y = y0 + 74
        for k, m in enumerate(msgs):
            a, b, lab = m[0], m[1], m[2]
            dash = m[3] if len(m) > 3 else False
            note = m[4] if len(m) > 4 else None
            if a == b:
                self.add(f'<path d="M {xs[a]+6} {y} L {xs[a]+52} {y} L {xs[a]+52} {y+16} L {xs[a]+10} {y+16}" fill="none" stroke="{color}" stroke-width="1.2" marker-end="url(#ar)"/>')
                label_x = xs[a] + 60
            else:
                self.arrow(xs[a] + (10 if b > a else -10), y, xs[b] - (10 if b > a else -10), y, lab, dash, color, 1.4, size=9.2)
                label_x = (xs[a] + xs[b]) / 2
            self.badge(min(xs[a], xs[b]) + 16, y - 12, k + 1, "#3B6FB6", 9, 8.4)
            if note:
                self.add(f'<text x="{label_x}" y="{y+16}" text-anchor="middle" font-family="Helvetica,Arial" font-size="8.4" fill="{MUTE}">{esc(note)}</text>')
            y += gap
        return y

    def route(self, a, b, label="", dash=False, color="#4B5563", w=1.5, via="h", size=9.5, ly=None):
        """Orthogonal connector between two registered boxes."""
        ax, ay, aw, ah = self.boxes[a]; bx, by, bw, bh = self.boxes[b]
        acx, acy = ax + aw/2, ay + ah/2; bcx, bcy = bx + bw/2, by + bh/2
        if abs(acy - bcy) < 14 and bcx > ax:                       # same row, target right
            p = f"M {ax+aw} {acy} L {bx-6} {bcy}"; mx, my = (ax+aw+bx)/2, acy
        elif abs(acy - bcy) < 14:                                   # same row, target left
            p = f"M {ax} {acy} L {bx+bw+6} {bcy}"; mx, my = (ax+bx+bw)/2, acy
        elif abs(acx - bcx) < 14 and bcy > ay:                      # same column down
            p = f"M {acx} {ay+ah} L {bcx} {by-6}"; mx, my = acx, (ay+ah+by)/2
        elif abs(acx - bcx) < 14:                                   # same column up
            p = f"M {acx} {ay} L {bcx} {by+bh+6}"; mx, my = acx, (ay+by+bh)/2
        else:                                                       # L route through the row gap
            if bcy > acy:
                gy = (ay + ah + by) / 2
                p = f"M {acx} {ay+ah} L {acx} {gy} L {bcx} {gy} L {bcx} {by-6}"
            else:
                gy = (by + bh + ay) / 2
                p = f"M {acx} {ay} L {acx} {gy} L {bcx} {gy} L {bcx} {by+bh+6}"
            mx, my = (acx + bcx) / 2, gy
        d = ' stroke-dasharray="6 4"' if dash else ""
        self.o.append(f'<path d="{p}" fill="none" stroke="{color}" stroke-width="{w}" marker-end="url(#ar)"{d}/>')
        if label:
            wd = tw(label, size) + 10
            self.o.append(f'<rect x="{mx-wd/2}" y="{my-9}" width="{wd}" height="16" rx="3" fill="#FFFFFF" opacity="0.94"/>')
            self.o.append(f'<text x="{mx}" y="{my+3.5}" text-anchor="middle" font-family="Helvetica,Arial" font-size="{size}" fill="{MUTE}">{esc(label)}</text>')

    def chain(self, ids, labels=None, dash=False, color="#4B5563"):
        for i in range(len(ids) - 1):
            lab = labels[i] if labels and i < len(labels) else ""
            self.route(ids[i], ids[i+1], lab, dash, color)

    def arrow(self, x1, y1, x2, y2, label="", dash=False, color="#4B5563", w=1.5, lx=None, ly=None, size=9.5):
        d = ' stroke-dasharray="6 4"' if dash else ""
        self.add(f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" stroke="{color}" stroke-width="{w}" marker-end="url(#ar)"{d}/>')
        if label:
            mx = lx if lx is not None else (x1+x2)/2
            my = ly if ly is not None else (y1+y2)/2
            wd = tw(label, size) + 10
            self.add(f'<rect x="{mx-wd/2}" y="{my-9}" width="{wd}" height="16" rx="3" fill="#FFFFFF" opacity="0.94"/>')
            self.add(f'<text x="{mx}" y="{my+3.5}" text-anchor="middle" font-family="Helvetica,Arial" font-size="{size}" fill="{MUTE}">{esc(label)}</text>')

    def note(self, x, y, text, color=MUTE, size=10, width=520, italic=True):
        st = ' font-style="italic"' if italic else ""
        for i, line in enumerate(wrap(text, width, size)):
            self.add(f'<text x="{x}" y="{y+i*(size+4)}" font-family="Helvetica,Arial" font-size="{size}" fill="{color}"{st}>{esc(line)}</text>')
        return y + len(wrap(text, width, size))*(size+4)

    def label(self, x, y, text, size=10.5, color=MUTE, weight="700", anchor="start", ls=1.2):
        self.add(f'<text x="{x}" y="{y}" text-anchor="{anchor}" font-family="Helvetica,Arial" font-size="{size}" font-weight="{weight}" fill="{color}" letter-spacing="{ls}">{esc(text).upper()}</text>')

    def svg(self):
        return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}">'
                f'<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">'
                f'<path d="M0 0 L10 5 L0 10 z" fill="#4B5563"/></marker></defs>'
                + "".join(self.o) + "</svg>")


def make(num, section, title, rule, body, total=20):
    p = Page(num, section, title, rule)
    p.total = total
    p.header()
    body(p)
    p.footer()
    return p.svg()
