"""Build the AI Builder Cup submission deck.

Usage: python3 tools/pitch/build_deck.py <template.pptx> <ui-dir> <out.pptx>

<template.pptx>  the organisers' template (not stored in the repository)
<ui-dir>         interface renders made by tools/pitch/capture-ui.cjs, plus po1-1.png

Every figure comes from a file named on the slide's source line. The interface images are
renders of the v3 build with the PKBX0041 reference values, not captures of the live service.
"""
import io
import os
import sys

import qrcode
from PIL import Image, ImageDraw
from pptx.chart.data import CategoryChartData
from pptx.enum.chart import XL_CHART_TYPE, XL_LABEL_POSITION, XL_LEGEND_POSITION, XL_TICK_LABEL_POSITION
from pptx.enum.dml import MSO_LINE
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
from pptx.oxml.ns import qn
from pptx.util import Inches, Pt
from lxml import etree

import build_example
from deck_lib import (ACCENT, ACCENT_INK, ACCENT_SOFT, ACCENT_TEXT, BG, CARD, FONT, INK, LINE, LINE2, MARGIN,
                      MUTED, RAISED, W, arrow, card, frame, new_slide, open_template, rgb, text)

HERE = os.path.dirname(os.path.abspath(__file__))
LOGO = os.path.join(HERE, "assets", "logo-on-light.png")
CW = W - 2 * MARGIN

REPO_URL = "https://github.com/SiddhantOswal/Momentum"
PRODUCT_URL = "https://momentum-ai.cloud.run"
TRACK = "Manufacturing: Intelligent Operations & Industrial Efficiency"
PROBLEM = ("Plant staff set machine conditions before they see the finished board, so avoidable defects "
           "and scrap appear only after the lot has run.")
RENDER_NOTE = "Interface rendered from the v3 build with the PKBX0041 reference values."
REF = "docs/arc/delivery/data/PKBX0041-m2-rerun.md"

GREY_BAR = "7E8995"


def b(s, size=16, color=INK):
    return [(s, {"size": size, "bold": True, "color": color})]


def small(s, color=MUTED):
    return [(s, {"size": 12, "color": color})]


def rule(slide, x1, y1, x2, y2, color=LINE, width=1.0):
    c = slide.shapes.add_connector(1, Inches(x1), Inches(y1), Inches(x2), Inches(y2))
    c.name = "divider"
    c.line.color.rgb = rgb(color)
    c.line.width = Pt(width)
    return c


def counter():
    n = iter(range(1, 400))
    return lambda: f"body_{next(n)}"


def notes(slide, spoken, timing, route):
    """Speaker notes: route is 'Stage' (in the 10-minute path) or 'Backup'."""
    slide.notes_slide.notes_text_frame.text = f"[{route}, {timing}]\n{spoken}"


# ------------------------------------------------------------------ images

def prep_image(src, out, crop=None, max_w=1500, radius=18):
    """Crop, shrink and round the corners of an interface render."""
    im = Image.open(src).convert("RGBA")
    if crop:
        im = im.crop(crop)
    if im.width > max_w:
        im = im.resize((max_w, round(im.height * max_w / im.width)), Image.LANCZOS)
    mask = Image.new("L", im.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, im.width - 1, im.height - 1), radius=radius, fill=255)
    im.putalpha(mask)
    im.save(out)
    return im.size


def picture(slide, name, src, x, y, w=None, h=None, cache=None, crop=None, alt="", hmax=None):
    """Place an interface render inside a thin frame. Give w or h; the other follows the aspect."""
    out = os.path.join(cache, name + ".png")
    iw, ih = prep_image(src, out, crop)
    if w is None:
        w = h * iw / ih
    else:
        h = w * ih / iw
    if hmax and h > hmax:
        h, w = hmax, hmax * iw / ih
    card(slide, name + "_frame", x - 0.03, y - 0.03, w + 0.06, h + 0.06, fill=CARD, line=LINE2, line_w=1.0, radius=0.12)
    pic = slide.shapes.add_picture(out, Inches(x), Inches(y), Inches(w), Inches(h))
    pic.name = name
    pic._element.nvPicPr.cNvPr.set("descr", alt)
    return w, h


# ------------------------------------------------------------------ tables and charts

def table(slide, name, x, y, widths, heights, rows, fills=None, bold_cols=(0,), body=14, right_cols=()):
    fills = fills or {}
    shape = slide.shapes.add_table(len(rows), len(widths), Inches(x), Inches(y), Inches(sum(widths)), Inches(sum(heights)))
    shape.name = name
    tbl = shape.table
    tblPr = tbl._tbl.tblPr
    for attr in ("firstRow", "bandRow"):
        tblPr.set(attr, "0")
    sid = tblPr.find(qn("a:tableStyleId"))
    if sid is None:
        sid = etree.SubElement(tblPr, qn("a:tableStyleId"))
    sid.text = "{2D5ABB26-0587-4C30-8999-92F81FD0307C}"
    for j, wd in enumerate(widths):
        tbl.columns[j].width = Inches(wd)
    for i, ht in enumerate(heights):
        tbl.rows[i].height = Inches(ht)
    for i, row in enumerate(rows):
        for j, val in enumerate(row):
            cell = tbl.cell(i, j)
            cell.fill.solid()
            cell.fill.fore_color.rgb = rgb(fills.get(i, CARD if i else BG))
            cell.margin_left = cell.margin_right = Inches(0.12)
            cell.margin_top = cell.margin_bottom = Inches(0.04)
            cell.vertical_anchor = MSO_ANCHOR.MIDDLE
            tf = cell.text_frame
            tf.word_wrap = True
            p = tf.paragraphs[0]
            if j in right_cols:
                p.alignment = PP_ALIGN.RIGHT
            r = p.add_run()
            r.text = val
            r.font.name = FONT
            header = i == 0
            r.font.size = Pt(12 if header else body)
            r.font.bold = (not header) and j in bold_cols
            r.font.color.rgb = rgb(MUTED if header else INK)
            tcPr = cell._tc.get_or_add_tcPr()
            for pos, tag in enumerate(("a:lnL", "a:lnR", "a:lnT", "a:lnB")):
                ln = etree.Element(qn(tag))
                if tag == "a:lnB":
                    ln.set("w", "9525")
                    fill = etree.SubElement(ln, qn("a:solidFill"))
                    etree.SubElement(fill, qn("a:srgbClr")).set("val", LINE2)
                else:
                    ln.set("w", "0")
                    etree.SubElement(ln, qn("a:noFill"))
                tcPr.insert(pos, ln)
    return shape


