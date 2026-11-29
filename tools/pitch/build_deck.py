"""Build the AI Builder Cup submission deck.

Usage: python3 tools/pitch/build_deck.py <template.pptx> <out.pptx>

The organisers' template is an argument because it is not stored in the repository.
Every figure on a slide is taken from the facts recorded in docs/arc/pitch/DECK-PLAN-v2.md.
"""
import io
import os
import sys

import qrcode
from pptx.chart.data import CategoryChartData
from pptx.enum.chart import XL_CHART_TYPE, XL_LABEL_POSITION, XL_LEGEND_POSITION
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
CW = W - 2 * MARGIN  # content width

REPO_URL = "https://github.com/SiddhantOswal/Momentum"
PRODUCT_URL = "https://momentum-ai.cloud.run"
TRACK = "Manufacturing: Intelligent Operations & Industrial Efficiency"
PROBLEM = ("Plant staff set machine conditions before they see the finished board, so avoidable defects "
           "and scrap appear only after the lot has run.")


def b(s, size=16, color=INK):
    """A semibold paragraph."""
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
    n = iter(range(1, 200))
    return lambda: f"body_{next(n)}"


# ---------------------------------------------------------------- slides

def cover(prs):
    s = new_slide(prs)
    nm = counter()
    card(s, "accent_dot", MARGIN, 0.42, 0.09, 0.09, fill=ACCENT, line=ACCENT, line_w=0, radius=0.02)
    text(s, "label", MARGIN + 0.2, 0.34, 6, 0.25, "Team Details", size=12, color=MUTED)
    s.shapes.add_picture(LOGO, Inches(MARGIN), Inches(1.0), width=Inches(2.6)).name = "logo"
    text(s, "headline", MARGIN, 2.0, 6.5, 2.6,
         ["Every job read,", "risk-scored and approved", "before it reaches the line."], size=34, color=INK,
         line_spacing=1.1)
    text(s, nm(), MARGIN, 5.15, 6.2, 0.9,
         [b("Momentum, with Arc", 16), small(TRACK)], size=14)
    # Template fields
    card(s, nm(), 7.35, 1.0, 5.38, 5.15)
    fx, fw = 7.75, 4.6
    fields = [("Team name:", "Nucleas"), ("Team leader name:", "Siddhant Oswal"), ("Team member:", "Om Jain")]
    y = 1.35
    for k, v in fields:
        text(s, nm(), fx, y, fw, 0.25, k, size=12, color=MUTED)
        text(s, nm(), fx, y + 0.28, fw, 0.35, [[(v, {"size": 16, "bold": True})]], size=16)
        y += 0.95
    rule(s, fx, 4.25, fx + fw, 4.25)
    text(s, nm(), fx, 4.45, fw, 0.25, "Problem Statement:", size=12, color=MUTED)
    text(s, nm(), fx, 4.78, fw, 1.6, PROBLEM, size=14, line_spacing=1.15)
    text(s, "footer", MARGIN, 7.05, 4, 0.25, "Nucleas", size=12, color=MUTED)
    text(s, "page", W - MARGIN - 1, 7.05, 1, 0.25, "1", size=12, color=MUTED, align=PP_ALIGN.RIGHT)


