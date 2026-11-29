"""Shared helpers for building the AI Builder Cup deck with python-pptx.

Shape names follow the contract the checker reads: label, headline, body_N,
source, footer, page. Tokens come from docs/arc/pitch/theme.md.
"""
from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_CONNECTOR, MSO_SHAPE
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
from pptx.oxml.ns import qn
from pptx.util import Emu, Inches, Pt
from lxml import etree

FONT = "Inter"
BG, CARD, RAISED = "EEF0F2", "FFFFFF", "E5E8EB"
LINE, LINE2 = "D5DADF", "B3BCC5"
INK, MUTED = "14181C", "46515C"
ACCENT, ACCENT_INK, ACCENT_TEXT, ACCENT_SOFT = "F2BE00", "17130A", "7A5A00", "FFF4CC"

W, H = 13.333, 7.5
MARGIN = 0.6


def rgb(hex_):
    return RGBColor.from_string(hex_)


def open_template(path):
    """Open the organisers' template, keep its masters, drop its slides, set our canvas."""
    prs = Presentation(path)
    ids = prs.slides._sldIdLst
    for sld in list(ids):
        prs.part.drop_rel(sld.rId)
        ids.remove(sld)
    prs.slide_width, prs.slide_height = Inches(W), Inches(H)
    return prs


def new_slide(prs):
    layout = next(l for l in prs.slide_layouts if l.name == "BLANK")
    slide = prs.slides.add_slide(layout)
    for ph in list(slide.placeholders):
        ph._element.getparent().remove(ph._element)
    slide.background.fill.solid()
    slide.background.fill.fore_color.rgb = rgb(BG)
    return slide


def text(slide, name, x, y, w, h, runs, size=14, color=INK, bold=False, align=PP_ALIGN.LEFT,
         anchor=MSO_ANCHOR.TOP, line_spacing=1.1):
    """A text box. `runs` is a string or a list of paragraphs, each a string or a list of
    (text, {size, color, bold}) tuples."""
    box = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    box.name = name
    tf = box.text_frame
    tf.word_wrap = True
    tf.vertical_anchor = anchor
    tf.margin_left = tf.margin_right = tf.margin_top = tf.margin_bottom = 0
    paras = runs if isinstance(runs, list) else [runs]
    if paras and isinstance(paras[0], tuple):
        paras = [paras]  # a single paragraph given as a list of runs
    for i, para in enumerate(paras):
        p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        p.alignment = align
        p.line_spacing = line_spacing
        parts = [(para, {})] if isinstance(para, str) else para
        for chunk, fmt in parts:
            r = p.add_run()
            r.text = chunk
            f = r.font
            f.name = FONT
            f.size = Pt(fmt.get("size", size))
            f.bold = fmt.get("bold", bold)
            f.color.rgb = rgb(fmt.get("color", color))
    return box


def card(slide, name, x, y, w, h, fill=CARD, line=LINE, line_w=1.0, radius=0.12):
    shp = slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, Inches(x), Inches(y), Inches(w), Inches(h))
    shp.name = name
    shp.adjustments[0] = min(0.5, radius / min(w, h))
    shp.fill.solid()
    shp.fill.fore_color.rgb = rgb(fill)
    shp.line.color.rgb = rgb(line)
    shp.line.width = Pt(line_w)
    shp.shadow.inherit = False
    return shp


def arrow(slide, name, x1, y1, x2, y2, color=LINE2, width=1.5):
    c = slide.shapes.add_connector(MSO_CONNECTOR.STRAIGHT, Inches(x1), Inches(y1), Inches(x2), Inches(y2))
    c.name = name
    c.line.color.rgb = rgb(color)
    c.line.width = Pt(width)
    ln = c.line._get_or_add_ln()
    tail = etree.SubElement(ln, qn("a:tailEnd"))
    tail.set("type", "triangle")
    tail.set("w", "med")
    tail.set("len", "med")
    return c


def frame(slide, label, headline, source, page, team="Nucleas"):
    """The fixed anatomy: small label, headline, source line, footer, page number."""
    dot = card(slide, "accent_dot", MARGIN, 0.42, 0.09, 0.09, fill=ACCENT, line=ACCENT, line_w=0, radius=0.02)
    dot.shadow.inherit = False
    text(slide, "label", MARGIN + 0.2, 0.34, 11.5, 0.25, label, size=12, color=MUTED)
    text(slide, "headline", MARGIN, 0.75, W - 2 * MARGIN, 0.95, headline, size=24, color=INK, line_spacing=1.05)
    text(slide, "source", MARGIN, 6.72, W - 2 * MARGIN, 0.25, source, size=12, color=MUTED)
    text(slide, "footer", MARGIN, 7.05, 4, 0.25, team, size=12, color=MUTED)
    text(slide, "page", W - MARGIN - 1, 7.05, 1, 0.25, str(page), size=12, color=MUTED, align=PP_ALIGN.RIGHT)


def luminance(hex_):
    def ch(v):
        v /= 255
        return v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4
    r, g, b = (int(hex_[i:i + 2], 16) for i in (0, 2, 4))
    return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b)


def contrast(fg, bg):
    a, b = sorted((luminance(fg), luminance(bg)), reverse=True)
    return (a + 0.05) / (b + 0.05)