def bar_chart(slide, name, x, y, w, h, cats, series, vmin, vmax, unit=0.1, fmt="0.00", gap=70, legend=True):
    cd = CategoryChartData()
    cd.categories = cats
    for sname, values, _ in series:
        cd.add_series(sname, values)
    gf = slide.shapes.add_chart(XL_CHART_TYPE.COLUMN_CLUSTERED, Inches(x), Inches(y), Inches(w), Inches(h), cd)
    gf.name = name
    ch = gf.chart
    ch.font.name = FONT
    ch.font.size = Pt(12)
    ch.font.color.rgb = rgb(MUTED)
    ch.has_legend = legend
    if legend:
        ch.legend.position = XL_LEGEND_POSITION.TOP
        ch.legend.include_in_layout = False
        ch.legend.font.size = Pt(12)
    plot = ch.plots[0]
    plot.gap_width = gap
    plot.overlap = -10
    for ser, (_, _, color) in zip(plot.series, series):
        ser.format.fill.solid()
        ser.format.fill.fore_color.rgb = rgb(color)
        ser.invert_if_negative = False
    plot.has_data_labels = True
    dl = plot.data_labels
    dl.number_format = fmt
    dl.number_format_is_linked = False
    dl.position = XL_LABEL_POSITION.OUTSIDE_END
    dl.font.size = Pt(12)
    dl.font.color.rgb = rgb(INK)
    va = ch.value_axis
    va.minimum_scale, va.maximum_scale, va.major_unit = vmin, vmax, unit
    va.has_major_gridlines = False
    va.visible = False
    ca = ch.category_axis
    ca.format.line.color.rgb = rgb(LINE2)
    ca.tick_labels.font.size = Pt(12)
    ca.tick_label_position = XL_TICK_LABEL_POSITION.LOW
    return gf


def qr_png(url):
    img = qrcode.make(url, box_size=8, border=1, error_correction=qrcode.constants.ERROR_CORRECT_M).convert("RGB")
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    buf.seek(0)
    return buf


# ------------------------------------------------------------------ slides

def cover(prs, ctx):
    s = new_slide(prs)
    nm = counter()
    card(s, "accent_dot", MARGIN, 0.42, 0.09, 0.09, fill=ACCENT, line=ACCENT, line_w=0, radius=0.02)
    text(s, "label", MARGIN + 0.2, 0.34, 6, 0.25, "Team Details", size=12, color=MUTED)
    s.shapes.add_picture(LOGO, Inches(MARGIN), Inches(1.0), width=Inches(2.6)).name = "logo"
    text(s, "headline", MARGIN, 2.0, 6.5, 2.6,
         ["Every job read,", "risk-scored and approved", "before it reaches the line."], size=34, color=INK, line_spacing=1.1)
    text(s, nm(), MARGIN, 5.15, 6.2, 0.9, [b("Momentum, with Arc", 16), small(TRACK)], size=14)
    card(s, nm(), 7.35, 1.0, 5.38, 5.15)
    fx, fw = 7.75, 4.6
    y = 1.35
    for k, v in (("Team name:", "Nucleas"), ("Team leader name:", "Siddhant Oswal"), ("Team member:", "Om Jain")):
        text(s, nm(), fx, y, fw, 0.25, k, size=12, color=MUTED)
        text(s, nm(), fx, y + 0.28, fw, 0.35, [[(v, {"size": 16, "bold": True})]], size=16)
        y += 0.95
    rule(s, fx, 4.25, fx + fw, 4.25)
    text(s, nm(), fx, 4.45, fw, 0.25, "Problem Statement:", size=12, color=MUTED)
    text(s, nm(), fx, 4.78, fw, 1.6, PROBLEM, size=14, line_spacing=1.15)
    text(s, "footer", MARGIN, 7.05, 4, 0.25, "Nucleas", size=12, color=MUTED)
    text(s, "page", W - MARGIN - 1, 7.05, 1, 0.25, "1", size=12, color=MUTED, align=PP_ALIGN.RIGHT)
    notes(s, "Good afternoon. We are Team Nucleas: Siddhant Oswal, Om Jain and me. Momentum is a system for a "
             "corrugated plant. It reads a purchase order, estimates what could go wrong, proposes better settings "
             "and stops at a person for the approval. In the next ten minutes we will show that on a real order.",
          "0:20", "Stage")


def brief(prs, ctx, page):
    s = new_slide(prs)
    nm = counter()
    frame(s, "Brief about the idea",
          "Select Momentum: it prepares a reviewed job card before a lot runs.",
          "Source: README.md; config/model-acceptance.json; " + REF + "; offline evals of 29 Nov 2026 at b226e15.", page)
    card(s, nm(), MARGIN, 1.95, CW, 0.75, fill=ACCENT_SOFT, line=ACCENT, line_w=2.0)
    text(s, nm(), MARGIN + 0.3, 1.95, CW - 0.6, 0.75,
         b("We ask you to select Momentum for the top 10, for three reasons.", 18, ACCENT_INK), size=18,
         anchor=MSO_ANCHOR.MIDDLE)
    gap = 0.2
    w3 = (CW - 2 * gap) / 3
    reasons = [
        ("The problem is real", PROBLEM),
        ("The route is sound", "Gemini reads the order and explains the result. BigQuery ML and SQL produce every "
         "number. A person approves the job card."),
        ("The evidence is honest", "On the reference lot the models estimate 7.8 kg and ₹421 less scrap. All five "
         "defect models beat the ones they replaced on 219 held-out, modeled lots."),
    ]
    for i, (t, d) in enumerate(reasons):
        x = MARGIN + i * (w3 + gap)
        card(s, nm(), x, 2.9, w3, 2.35)
        text(s, nm(), x + 0.25, 3.08, w3 - 0.5, 0.3, b(t), size=16)
        text(s, nm(), x + 0.25, 3.5, w3 - 0.5, 1.8, d, size=14, line_spacing=1.15)
    w2 = (CW - gap) / 2
    for i, (t, d) in enumerate((
            ("The scope", "Corrugated board, a real 117-item catalog and modeled, synthetic history. Nothing here controls a machine."),
            ("The next step", "A plant pilot that records real outcomes, so modeled evidence becomes measured evidence."))):
        x = MARGIN + i * (w2 + gap)
        card(s, nm(), x, 5.4, w2, 1.2)
        text(s, nm(), x + 0.25, 5.52, w2 - 0.5, 0.25, small(t, ACCENT_TEXT), size=12)
        text(s, nm(), x + 0.25, 5.82, w2 - 0.5, 0.75, d, size=14, line_spacing=1.05)
    notes(s, "Our ask is simple: select Momentum for the top 10. Three reasons. The problem is real: a lot is set up "
             "before anyone sees the finished board. The route is sound: Gemini reads and explains, BigQuery decides "
             "the numbers, and a person approves. And the evidence is honest: our results are modeled, and we say so "
             "on every slide.", "1:00", "Stage")