def brief(prs, page):
    s = new_slide(prs)
    nm = counter()
    frame(s, "Brief about the idea",
          "Arc turns a purchase order into a job card, and a person approves it.",
          "Source: README.md; config/model-acceptance.json; offline evals run 29 Nov 2026 at b226e15; "
          "problem statement from the founders.", page)
    gap = 0.2
    w3 = (CW - 2 * gap) / 3
    w2 = (CW - gap) / 2
    items = [
        (MARGIN, 1.95, w3, 2.3, "The problem", PROBLEM),
        (MARGIN + w3 + gap, 1.95, w3, 2.3, "The solution",
         "Momentum reads the order, matches it to the 117-item catalog, estimates five defect risks and "
         "searches settings within operating limits. Arc runs the route in a conversation."),
        (MARGIN + 2 * (w3 + gap), 1.95, w3, 2.3, "The proof",
         "All five new defect models beat the ones they replaced on 219 modeled lots held out from "
         "training. 215 offline safety checks pass."),
        (MARGIN, 4.45, w2, 2.1, "The scope",
         "Corrugated board, with a real 117-item catalog and modeled, synthetic production history. "
         "Approved purchase-order samples. It does not control any machine."),
        (MARGIN + w2 + gap, 4.45, w2, 2.1, "The next step",
         "Measure real outcomes at a plant pilot: conditions, accepted settings, defects and scrap "
         "weight, recorded under an agreed protocol."),
    ]
    for x, y, w, h, title, body in items:
        card(s, nm(), x, y, w, h)
        text(s, nm(), x + 0.25, y + 0.2, w - 0.5, 0.3, title, size=12, color=ACCENT_TEXT)
        text(s, nm(), x + 0.25, y + 0.55, w - 0.5, h - 0.7, body, size=14, line_spacing=1.15)


def opportunities(prs, page):
    s = new_slide(prs)
    nm = counter()
    frame(s, "Opportunities",
          "Momentum automates the preparation and leaves the approval to a person.",
          "Source: README.md; docs/arc/delivery/01-business-requirements.md; evals/numeric-fidelity.test.js "
          "at b226e15.", page)
    gap = 0.25
    w = (CW - 2 * gap) / 3
    cols = [
        ("How different is it from any of the other existing ideas?",
         "It does not stop at a risk score. It checks the order against the catalog, searches settings "
         "within operating limits, explains the result and ends in a stored, approved job card."),
        ("How will it be able to solve the problem?",
         "The risk estimates and the settings search run before the lot, while a change is still free. "
         "BigQuery and code produce every number. Gemini only reads the order and explains."),
        ("USP of the proposed solution",
         "One supervised route from purchase order to approved card. Arc runs it in a few messages, "
         "the dashboard runs it step by step, and both call the same backend commands."),
    ]
    for i, (q, a) in enumerate(cols):
        x = MARGIN + i * (w + gap)
        card(s, nm(), x, 1.95, w, 4.6)
        bar = card(s, nm(), x + 0.25, 2.2, 0.5, 0.06, fill=ACCENT, line=ACCENT, line_w=0, radius=0.02)
        bar.shadow.inherit = False
        text(s, nm(), x + 0.25, 2.5, w - 0.5, 0.9, q, size=12, color=MUTED)
        text(s, nm(), x + 0.25, 3.35, w - 0.5, 3.0, a, size=18, line_spacing=1.2)


def features(prs, page):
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


def process(prs, page):
    s = new_slide(prs)
    nm = counter()
    frame(s, "Process flow diagram or Use-case diagram",
          "Ten stages take an order to a job card; only a person can approve it.",
          "Source: docs/arc/delivery/01-business-requirements.md section 1; README.md; problem statement "
          "from the founders.", page)
    # Today
    text(s, nm(), MARGIN, 1.9, 2, 0.25, "Today", size=12, color=MUTED)
    today = ["Set the machine conditions", "Run the lot", "Defects and scrap appear"]
    bw, bh, y0 = 2.6, 0.62, 2.2
    for i, t in enumerate(today):
        x = MARGIN + i * (bw + 0.5)
        card(s, nm(), x, y0, bw, bh, fill=RAISED, line=LINE)
        text(s, nm(), x + 0.15, y0, bw - 0.3, bh, t, size=14, color=MUTED, anchor=MSO_ANCHOR.MIDDLE)
        if i < 2:
            arrow(s, "arrow_today", x + bw + 0.05, y0 + bh / 2, x + bw + 0.45, y0 + bh / 2, color=LINE2)
    # With Momentum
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
        num = card(s, nm(), x + 0.15, y + 0.15, 0.32, 0.32, fill=INK, line=INK, line_w=0, radius=0.16)
        text(s, nm(), x + 0.15, y + 0.15, 0.32, 0.32, str(i + 1), size=12, color="FFFFFF", align=PP_ALIGN.CENTER,
             anchor=MSO_ANCHOR.MIDDLE)
        text(s, nm(), x + 0.15, y + 0.55, w - 0.3, 0.6, t, size=14, line_spacing=1.05)
        if i % 5 < 4:
            arrow(s, "arrow_stage", x + w + 0.02, y + h / 2, x + w + gap - 0.02, y + h / 2, color=MUTED)
    text(s, nm(), MARGIN, 6.42, 8, 0.25, small("Yellow: Gemini. Black outline: a person decides."), size=12,
         color=MUTED)


