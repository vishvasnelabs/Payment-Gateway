#!/usr/bin/env python3
"""Convert a Markdown planning document to a styled Word file.

Built for the Nelabs plan documents: headings, tables (with a header row that actually repeats),
bullet and numbered lists, fenced code / ASCII diagrams, blockquotes, rules and inline
bold/italic/code. No dependency beyond python-docx.

    python3 scripts/md_to_docx.py docs/PRODUCT_VISION_2026-12-11.md out.docx "Title" "Subtitle"
"""
import re
import sys

from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor

INK = RGBColor(0x0F, 0x17, 0x2A)
MUTED = RGBColor(0x5B, 0x65, 0x76)
ACCENT = "006DF9"


def shade(cell, hex_fill):
    tc_pr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), hex_fill)
    tc_pr.append(shd)


def repeat_header(row):
    tr_pr = row._tr.get_or_add_trPr()
    el = OxmlElement("w:tblHeader")
    el.set(qn("w:val"), "true")
    tr_pr.append(el)


def add_runs(par, text, size=10.5, bold=False, color=INK):
    """Inline markdown: **bold**, *italic*, `code`."""
    parts = re.split(r"(\*\*[^*]+\*\*|`[^`]+`|(?<!\*)\*[^*\n]+\*(?!\*))", text)
    for part in parts:
        if not part:
            continue
        if part.startswith("**") and part.endswith("**"):
            r = par.add_run(part[2:-2]); r.bold = True
        elif part.startswith("`") and part.endswith("`"):
            r = par.add_run(part[1:-1]); r.font.name = "Menlo"; r.font.size = Pt(size - 1)
            r.font.color.rgb = RGBColor(0x33, 0x41, 0x55)
            continue
        elif part.startswith("*") and part.endswith("*") and len(part) > 2:
            r = par.add_run(part[1:-1]); r.italic = True
        else:
            r = par.add_run(part)
        r.font.size = Pt(size)
        r.font.color.rgb = color
        if bold:
            r.bold = True
    return par


def code_block(doc, lines):
    tbl = doc.add_table(rows=1, cols=1)
    tbl.alignment = WD_TABLE_ALIGNMENT.LEFT
    cell = tbl.rows[0].cells[0]
    shade(cell, "F4F6FA")
    cell.paragraphs[0].text = ""
    for i, line in enumerate(lines):
        p = cell.paragraphs[0] if i == 0 else cell.add_paragraph()
        r = p.add_run(line)
        r.font.name = "Menlo"
        r.font.size = Pt(8)
        r.font.color.rgb = RGBColor(0x33, 0x41, 0x55)
        p.paragraph_format.space_after = Pt(0)
        p.paragraph_format.line_spacing = 1.0
    doc.add_paragraph()


def table_block(doc, rows):
    header, body = rows[0], rows[1:]
    tbl = doc.add_table(rows=1, cols=len(header))
    tbl.style = "Table Grid"
    tbl.alignment = WD_TABLE_ALIGNMENT.LEFT
    for i, text in enumerate(header):
        cell = tbl.rows[0].cells[i]
        shade(cell, "EEF3FB")
        cell.text = ""
        add_runs(cell.paragraphs[0], text, size=9, bold=True, color=RGBColor(0x1D, 0x2A, 0x43))
    repeat_header(tbl.rows[0])
    for row in body:
        cells = tbl.add_row().cells
        for i, text in enumerate(row[: len(header)]):
            cells[i].text = ""
            add_runs(cells[i].paragraphs[0], text, size=9)
    doc.add_paragraph()


def md_table_rows(lines, start):
    rows = []
    i = start
    while i < len(lines) and lines[i].strip().startswith("|"):
        raw = lines[i].strip().strip("|")
        cells = [c.strip() for c in re.split(r"(?<!\\)\|", raw)]
        i += 1
        if all(re.fullmatch(r":?-{2,}:?", c) for c in cells if c):
            continue  # separator row
        rows.append(cells)
    return rows, i