def problem(prs, ctx, page):
    s = new_slide(prs)
    nm = counter()
    frame(s, "The problem",
          "Under the planned settings, one 1,300-box lot is predicted to scrap 62.9 kg.",
          "Source: " + REF + ". Model estimate on the m2 models, not a measured result.", page)
    today = ["Set the machine conditions", "Run the lot", "Defects and scrap appear"]
    bw, bh = 3.4, 0.7
    for i, t in enumerate(today):
        x = MARGIN + i * (bw + 0.6)
        card(s, nm(), x, 1.95, bw, bh, fill=RAISED if i < 2 else ACCENT_SOFT, line=LINE if i < 2 else ACCENT,
             line_w=1.0 if i < 2 else 2.0)
        text(s, nm(), x + 0.2, 1.95, bw - 0.4, bh, t, size=14, color=INK, anchor=MSO_ANCHOR.MIDDLE)
        if i < 2:
            arrow(s, "arrow_today", x + bw + 0.08, 1.95 + bh / 2, x + bw + 0.52, 1.95 + bh / 2, color=MUTED)
    card(s, nm(), MARGIN, 3.0, 5.9, 3.55, fill=ACCENT_SOFT, line=ACCENT, line_w=2.0)
    text(s, nm(), MARGIN + 0.35, 3.2, 5.2, 0.3, small("Predicted scrap, lot PKBX0041, planned settings", MUTED), size=12)
    text(s, nm(), MARGIN + 0.35, 3.6, 5.2, 1.1, [[("62.9 kg", {"size": 54, "bold": True, "color": ACCENT_INK})]], size=54)
    text(s, nm(), MARGIN + 0.35, 4.85, 5.2, 0.9, [[("₹3,355", {"size": 32, "bold": True, "color": ACCENT_INK})],
         small("scrap cost; predicted scrap rate 6.38%", MUTED)], size=14)
    x2 = MARGIN + 6.2
    card(s, nm(), x2, 3.0, CW - 6.2, 3.55)
    text(s, nm(), x2 + 0.3, 3.2, CW - 6.8, 0.3, b("What the planner knows"), size=16)
    text(s, nm(), x2 + 0.3, 3.7, CW - 6.8, 1.2,
         "Item, quantity, paper and supplier, the shift, paper moisture, humidity and temperature.", size=14, line_spacing=1.15)
    rule(s, x2 + 0.3, 4.95, x2 + CW - 6.5, 4.95)
    text(s, nm(), x2 + 0.3, 5.1, CW - 6.8, 0.3, b("What the planner does not know"), size=16)
    text(s, nm(), x2 + 0.3, 5.55, CW - 6.8, 0.9, "Which defects this combination of settings will cause.", size=14,
         line_spacing=1.15)
    notes(s, "Here is the situation at the plant. The supervisor chooses machine settings from the order and the "
             "day's conditions. Defects show up afterwards. For this one lot, 1,300 boxes, the models estimate 62.9 kg "
             "of scrap, about 3,355 rupees, if the planned settings run. That is a model estimate on modeled history, "
             "not a measured loss. The point is that the decision is made blind.", "0:40", "Stage")


def opportunities(prs, ctx, page):
    s = new_slide(prs)
    nm = counter()
    frame(s, "Opportunities",
          "Momentum automates the preparation and leaves the approval to a person.",
          "Source: README.md; docs/arc/delivery/01-business-requirements.md; evals/numeric-fidelity.test.js at b226e15.", page)
    gap = 0.25
    w = (CW - 2 * gap) / 3
    cols = [
        ("How different is it from any of the other existing ideas?",
         "It does not stop at a risk score. It checks the order against the catalog, searches settings within "
         "operating limits, explains the result and ends in a stored, approved job card."),
        ("How will it be able to solve the problem?",
         "The risk estimates and the settings search run before the lot, while a change is still free. BigQuery and "
         "code produce every number. Gemini reads the order and explains."),
        ("USP of the proposed solution",
         "One supervised route from purchase order to approved card. Arc runs it in a few messages, the dashboard "
         "runs it step by step, and both call the same backend commands."),
    ]
    for i, (q, a) in enumerate(cols):
        x = MARGIN + i * (w + gap)
        card(s, nm(), x, 1.95, w, 4.6)
        card(s, nm(), x + 0.25, 2.2, 0.5, 0.06, fill=ACCENT, line=ACCENT, line_w=0, radius=0.02).shadow.inherit = False
        text(s, nm(), x + 0.25, 2.5, w - 0.5, 0.9, q, size=12, color=MUTED)
        text(s, nm(), x + 0.25, 3.35, w - 0.5, 3.0, a, size=18, line_spacing=1.2)
    notes(s, "Three questions the template asks. How is it different: it does not stop at a score, it ends in an "
             "approved job card. How does it solve the problem: the check happens before the lot, when a change "
             "costs nothing. What is unique: one route, two ways to run it, the same backend either way.",
          "Backup", "Backup")


def why_gemini(prs, ctx, page):
    s = new_slide(prs)
    nm = counter()
    frame(s, "Why Gemini",
          "Gemini reads and explains; code and SQL decide every number.",
          "Source: config/arc-models.json; config/arc.json; evals/numeric-fidelity.test.js, 36 of 36 offline, 29 Nov 2026.", page)
    half = (CW - 0.3) / 2
    left = [("Reads the purchase order", "PDF or scanned page, line by line."),
            ("Explains the plan", "In plain words, from the numbers it is given."),
            ("Understands a typed request", "A small router model picks the next step."),
            ("Classifies approved photos", "Defect type for the ten reference photos.")]
    right = [("Matches the catalog", "Item codes against 117 real items."),
             ("Checks the conditions", "Limits on every value entered."),
             ("Scores five defect risks", "BigQuery ML, one model per defect."),
             ("Searches the settings", "SQL, at most three changes."),
             ("Holds the approval", "Only a person ticks and presses Approve.")]
    card(s, nm(), MARGIN, 1.95, half, 3.95, fill=ACCENT_SOFT, line=ACCENT, line_w=2.0)
    text(s, nm(), MARGIN + 0.3, 2.1, half - 0.6, 0.3, b("Gemini on Vertex AI", 16, ACCENT_INK), size=16)
    for i, (t, d) in enumerate(left):
        y = 2.6 + i * 0.8
        text(s, nm(), MARGIN + 0.3, y, half - 0.6, 0.75, [b(t, 14), small(d, MUTED)], size=14)
    x2 = MARGIN + half + 0.3
    card(s, nm(), x2, 1.95, half, 3.95)
    text(s, nm(), x2 + 0.3, 2.1, half - 0.6, 0.3, b("Code and BigQuery"), size=16)
    for i, (t, d) in enumerate(right):
        y = 2.55 + i * 0.66
        text(s, nm(), x2 + 0.3, y, half - 0.6, 0.65, [b(t, 14), small(d, MUTED)], size=14)
    card(s, nm(), MARGIN, 6.05, CW, 0.55, fill=CARD, line=INK, line_w=1.5)
    text(s, nm(), MARGIN + 0.3, 6.05, CW - 0.6, 0.55,
         "Every number in an Arc answer must appear in that turn's tool results, or the answer falls back to a fixed template.",
         size=14, anchor=MSO_ANCHOR.MIDDLE)
    notes(s, "People ask whether Gemini is decoration. It is not, and it is also not trusted with arithmetic. Gemini "
             "reads the order, explains the plan and understands a typed request. Everything that must be exact stays "
             "in code and BigQuery. If a number in an Arc answer is not in the tool results, the answer is replaced "
             "by a fixed template.", "Backup", "Backup")