def wireframes(prs, page):
    s = new_slide(prs)
    nm = counter()
    frame(s, "Wireframes/Mock diagrams of the proposed solution (optional)",
          "Four steps guide a lot from the order to the approved card.",
          "Source: web/src/components/m/Stepper.tsx and arc/LotScreens.tsx, v3 at b226e15. "
          "Schematic; built screens are on slide 9.", page)
    steps = [
        ("1  Order", "Check what was read from the order.", "rows"),
        ("2  Conditions", "Confirm the conditions for the run.", "fields"),
        ("3  Settings and risk", "Compare the current and the proposed settings.", "compare"),
        ("4  Review and approve", "Tick the review check, then approve.", "approve"),
    ]
    gap = 0.25
    w = (CW - 3 * gap) / 4
    for i, (t, cap, kind) in enumerate(steps):
        x = MARGIN + i * (w + gap)
        card(s, nm(), x, 1.95, w, 3.55)
        # step tabs
        for j in range(4):
            tab = card(s, nm(), x + 0.2 + j * ((w - 0.4) / 4), 2.12, (w - 0.4) / 4 - 0.05, 0.05,
                       fill=ACCENT if j == i else LINE, line=ACCENT if j == i else LINE, line_w=0, radius=0.02)
            tab.shadow.inherit = False
        bar(s, nm, x + 0.2, 2.4, w * 0.55, 0.14, INK)
        bar(s, nm, x + 0.2, 2.65, w * 0.8, 0.09, LINE2)
        yy = 3.0
        if kind == "rows":
            for k in range(4):
                bar(s, nm, x + 0.2, yy, w * 0.3, 0.09, LINE2)
                bar(s, nm, x + w * 0.5, yy, w * 0.3, 0.09, INK)
                rule(s, x + 0.2, yy + 0.22, x + w - 0.2, yy + 0.22)
                yy += 0.36
            check(s, nm, x + 0.2, 4.55, w - 0.4)
            button(s, nm, x + 0.2, 4.95, 1.15, ACCENT)
        elif kind == "fields":
            for k in range(3):
                bar(s, nm, x + 0.2, yy, w * 0.35, 0.09, LINE2)
                card(s, nm(), x + 0.2, yy + 0.18, w - 0.4, 0.32, fill=BG, line=LINE)
                yy += 0.62
            button(s, nm, x + 0.2, 4.95, 1.15, ACCENT)
        elif kind == "compare":
            for k in range(3):
                bar(s, nm, x + 0.2, yy, w * 0.3, 0.09, INK)
                bar(s, nm, x + w * 0.45, yy, w * 0.14, 0.09, LINE2)
                arrow(s, "arrow_wf", x + w * 0.62, yy + 0.045, x + w * 0.72, yy + 0.045, color=MUTED, width=1.0)
                bar(s, nm, x + w * 0.76, yy, w * 0.14, 0.09, ACCENT)
                rule(s, x + 0.2, yy + 0.22, x + w - 0.2, yy + 0.22)
                yy += 0.36
            bar(s, nm, x + 0.2, 4.2, w * 0.75, 0.09, LINE2)
            bar(s, nm, x + 0.2, 4.4, w * 0.6, 0.09, LINE2)
            button(s, nm, x + 0.2, 4.95, 1.15, ACCENT)
        else:
            for k in range(3):
                bar(s, nm, x + 0.2, yy, w * 0.3, 0.09, LINE2)
                bar(s, nm, x + w * 0.45, yy, w * 0.4, 0.09, INK)
                rule(s, x + 0.2, yy + 0.22, x + w - 0.2, yy + 0.22)
                yy += 0.36
            check(s, nm, x + 0.2, 4.3, w - 0.4)
            button(s, nm, x + 0.2, 4.85, 1.35, INK)
        text(s, nm(), x, 5.7, w, 0.3, b(t), size=16)
        text(s, nm(), x, 6.05, w, 0.6, cap, size=14, color=MUTED)