def convert(src, dst, title, subtitle):
    doc = Document()
    sec = doc.sections[0]
    sec.left_margin = sec.right_margin = Inches(0.85)
    sec.top_margin = sec.bottom_margin = Inches(0.8)
    normal = doc.styles["Normal"]
    normal.font.name = "Inter"
    normal.font.size = Pt(10.5)
    normal.font.color.rgb = INK
    normal.paragraph_format.space_after = Pt(6)
    normal.paragraph_format.line_spacing = 1.15

    # Cover
    p = doc.add_paragraph(); p.alignment = WD_ALIGN_PARAGRAPH.LEFT
    r = p.add_run("NELABS"); r.font.size = Pt(9); r.bold = True; r.font.color.rgb = RGBColor(0x00, 0x6D, 0xF9)
    p = doc.add_paragraph()
    r = p.add_run(title); r.font.size = Pt(24); r.bold = True; r.font.color.rgb = INK
    p = doc.add_paragraph()
    r = p.add_run(subtitle); r.font.size = Pt(11); r.font.color.rgb = MUTED
    doc.add_paragraph()

    lines = open(src, encoding="utf-8").read().splitlines()
    i = 0
    first_h1 = True
    while i < len(lines):
        line = lines[i]
        s = line.strip()

        if not s:
            i += 1; continue

        if s.startswith("```"):
            i += 1
            block = []
            while i < len(lines) and not lines[i].strip().startswith("```"):
                block.append(lines[i]); i += 1
            i += 1
            code_block(doc, block or [""])
            continue

        if re.fullmatch(r"-{3,}|\*{3,}", s):
            p = doc.add_paragraph()
            pPr = p._p.get_or_add_pPr()
            pbdr = OxmlElement("w:pBdr")
            bottom = OxmlElement("w:bottom")
            bottom.set(qn("w:val"), "single"); bottom.set(qn("w:sz"), "4")
            bottom.set(qn("w:space"), "1"); bottom.set(qn("w:color"), "D6DCE6")
            pbdr.append(bottom); pPr.append(pbdr)
            i += 1
            continue

        if s.startswith("|"):
            rows, i = md_table_rows(lines, i)
            if rows:
                table_block(doc, rows)
            continue

        m = re.match(r"^(#{1,4})\s+(.*)$", s)
        if m:
            level = len(m.group(1))
            text = m.group(2).strip()
            if level == 1 and first_h1:
                # The document's own H1 is the title already on the cover.
                first_h1 = False
                i += 1
                continue
            h = doc.add_heading(level=min(level, 3))
            h.paragraph_format.space_before = Pt(16 if level <= 2 else 10)
            h.paragraph_format.space_after = Pt(4)
            h.paragraph_format.keep_with_next = True
            r = h.add_run(text); r.font.color.rgb = INK
            r.font.size = Pt({1: 20, 2: 15, 3: 12, 4: 11}[level])
            r.bold = True
            i += 1
            continue

        if s.startswith(">"):
            text = s.lstrip("> ").strip()
            p = doc.add_paragraph()
            p.paragraph_format.left_indent = Inches(0.25)
            pPr = p._p.get_or_add_pPr()
            pbdr = OxmlElement("w:pBdr"); left = OxmlElement("w:left")
            left.set(qn("w:val"), "single"); left.set(qn("w:sz"), "18")
            left.set(qn("w:space"), "8"); left.set(qn("w:color"), ACCENT)
            pbdr.append(left); pPr.append(pbdr)
            add_runs(p, text, size=10, color=MUTED)
            i += 1
            continue

        m = re.match(r"^(\s*)[-*]\s+(.*)$", line)
        if m:
            indent = len(m.group(1)) // 2
            style = "List Bullet" if indent == 0 else "List Bullet 2"
            add_runs(doc.add_paragraph(style=style), m.group(2).strip())
            i += 1
            continue

        m = re.match(r"^(\s*)\d+[.)]\s+(.*)$", line)
        if m:
            add_runs(doc.add_paragraph(style="List Number"), m.group(2).strip())
            i += 1
            continue

        # paragraph: join soft-wrapped lines until a blank or a new block starts
        para = [s]
        j = i + 1
        while j < len(lines) and lines[j].strip() and not re.match(r"^(#{1,4}\s|\||>|```|-{3,}|[-*]\s|\d+[.)]\s)", lines[j].strip()):
            para.append(lines[j].strip()); j += 1
        add_runs(doc.add_paragraph(), " ".join(para))
        i = j

    doc.save(dst)
    print(f"wrote {dst}")


if __name__ == "__main__":
    src, dst = sys.argv[1], sys.argv[2]
    title = sys.argv[3] if len(sys.argv) > 3 else "Nelabs"
    subtitle = sys.argv[4] if len(sys.argv) > 4 else ""
    convert(src, dst, title, subtitle)