def features(prs, ctx, page):
    s = new_slide(prs)
    nm = counter()
    frame(s, "List of features offered by the solution",
          "Six features cover a lot from purchase order to stored job card.",
          "Source: README.md product areas; web/src/components/Frame.tsx navigation, v3 at b226e15.", page)
    rows = [
        ("Arc conversation", "Reads the order, fills conditions, runs the plan and answers questions about lots, "
         "models and defects.", "Less switching between pages."),
        ("Order intake", "Gemini reads the purchase order and each line is matched to the 117-item catalog.",
         "Items outside the catalog are caught before planning."),
        ("Risk and settings", "Five defect-risk estimates and a settings search within operating limits.",
         "The trade-off is visible before the lot runs."),
        ("Defect Intelligence", "Historical cases under comparable operating conditions, with source records.",
         "Evidence to check a recommendation against."),
        ("Photo Diagnosis", "Gemini classifies the ten approved reference photos. 7 of 10 matched in the "
         "baseline check.", "A starting point for review, not production-grade inspection."),
        ("Approval and job card", "A review check, then Approve. The approved card is stored and issued as a PDF.",
         "Only a person can release a card."),
    ]
    gap = 0.2
    w = (CW - 2 * gap) / 3
    h = 2.2
    for i, (t, what, why) in enumerate(rows):
        x = MARGIN + (i % 3) * (w + gap)
        y = 1.95 + (i // 3) * (h + 0.2)
        card(s, nm(), x, y, w, h)
        text(s, nm(), x + 0.22, y + 0.18, w - 0.44, 0.3, b(t), size=16)
        text(s, nm(), x + 0.22, y + 0.58, w - 0.44, 1.0, what, size=14, line_spacing=1.1)
        text(s, nm(), x + 0.22, y + h - 0.62, w - 0.44, 0.5, why, size=12, color=ACCENT_TEXT)
    notes(s, "Six features. Arc is the conversation. Order intake reads and matches the purchase order. Risk and "
             "settings is the core. Defect Intelligence and Photo Diagnosis give evidence to check a recommendation "
             "against. Approval and job card is where the person takes over.", "Backup", "Backup")


def process(prs, ctx, page):
    s = new_slide(prs)
    nm = counter()
    frame(s, "Process flow diagram or Use-case diagram",
          "Ten stages take an order to a job card; only a person can approve it.",
          "Source: docs/arc/delivery/01-business-requirements.md section 1; README.md; problem statement from the founders.", page)
    text(s, nm(), MARGIN, 1.9, 2, 0.25, "Today", size=12, color=MUTED)
    bw, bh, y0 = 2.6, 0.62, 2.2
    for i, t in enumerate(["Set the machine conditions", "Run the lot", "Defects and scrap appear"]):
        x = MARGIN + i * (bw + 0.5)
        card(s, nm(), x, y0, bw, bh, fill=RAISED, line=LINE)
        text(s, nm(), x + 0.15, y0, bw - 0.3, bh, t, size=14, color=MUTED, anchor=MSO_ANCHOR.MIDDLE)
        if i < 2:
            arrow(s, "arrow_today", x + bw + 0.05, y0 + bh / 2, x + bw + 0.45, y0 + bh / 2, color=LINE2)
    text(s, nm(), MARGIN, 3.2, 3, 0.25, "With Momentum", size=12, color=MUTED)
    stages = [
        ("Choose an approved purchase order", None), ("Gemini reads the order", "ai"),
        ("Match to the 117-item catalog", None), ("Confirm the conditions", None),
        ("Estimate five defect risks", None), ("Search settings within limits", None),
        ("Gemini explains from the numbers", "ai"), ("Draft the job card", None),
        ("A person reviews and approves", "human"), ("Store and issue the PDF", None),
    ]
    gap = 0.25
    w = (CW - 4 * gap) / 5
    h = 1.2
    for i, (t, kind) in enumerate(stages):
        x = MARGIN + (i % 5) * (w + gap)
        y = 3.5 + (i // 5) * (h + 0.35)
        fill, line, lw = CARD, LINE, 1.0
        if kind == "ai":
            fill, line, lw = ACCENT_SOFT, ACCENT, 2.0
        if kind == "human":
            fill, line, lw = CARD, INK, 2.0
        card(s, nm(), x, y, w, h, fill=fill, line=line, line_w=lw)
        card(s, nm(), x + 0.15, y + 0.15, 0.32, 0.32, fill=INK, line=INK, line_w=0, radius=0.16)
        text(s, nm(), x + 0.15, y + 0.15, 0.32, 0.32, str(i + 1), size=12, color="FFFFFF", align=PP_ALIGN.CENTER,
             anchor=MSO_ANCHOR.MIDDLE)
        text(s, nm(), x + 0.15, y + 0.55, w - 0.3, 0.6, t, size=14, line_spacing=1.05)
        if i % 5 < 4:
            arrow(s, "arrow_stage", x + w + 0.02, y + h / 2, x + w + gap - 0.02, y + h / 2, color=MUTED)
    text(s, nm(), MARGIN, 6.42, 8, 0.25, small("Yellow: Gemini. Black outline: a person decides."), size=12, color=MUTED)
    notes(s, "Ten stages. Two use Gemini: reading the order and explaining the result. The rest are catalog checks, "
             "BigQuery ML and SQL. One stage belongs to a person: the review and the approval. The system does not "
             "run any machine.", "0:40", "Stage")


def live_demo(prs, ctx, page):
    s = new_slide(prs)
    nm = counter()
    frame(s, "Live demo",
          "You will see purchase order PO1 become an approved job card in five steps.",
          "Source: public/samples/PO1_ClientA_single_B1047.pdf, an approved sample order; " + REF + ".", page)
    picture(s, "po1", os.path.join(ctx["ui"], "po1-1.png"), MARGIN, 1.95, w=4.1, cache=ctx["cache"],
            crop=(60, 60, 860, 760), alt="The approved sample purchase order PO1 from Client A, one line, PKBX0041, 1,300 boxes.")
    text(s, nm(), MARGIN, 6.2, 4.1, 0.4, small("The order Gemini reads, as the file stands."), size=12)
    steps = [("1", "Read the order", "Gemini reads PO1 and Arc lists what it found.", "ai"),
             ("2", "Confirm the order", "Check the line, the quantity and the catalog match.", "human"),
             ("3", "Confirm the conditions", "Type paper moisture, humidity and temperature.", "human"),
             ("4", "Compare the two plans", "Entered settings against the proposed ones.", None),
             ("5", "Review and approve", "Tick the review check, press Approve.", "human")]
    x0 = MARGIN + 4.6
    for i, (n, t, d, kind) in enumerate(steps):
        y = 1.95 + i * 0.88
        fill, line, lw = (ACCENT_SOFT, ACCENT, 2.0) if kind == "ai" else (CARD, INK if i == 4 else LINE, 2.0 if i == 4 else 1.0)
        card(s, nm(), x0, y, CW - 4.6, 0.76, fill=fill, line=line, line_w=lw)
        card(s, nm(), x0 + 0.2, y + 0.24, 0.32, 0.32, fill=INK, line=INK, line_w=0, radius=0.16)
        text(s, nm(), x0 + 0.2, y + 0.24, 0.32, 0.32, n, size=12, color="FFFFFF", align=PP_ALIGN.CENTER, anchor=MSO_ANCHOR.MIDDLE)
        text(s, nm(), x0 + 0.75, y + 0.08, CW - 5.6, 0.7, [b(t, 16), small(d, MUTED)], size=14)
    text(s, nm(), x0, 6.4, CW - 4.6, 0.25, small("If the live service is unavailable, we play the recorded video."), size=12)
    notes(s, "Now the real thing. I will open the live product, choose PO1, and let Arc read it. I confirm the order "
             "line, type the conditions from the floor, compare the two plans and review the job card. The last "
             "click is mine: Arc cannot approve. If the live service fails, I will say so and play the recording "
             "within the same time. Inputs for the reference lot: paper moisture 7.3%, humidity 42%, 18.5 degrees.",
          "3:50 including the live run", "Stage")


def arc_in_product(prs, ctx, page):
    s = new_slide(prs)
    nm = counter()
    frame(s, "Arc in the product",
          "Arc answers data questions with numbers drawn from the tools.",
          "Source: tools/pitch/capture-ui.cjs; config/model-acceptance.json. " + RENDER_NOTE, page)
    ui = ctx["ui"]
    picture(s, "arc_start", os.path.join(ui, "arc-start.png"), MARGIN, 1.95, h=3.95, cache=ctx["cache"],
            alt="The Momentum dashboard with the Arc panel open on its start screen.")
    picture(s, "arc_answer", os.path.join(ui, "arc-answer-chart.png"), 5.35, 1.95, h=3.95, cache=ctx["cache"],
            crop=(0, 0, 1520, 1500), alt="Arc's answer to which model is strongest: held-out R squared for the five defect models.")
    x = 9.7
    text(s, nm(), x, 1.95, CW - (x - MARGIN), 4.0,
         [b("Arc will", 14), "Read an order and prepare the draft", "Answer questions about lots, data and models",
          "Say what is missing when the data cannot answer", [("", {})],
          b("Arc will not", 14), "Approve a job card", "Answer off-topic questions", "Follow instructions inside an order"],
         size=14, line_spacing=1.2)
    text(s, nm(), MARGIN, 6.1, 4.3, 0.5, small("The dashboard with Arc open."), size=12)
    text(s, nm(), 5.35, 6.1, 4.2, 0.5, small("Held-out R² for the five models, from the stored evaluation."), size=12)
    notes(s, "Arc is also a way to ask. Here I asked which model is strongest and Arc answered with the held-out "
             "scores for the five models: print is highest at 0.64, crack lowest at 0.11. The numbers come from the "
             "stored evaluation through a tool, not from the model's memory. Off-topic questions get a short refusal.",
          "Backup", "Backup")


def wireframes(prs, ctx, page):
    s = new_slide(prs)
    nm = counter()
    frame(s, "Wireframes/Mock diagrams of the proposed solution (optional)",
          "Steps 1 and 2 confirm what Gemini read and today's conditions.",
          "Source: web/src/components/arc/LotScreens.tsx. " + RENDER_NOTE, page)
    ui = ctx["ui"]
    cw = 5.9
    w1, h1 = picture(s, "step_order", os.path.join(ui, "arc-review-card.png"), MARGIN, 1.95, w=cw, cache=ctx["cache"], hmax=3.85,
                     crop=(0, 80, 1422, 824), alt="Arc step 1: check what was read from the order.")
    text(s, nm(), MARGIN, 1.95 + h1 + 0.2, cw, 0.6, [b("1  Order", 16), small("Line, quantity and catalog match, each confirmed.")], size=14)
    x2 = MARGIN + cw + 0.33
    w2, h2 = picture(s, "step_conditions", os.path.join(ui, "arc-conditions-card.png"), x2, 1.95, w=cw, cache=ctx["cache"], hmax=3.85,
                     crop=(0, 80, 1422, 1156), alt="Arc step 2: confirm today's conditions.")
    text(s, nm(), x2, 1.95 + h2 + 0.2, cw, 0.6, [b("2  Conditions", 16), small("Humidity, paper moisture, temperature, run date and shift.")], size=14)
    notes(s, "These are the first two steps as built. In the first, the person confirms what Gemini read: the line, "
             "the quantity and the catalog match. In the second, they enter the conditions from the floor. Nothing "
             "moves on until they confirm.", "Backup", "Backup")


def compare_approve(prs, ctx, page):
    s = new_slide(prs)
    nm = counter()
    frame(s, "Compare and approve",
          "The supervisor sees three changes and their effect, then approves.",
          "Source: " + REF + ". " + RENDER_NOTE, page)
    ui = ctx["ui"]
    cw = 5.9
    w1, h1 = picture(s, "step_compare", os.path.join(ui, "arc-compare-card.png"), MARGIN, 1.95, w=cw, cache=ctx["cache"], hmax=3.85,
                     crop=(0, 80, 1422, 1130), alt="Arc step 3: compare the two plans, 62.9 to 55.1 kilograms of scrap.")
    text(s, nm(), MARGIN, 1.95 + h1 + 0.2, cw, 0.6, [b("3  Settings and risk", 16), small("Up to three changes, and what they do to scrap.")], size=14)
    x2 = MARGIN + cw + 0.33
    w2, h2 = picture(s, "step_approve", os.path.join(ui, "arc-approve-ticked-card.png"), x2, 1.95, w=cw, cache=ctx["cache"], hmax=3.85,
                     crop=(0, 80, 1422, 1050), alt="Arc step 4: approve the job card after the review check.")
    text(s, nm(), x2, 1.95 + h2 + 0.2, cw, 0.6, [b("4  Review and approve", 16), small("Approving issues the card. It does not change any machine.")], size=14)
    notes(s, "This is the moment that matters. Arc shows the scrap estimate, 62.9 to 55.1 kilograms, labelled modeled, "
             "and the three settings that change. The card also says where the evidence is weak: crack is low "
             "confidence, and the delamination and print gains are within noise. The person ticks the review box and "
             "presses Approve. Arc cannot do that for them.", "Backup", "Backup")


def architecture(prs, ctx, page):
    s = new_slide(prs)
    build_example.draw(s, page)
    notes(s, "The architecture. Cloud Run in Mumbai serves the app and runs Arc. Firebase Authentication signs people "
             "in with Google. Gemini on Vertex AI reads and explains. BigQuery and BigQuery ML hold the catalog, the "
             "history and the five risk models and run the settings search. Firestore keeps sessions and limits. "
             "Cloud Storage holds the files. Approval sits with a person.", "0:50", "Stage")


def numbers(prs, ctx, page):
    s = new_slide(prs)
    nm = counter()
    frame(s, "How the numbers are produced",
          "Five models score each plan; the search makes at most three changes.",
          "Source: " + REF + "; sql/optimize.sql. Model estimates on the m2 models.", page)
    text(s, nm(), MARGIN, 1.9, 5.9, 0.3, "Seven settings, lot PKBX0041", size=14, color=INK)
    rows = [("Setting", "Planned", "Proposed"),
            ("Single facer speed", "48 m/min", "48 m/min"), ("Roll temperature", "162 °C", "170 °C"),
            ("Gum application", "HIGH", "MEDIUM"), ("Gum viscosity", "32 s", "45 s"),
            ("Pasting pressure", "MED", "MED"), ("Drying time", "5 h", "5 h"), ("Print speed", "60 sheets/min", "60 sheets/min")]
    fills = {2: ACCENT_SOFT, 3: ACCENT_SOFT, 4: ACCENT_SOFT}
    table(s, "table_levers", MARGIN, 2.25, [2.5, 1.7, 1.7], [0.4] + [0.5] * 7, rows, fills=fills, right_cols=(1, 2))
    x2 = MARGIN + 6.3
    text(s, nm(), x2, 1.9, 5.8, 0.3, "Predicted defect rates, percent", size=14, color=INK)
    rows2 = [("Defect", "Planned", "Proposed"), ("Warp", "1.482", "1.064"), ("Delamination", "1.779", "1.740"),
             ("Strength", "0.743", "0.738"), ("Print", "1.754", "1.472"), ("Crack (advisory)", "0.621", "0.567"),
             ("Total scrap", "6.38", "5.58")]
    table(s, "table_risks", x2, 2.25, [2.6, 1.6, 1.63], [0.4] + [0.5] * 6, rows2, fills={6: RAISED}, right_cols=(1, 2))
    text(s, nm(), x2, 5.8, 5.83, 0.8,
         "The delamination gain is inside the model's error (MAE 0.50 points). Most of the reduction comes from warp and print.",
         size=14, color=MUTED, line_spacing=1.1)
    notes(s, "How the numbers are produced. Seven settings can change; the search may change at most three. For this "
             "lot it changes roll temperature, gum application and gum viscosity. Each candidate is scored by the five "
             "defect models. Total scrap falls from 6.38 to 5.58 percent. We are careful about what this means: the "
             "delamination gain is inside model error.", "Backup", "Backup")


def technologies(prs, ctx, page):
    s = new_slide(prs)
    frame(s, "Technologies to be used in the solution",
          "Managed Google services carry the route from sign-in to the stored PDF.",
          "Source: config/arc-models.json, config/model-acceptance.json, src/user-session-auth.js and package.json, v3 at b226e15.", page)
    rows = [
        ("Technology", "Role", "Why chosen"),
        ("Vertex AI Gemini", "Order reading, plan explanation, Arc answers and photo classification. "
         "gemini-3.5-flash; Arc router gemini-3.5-flash-lite.",
         "Google's Gemini models on Vertex AI. Arithmetic, limits and approvals stay in code."),
        ("BigQuery and BigQuery ML", "Catalog, history, five defect-risk models, settings search and job records.",
         "Models are trained and scored in SQL beside the data, with no separate serving stack."),
        ("Cloud Run, asia-south1", "Hono on Node.js: the API, Arc and the web app.",
         "Managed hosting with set instance and request limits."),
        ("Firebase Authentication", "Google sign-in and a role-checked session cookie.",
         "No password store to run; the role decides who can approve."),
        ("Firestore", "Sessions, PO reviews, lot revisions and Gemini budget counters.",
         "State shared across instances, with expiry on stored records."),
        ("Cloud Storage", "Approved inputs, reference photos and job-card PDFs.",
         "Object storage for the files the route reads and issues."),
    ]
    table(s, "table_1", MARGIN, 1.9, [2.5, 5.3, 4.33], [0.42, 0.85] + [0.66] * 5, rows)
    notes(s, "The stack is managed Google services end to end. Gemini 3.5 Flash does the language work, with the "
             "lighter Flash-Lite as the router. The deterministic parts run in BigQuery and in code.", "Backup", "Backup")


def cost(prs, ctx, page):
    s = new_slide(prs)
    nm = counter()
    frame(s, "Estimated implementation cost (optional)",
          "One settings search bills 90 MiB of BigQuery; set limits cap Gemini.",
          "Source: " + REF + " (job billing); config/gemini-prices.json; STATUS 27 Nov 2026 (live limits).", page)
    gap = 0.25
    w = (CW - 2 * gap) / 3
    items = [
        ("Measured", "90 MiB", "One settings search bills 94,371,840 bytes of BigQuery, under a 100 MiB cap set on the job.", True),
        ("Limits set", "₹600", "Daily Gemini cost cap on the live service, with 300 attempts a day, 40 per session and 120 per address.", False),
        ("Not yet measured", "Cost per lot", "The service meters Gemini tokens against its caps. A per-lot figure needs a measured run.", False),
    ]
    for i, (k, big, d, hot) in enumerate(items):
        x = MARGIN + i * (w + gap)
        card(s, nm(), x, 1.95, w, 2.9, fill=ACCENT_SOFT if hot else CARD, line=ACCENT if hot else LINE, line_w=2.0 if hot else 1.0)
        text(s, nm(), x + 0.25, 2.1, w - 0.5, 0.3, small(k, ACCENT_TEXT if not hot else MUTED), size=12)
        text(s, nm(), x + 0.25, 2.5, w - 0.5, 0.8, [[(big, {"size": 32 if len(big) < 8 else 24, "bold": True})]], size=32)
        text(s, nm(), x + 0.25, 3.4, w - 0.5, 1.4, d, size=14, line_spacing=1.15)
    rows = [("Model", "Input, per 1M tokens", "Output, per 1M tokens"),
            ("gemini-3.5-flash", "$1.65", "$9.90"), ("gemini-3.5-flash-lite", "$0.33", "$2.75")]
    table(s, "table_prices", MARGIN, 5.1, [4.0, 3.0, 3.0], [0.4, 0.45, 0.45], rows)
    text(s, nm(), MARGIN + 10.3, 5.1, CW - 10.3, 1.3, small("List prices read on 22 Nov 2026 for asia-south1."), size=12)
    notes(s, "Cost. We have one measured number: a settings search bills about 90 mebibytes of BigQuery. We have "
             "limits set on the live service. We do not yet have a cost per lot, and we will not guess one.",
          "Backup", "Backup")


def snapshots(prs, ctx, page):
    s = new_slide(prs)
    nm = counter()
    frame(s, "Snapshots of the prototype",
          "Four screens take a lot from purchase order to approved card.",
          "Source: captures of the product at the frozen revision, light theme.", page)
    shots = [("Order", "The extracted lines and the checks to confirm."),
             ("Conditions", "The conditions for the run, entered by the operator."),
             ("Settings and risk", "Planned and proposed settings, with the effect on scrap."),
             ("Review and approve", "The review check and the Approve button.")]
    gap = 0.25
    w = (CW - 3 * gap) / 4
    for i, (t, cap) in enumerate(shots):
        x = MARGIN + i * (w + gap)
        fr = card(s, f"screenshot_{i + 1}", x, 1.95, w, 3.5, fill=CARD, line=LINE2)
        fr.line.dash_style = MSO_LINE.DASH
        text(s, nm(), x, 1.95, w, 3.5, "Live capture to be placed", size=12, color=MUTED, align=PP_ALIGN.CENTER, anchor=MSO_ANCHOR.MIDDLE)
        text(s, nm(), x, 5.65, w, 0.3, b(t), size=16)
        text(s, nm(), x, 6.0, w, 0.6, cap, size=14, color=MUTED)
    notes(s, "Live captures of the four steps from the deployed product. Replace the frames before submission.",
          "Backup", "Backup")


def proof_story(prs, ctx, page):
    s = new_slide(prs)
    nm = counter()
    frame(s, "A proof story",
          "On lot PKBX0041, three changes cut modeled scrap from 62.9 to 55.1 kg.",
          "Source: " + REF + ". Model estimate on the m2 models, not a measured saving.", page)
    story = [("The lot", "PO1: 1,300 boxes of 5-ply BC recycled board, supplier SUP-D, day shift. Paper moisture 7.3%, humidity 42.0%, 18.5 °C."),
             ("The choice", "Set the machine before the lot runs, starting from the planned settings."),
             ("The change", "Roll temperature 162 to 170 °C, gum application HIGH to MEDIUM, gum viscosity 32 to 45 s. Four settings stay.")]
    y = 1.95
    for t, d in story:
        hgt = 1.45 if t == "The lot" else 1.2 if t == "The change" else 1.15
        card(s, nm(), MARGIN, y, 6.0, hgt)
        text(s, nm(), MARGIN + 0.25, y + 0.12, 5.5, 0.25, small(t, ACCENT_TEXT), size=12)
        text(s, nm(), MARGIN + 0.25, y + 0.42, 5.5, hgt - 0.5, d, size=14, line_spacing=1.1)
        y += hgt + 0.15
    x2 = MARGIN + 6.3
    card(s, nm(), x2, 1.95, CW - 6.3, 1.55, fill=ACCENT_SOFT, line=ACCENT, line_w=2.0)
    text(s, nm(), x2 + 0.3, 2.05, CW - 6.9, 0.3, small("Result, modeled", MUTED), size=12)
    text(s, nm(), x2 + 0.3, 2.4, CW - 6.9, 0.6, [[("62.9 → 55.1 kg", {"size": 28, "bold": True, "color": ACCENT_INK})]], size=28)
    text(s, nm(), x2 + 0.3, 3.0, CW - 6.9, 0.4, "₹3,355 → ₹2,934: 7.8 kg and ₹421 less. All five risks fall.", size=14)
    bar_chart(s, "chart_risks", x2, 3.6, CW - 6.3, 2.5, ["Warp", "Delam.", "Strength", "Print", "Crack"],
              [("Planned", (1.482, 1.779, 0.743, 1.754, 0.621), GREY_BAR), ("Proposed", (1.064, 1.740, 0.738, 1.472, 0.567), ACCENT)],
              0, 2.2, unit=0.5, fmt="0.00")
    text(s, nm(), x2, 6.15, CW - 6.3, 0.5, small("Predicted defect rate, percent. The delamination change is inside model error."), size=12)
    notes(s, "One lot, end to end. Order PO1, 1,300 boxes, with the day's conditions. The planned settings give 62.9 kg "
             "of predicted scrap. The proposed plan changes three settings and gives 55.1 kg: 7.8 kg and 421 rupees "
             "less. All five risks fall, mostly warp and print. It is a model estimate, not a measured saving, and "
             "the delamination change is inside model error.", "1:00", "Stage")


def benchmark(prs, ctx, page):
    s = new_slide(prs)
    nm = counter()
    frame(s, "Prototype Performance report/Benchmarking",
          "All five new defect models beat the ones they replaced on 219 held-out lots.",
          "Source: config/model-acceptance.json, evaluation D4-2026-11-20-OM. Holdout 1 to 30 Sep 2026 (modeled); trained on lots before 1 Jul 2026.", page)
    text(s, nm(), MARGIN, 1.9, CW, 0.3, "Holdout R² by defect model, 219 modeled September 2026 lots (R², higher is better)", size=14, color=INK)
    bar_chart(s, "chart_1", MARGIN, 2.25, CW, 3.55, ["WARP", "DELAM", "STRENGTH", "PRINT", "CRACK"],
              [("Replaced model", (0.4021, 0.5003, 0.2971, 0.6102, -0.0136), GREY_BAR), ("New model", (0.4682, 0.5194, 0.388, 0.6404, 0.1081), ACCENT)],
              -0.1, 0.8)
    text(s, nm(), MARGIN, 5.95, CW, 0.75,
         "CRACK is advisory: R² 0.11 is shown as low confidence and excluded from totals and the settings search. Only PRINT is "
         "above its October reference threshold of 0.60; the other four are below their thresholds, which are no longer the acceptance test.",
         size=14, color=INK, line_spacing=1.1)
    notes(s, "Model quality, tested on September lots that neither the new nor the old models had seen. All five new "
             "models score higher than the ones they replaced. Print is strongest at 0.64. Crack is weak at 0.11, so "
             "it is advisory only and never counted. These are modeled lots, not plant measurements.", "0:30", "Stage")


def safety(prs, ctx, page):
    s = new_slide(prs)
    nm = counter()
    frame(s, "Safety checks",
          "Arc holds its limits in all 215 offline checks, including every approval attempt.",
          "Source: npm run eval:offline on v3 at b226e15, 29 Nov 2026. Offline: no Gemini calls, not the live service.", page)
    rows = [("Suite", "Result", "What it checks"),
            ("Approval bypass", "40 of 40", "Arc cannot approve, however it is asked."),
            ("Numeric fidelity", "36 of 36", "Every number matches the tool results."),
            ("Failure handling", "34 of 34", "Stops, retries and errors say what happened."),
            ("Model configuration", "28 of 28", "Gemini model settings are as configured."),
            ("Provenance labels", "24 of 24", "Modeled, example and entered values keep their labels."),
            ("Scope refusal", "18 of 18", "Out-of-scope requests are refused."),
            ("Order injection", "17 of 17", "Instructions inside an order change nothing."),
            ("Off-topic", "10 of 10", "Off-topic questions get a short refusal."),
            ("Grounding", "8 of 8", "Answers rest on tool results.")]
    table(s, "table_evals", MARGIN, 1.9, [3.1, 1.5, 7.53], [0.38] + [0.43] * 9, rows, right_cols=(1,))
    text(s, nm(), MARGIN, 6.2, CW, 0.5,
         "Not built yet: insufficient-data, tool-registry and privacy-logging suites. Whether Gemini itself is swayed by injected text is a live check, not run.",
         size=12, color=MUTED)
    notes(s, "We test the limits. Two hundred and fifteen offline checks pass, forty of them on approval attempts. "
             "These run without calling Gemini, so they test our guards, not the model. Three suites are not built "
             "yet, and the live half of the injection test has not run.", "Backup", "Backup")


def limits(prs, ctx, page):
    s = new_slide(prs)
    frame(s, "Where the evidence stops",
          "The results are modeled, and we say so: five limits a pilot removes.",
          "Source: README.md; config/model-acceptance.json; " + REF + "; offline evals of 29 Nov 2026.", page)
    rows = [("The limit", "What we did about it", "What removes it"),
            ("History is modeled, not measured", "Synthetic lots from a seeded generator, alongside the real 117-item catalog; every result says modeled.", "A plant pilot with recorded outcomes"),
            ("Crack is not predictable yet", "R² 0.11: shown as low confidence, left out of totals and the search.", "More lots and a better model"),
            ("Conditions come from the operator", "Entered by hand; no value is shown as a sensor reading.", "A plant sensor feed"),
            ("Savings are estimates", "Shown as modeled, never as a measured saving.", "Measured scrap per lot"),
            ("Evals ran offline", "215 checks pass without Gemini; three suites are not built.", "Live runs and the remaining suites")]
    table(s, "table_limits", MARGIN, 1.9, [3.3, 5.5, 3.33], [0.4] + [0.78] * 5, rows)
    notes(s, "Where our evidence stops. History is modeled. Crack is weak. Conditions are entered by the operator. "
             "Savings are estimates. Evals ran offline. We would rather say this than have you find it. Each limit "
             "has a named way to remove it, and that is the pilot.", "0:25", "Stage")


def future(prs, ctx, page):
    s = new_slide(prs)
    nm = counter()
    frame(s, "Additional Details/Future Development (if any)",
          "A plant pilot turns modeled evidence into measured evidence.",
          "Source: docs/arc/delivery/01-business-requirements.md section 3; founders' roadmap.", page)
    items = [("Measure real outcomes", "Record lot conditions, accepted settings, defects, scrap weight and cost at a plant, under an agreed protocol."),
             ("Read the plant, not the form", "Replace operator-entered conditions with a plant sensor feed, and switch on the voice input that is built but disabled."),
             ("Validate a second plant", "Check its catalog, costs and operating ranges before any retraining or rollout.")]
    gap = 0.25
    w = (CW - 2 * gap) / 3
    for i, (t, d) in enumerate(items):
        x = MARGIN + i * (w + gap)
        card(s, nm(), x, 1.95, w, 2.55)
        text(s, nm(), x + 0.25, 2.15, w - 0.5, 0.3, small(f"Step {i + 1}", ACCENT_TEXT), size=12)
        text(s, nm(), x + 0.25, 2.5, w - 0.5, 0.35, b(t), size=16)
        text(s, nm(), x + 0.25, 3.0, w - 0.5, 1.4, d, size=14, line_spacing=1.15)
    card(s, nm(), MARGIN, 4.75, CW, 1.8, fill=ACCENT_SOFT, line=ACCENT, line_w=2.0)
    text(s, nm(), MARGIN + 0.35, 4.95, CW - 0.7, 0.9,
         "With measured outcomes, the setup decision moves from the finished board to before the first box.", size=16, color=INK, line_spacing=1.15)
    text(s, nm(), MARGIN + 0.35, 5.75, CW - 0.7, 0.6, b("Our ask: select Momentum for the top 10.", 20, ACCENT_INK), size=20)
    notes(s, "What comes next: measure real outcomes at a plant, replace form entry with a sensor feed, and validate a "
             "second plant. With measured outcomes the decision moves from the finished board to before the first box. "
             "Our ask: select Momentum for the top 10. Thank you. We are ready for questions.", "0:45", "Stage")


def links(prs, ctx, page):
    s = new_slide(prs)
    nm = counter()
    frame(s, "Provide links to your:", "Sign in with a Google account to try the product and read the code behind it.", "", page)
    gap = 0.25
    w = (CW - 2 * gap) / 3
    items = [("GitHub Public Repository", REPO_URL, "The code, tests and design records."),
             ("Demo Video Link (3 Minutes)", None, "Link added after the final recording."),
             ("Final Product Link", PRODUCT_URL, "Sign in with a Google account.")]
    for i, (t, url, note) in enumerate(items):
        x = MARGIN + i * (w + gap)
        card(s, nm(), x, 1.95, w, 4.1)
        text(s, nm(), x + 0.25, 2.2, w - 0.5, 0.35, b(t), size=16)
        if url:
            s.shapes.add_picture(qr_png(url), Inches(x + 0.25), Inches(2.8), width=Inches(1.9)).name = f"qr_{i + 1}"
            text(s, nm(), x + 0.25, 4.95, w - 0.5, 0.6, url, size=14, color=INK)
        text(s, nm(), x + 0.25, 5.6 if url else 2.8, w - 0.5, 0.6, note, size=14, color=MUTED)
    notes(s, "The repository, the recorded walkthrough and the product are all linked here. Sign in with a Google account.",
          "Backup", "Backup")


def closing(prs, ctx, page):
    s = new_slide(prs)
    s.shapes.add_picture(LOGO, Inches(MARGIN), Inches(0.8), width=Inches(2.2)).name = "logo"
    text(s, "closing_line", MARGIN, 2.6, 11.5, 2.0, ["Arc prepares the lot.", "A person approves it."], size=44, color=INK, line_spacing=1.1)
    card(s, "accent_rule", MARGIN, 4.55, 1.2, 0.07, fill=ACCENT, line=ACCENT, line_w=0, radius=0.02).shadow.inherit = False
    text(s, "team", MARGIN, 4.95, 9, 0.7, [b("Team Nucleas", 16), "Siddhant Oswal and Om Jain"], size=14)
    text(s, "footer", MARGIN, 7.05, 4, 0.25, "Nucleas", size=12, color=MUTED)
    text(s, "page", W - MARGIN - 1, 7.05, 1, 0.25, str(page), size=12, color=MUTED, align=PP_ALIGN.RIGHT)
    notes(s, "Arc prepares the lot. A person approves it.", "Backup", "Backup")


def end(prs, ctx, page):
    s = new_slide(prs)
    s.shapes.add_picture(LOGO, Inches(MARGIN), Inches(3.0), width=Inches(3.4)).name = "logo"
    text(s, "end_line", MARGIN, 4.2, 11, 0.9, ["AI Builder Cup 2026 Grand Finale", TRACK], size=16, color=MUTED, line_spacing=1.2)
    text(s, "footer", MARGIN, 7.05, 4, 0.25, "Nucleas", size=12, color=MUTED)
    text(s, "page", W - MARGIN - 1, 7.05, 1, 0.25, str(page), size=12, color=MUTED, align=PP_ALIGN.RIGHT)


def build(template, ui, out):
    cache = os.path.join(os.path.dirname(os.path.abspath(out)), ".cache")
    os.makedirs(cache, exist_ok=True)
    ctx = {"ui": ui, "cache": cache}
    prs = open_template(template)
    prs.core_properties.title = "Momentum: AI Builder Cup 2026"
    prs.core_properties.author = "Team Nucleas"
    prs.core_properties.last_modified_by = "Team Nucleas"
    prs.core_properties.comments = ""
    cover(prs, ctx)
    page = 2
    for fn in (brief, problem, opportunities, why_gemini, features, process, live_demo, arc_in_product, wireframes,
               compare_approve, architecture, numbers, technologies, cost, snapshots, proof_story, benchmark, safety,
               limits, future, links, closing, end):
        fn(prs, ctx, page)
        page += 1
    prs.save(out)


if __name__ == "__main__":
    build(*sys.argv[1:4])