def bar(s, nm, x, y, w, h, color):
    r = card(s, nm(), x, y, w, h, fill=color, line=color, line_w=0, radius=0.03)
    r.shadow.inherit = False
    return r


def check(s, nm, x, y, w):
    card(s, nm(), x, y, w, 0.34, fill=CARD, line=LINE2)
    card(s, nm(), x + 0.1, y + 0.08, 0.18, 0.18, fill=CARD, line=LINE2, radius=0.04)
    bar(s, nm, x + 0.4, y + 0.125, w * 0.6, 0.09, LINE2)


def button(s, nm, x, y, w, color):
    card(s, nm(), x, y, w, 0.36, fill=color, line=color, line_w=0, radius=0.1)


def architecture(prs, page):
    s = new_slide(prs)
    build_example.draw(s, page)


def technologies(prs, page):
    s = new_slide(prs)
    frame(s, "Technologies to be used in the solution",
          "Managed Google services carry the route from sign-in to the stored PDF.",
          "Source: config/arc-models.json, config/model-acceptance.json, src/user-session-auth.js and "
          "package.json, v3 at b226e15.", page)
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
    widths = [2.5, 5.3, 4.33]
    tbl = table(s, "table_1", MARGIN, 1.9, widths, [0.42, 0.85] + [0.66] * 5, rows)
    return tbl


def table(slide, name, x, y, widths, heights, rows):
    shape = slide.shapes.add_table(len(rows), len(widths), Inches(x), Inches(y), Inches(sum(widths)),
                                   Inches(sum(heights)))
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
            cell.fill.fore_color.rgb = rgb(CARD if i else BG)
            cell.margin_left = cell.margin_right = Inches(0.12)
            cell.margin_top = cell.margin_bottom = Inches(0.05)
            cell.vertical_anchor = MSO_ANCHOR.MIDDLE
            tf = cell.text_frame
            tf.word_wrap = True
            p = tf.paragraphs[0]
            r = p.add_run()
            r.text = val
            r.font.name = FONT
            header = i == 0
            r.font.size = Pt(12 if header else 14)
            r.font.bold = (not header) and j == 0
            r.font.color.rgb = rgb(MUTED if header else INK)
            tcPr = cell._tc.get_or_add_tcPr()
            # schema order: lnL, lnR, lnT, lnB, then the fill. Only a bottom hairline is drawn.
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


def snapshots(prs, page):
    s = new_slide(prs)
    nm = counter()
    frame(s, "Snapshots of the prototype",
          "Four screens take a lot from purchase order to approved card.",
          "Source: screenshots of the product at the frozen revision, light theme.", page)
    shots = [("Order", "The extracted lines and the checks to confirm."),
             ("Conditions", "The conditions for the run, with their source."),
             ("Settings and risk", "Current and proposed settings, with the trade-off."),
             ("Review and approve", "The review check and the Approve button.")]
    gap = 0.25
    w = (CW - 3 * gap) / 4
    for i, (t, cap) in enumerate(shots):
        x = MARGIN + i * (w + gap)
        fr = card(s, f"screenshot_{i + 1}", x, 1.95, w, 3.5, fill=CARD, line=LINE2)
        fr.line.dash_style = MSO_LINE.DASH
        text(s, nm(), x, 1.95, w, 3.5, "Screenshot to be added", size=12, color=MUTED, align=PP_ALIGN.CENTER,
             anchor=MSO_ANCHOR.MIDDLE)
        text(s, nm(), x, 5.65, w, 0.3, b(t), size=16)
        text(s, nm(), x, 6.0, w, 0.6, cap, size=14, color=MUTED)


def benchmark(prs, page):
    s = new_slide(prs)
    nm = counter()
    frame(s, "Prototype Performance report/Benchmarking",
          "All five new defect models beat the ones they replaced on 219 held-out lots.",
          "Source: config/model-acceptance.json, evaluation D4-2026-11-20-OM. Holdout 1 to 30 Sep 2026 "
          "(modeled); trained on lots before 1 Jul 2026.", page)
    text(s, nm(), MARGIN, 1.9, CW, 0.3,
         "Holdout R² by defect model, 219 modeled September 2026 lots (R², higher is better)", size=14, color=INK)
    cd = CategoryChartData()
    cd.categories = ["WARP", "DELAM", "STRENGTH", "PRINT", "CRACK"]
    cd.add_series("Replaced model", (0.4021, 0.5003, 0.2971, 0.6102, -0.0136))
    cd.add_series("New model", (0.4682, 0.5194, 0.388, 0.6404, 0.1081))
    gf = s.shapes.add_chart(XL_CHART_TYPE.COLUMN_CLUSTERED, Inches(MARGIN), Inches(2.25), Inches(CW), Inches(3.55), cd)
    gf.name = "chart_1"
    ch = gf.chart
    ch.font.name = FONT
    ch.font.size = Pt(12)
    ch.font.color.rgb = rgb(MUTED)
    ch.has_legend = True
    ch.legend.position = XL_LEGEND_POSITION.TOP
    ch.legend.include_in_layout = False
    ch.legend.font.size = Pt(12)
    plot = ch.plots[0]
    plot.gap_width = 70
    plot.overlap = -10
    for ser, color in zip(plot.series, ("7E8995", ACCENT)):
        ser.format.fill.solid()
        ser.format.fill.fore_color.rgb = rgb(color)
        ser.invert_if_negative = False
    plot.has_data_labels = True
    dl = plot.data_labels
    dl.number_format = "0.00"
    dl.number_format_is_linked = False
    dl.position = XL_LABEL_POSITION.OUTSIDE_END
    dl.font.size = Pt(12)
    dl.font.color.rgb = rgb(INK)
    va = ch.value_axis
    va.minimum_scale, va.maximum_scale, va.major_unit = -0.1, 0.8, 0.1
    va.has_major_gridlines = False
    va.visible = False
    ca = ch.category_axis
    ca.format.line.color.rgb = rgb(LINE2)
    ca.tick_labels.font.size = Pt(12)
    from pptx.enum.chart import XL_TICK_LABEL_POSITION
    ca.tick_label_position = XL_TICK_LABEL_POSITION.LOW
    text(s, nm(), MARGIN, 5.95, CW, 0.75,
         "CRACK is advisory: R² 0.11 is shown as low confidence and excluded from totals and the settings search. "
         "Only PRINT is above its October reference threshold of 0.60; the other four are below their "
         "thresholds, which are no longer the acceptance test.", size=14, color=INK, line_spacing=1.1)


def future(prs, page):
    s = new_slide(prs)
    nm = counter()
    frame(s, "Additional Details/Future Development (if any)",
          "A plant pilot turns modeled evidence into measured evidence.",
          "Source: docs/arc/delivery/01-business-requirements.md section 3; founders' roadmap.", page)
    items = [
        ("Measure real outcomes", "Record lot conditions, accepted settings, defects, scrap weight and cost at a "
         "plant, under an agreed protocol."),
        ("Read the plant, not the form", "Replace operator-entered conditions with a plant sensor feed, and "
         "switch on the voice input that is built but disabled."),
        ("Validate a second plant", "Check its catalog, costs and operating ranges before any retraining "
         "or rollout."),
    ]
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
         "With measured outcomes, the setup decision moves from the finished board to before the first box.",
         size=16, color=INK, line_spacing=1.15)
    text(s, nm(), MARGIN + 0.35, 5.75, CW - 0.7, 0.6, b("Our ask: select Momentum for the top 10.", 20, ACCENT_INK),
         size=20)


def qr_png(url):
    img = qrcode.make(url, box_size=8, border=1, error_correction=qrcode.constants.ERROR_CORRECT_M)
    img = img.convert("RGB")
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    buf.seek(0)
    return buf


def links(prs, page):
    s = new_slide(prs)
    nm = counter()
    frame(s, "Provide links to your:",
          "Sign in with a Google account to try the product and read the code behind it.",
          "", page)
    gap = 0.25
    w = (CW - 2 * gap) / 3
    items = [
        ("GitHub Public Repository", REPO_URL, "The code, tests and design records."),
        ("Demo Video Link (3 Minutes)", None, "Link added after the final recording."),
        ("Final Product Link", PRODUCT_URL, "Sign in with a Google account."),
    ]
    for i, (t, url, note) in enumerate(items):
        x = MARGIN + i * (w + gap)
        card(s, nm(), x, 1.95, w, 4.1)
        text(s, nm(), x + 0.25, 2.2, w - 0.5, 0.35, b(t), size=16)
        if url:
            s.shapes.add_picture(qr_png(url), Inches(x + 0.25), Inches(2.8), width=Inches(1.9)).name = f"qr_{i + 1}"
            text(s, nm(), x + 0.25, 4.95, w - 0.5, 0.6, url, size=14, color=INK)
        text(s, nm(), x + 0.25, 5.6 if url else 2.8, w - 0.5, 0.6, note, size=14, color=MUTED)


def closing(prs, page):
    s = new_slide(prs)
    s.shapes.add_picture(LOGO, Inches(MARGIN), Inches(0.8), width=Inches(2.2)).name = "logo"
    text(s, "closing_line", MARGIN, 2.6, 11.5, 2.0, ["Arc prepares the lot.", "A person approves it."], size=44,
         color=INK, line_spacing=1.1)
    card(s, "accent_rule", MARGIN, 4.55, 1.2, 0.07, fill=ACCENT, line=ACCENT, line_w=0, radius=0.02).shadow.inherit = False
    text(s, "team", MARGIN, 4.95, 9, 0.7, [b("Team Nucleas", 16), "Siddhant Oswal and Om Jain"], size=14)
    text(s, "footer", MARGIN, 7.05, 4, 0.25, "Nucleas", size=12, color=MUTED)
    text(s, "page", W - MARGIN - 1, 7.05, 1, 0.25, str(page), size=12, color=MUTED, align=PP_ALIGN.RIGHT)


def end(prs, page):
    s = new_slide(prs)
    s.shapes.add_picture(LOGO, Inches(MARGIN), Inches(3.0), width=Inches(3.4)).name = "logo"
    text(s, "end_line", MARGIN, 4.2, 11, 0.9,
         ["AI Builder Cup 2026 Grand Finale", TRACK], size=16, color=MUTED, line_spacing=1.2)
    text(s, "footer", MARGIN, 7.05, 4, 0.25, "Nucleas", size=12, color=MUTED)
    text(s, "page", W - MARGIN - 1, 7.05, 1, 0.25, str(page), size=12, color=MUTED, align=PP_ALIGN.RIGHT)


def build(template, out):
    prs = open_template(template)
    prs.core_properties.title = "Momentum: AI Builder Cup 2026"
    prs.core_properties.author = "Team Nucleas"
    cover(prs)
    page = 2
    for fn in (brief, opportunities, features, process, wireframes, architecture, technologies, snapshots,
               benchmark, future, links, closing, end):
        fn(prs, page)
        page += 1
    prs.save(out)


if __name__ == "__main__":
    build(sys.argv[1], sys.argv[2])
