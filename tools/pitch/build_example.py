"""Build the example slide (template slide 8, architecture) for approval.

Usage: python3 tools/pitch/build_example.py <template.pptx> <out.pptx>
The template path is an argument because the organisers' file is not stored in the repository.
"""
import sys

from pptx.enum.text import MSO_ANCHOR
from pptx.enum.text import PP_ALIGN
from pptx.util import Inches, Pt

from deck_lib import (ACCENT, ACCENT_INK, ACCENT_SOFT, INK, LINE, MUTED, arrow, card, frame, new_slide,
                      open_template, rgb, text)

LABEL = "Architecture diagram of the proposed solution"
HEADLINE = "Gemini reads and explains; BigQuery decides the risks and settings."
SOURCE = ("Source: config/arc-models.json, config/arc.json, README.md and src/ in the Momentum repository, "
          "v3 at b226e15, 28 Nov 2026.")


def semibold(s, size=16, color=INK):
    return [(s, {"size": size, "bold": True, "color": color})]


def draw(s, page):
    """Draw the architecture slide on an existing blank slide."""
    frame(s, LABEL, HEADLINE, SOURCE, page=page)

    ax, aw = 0.6, 2.4
    bx, bw = 3.85, 3.3
    cx, cw = 8.1, 4.63
    n = iter(range(1, 60))
    nm = lambda: f"body_{next(n)}"

    # Column A: people
    card(s, nm(), ax, 1.95, aw, 1.75)
    text(s, nm(), ax + 0.2, 2.12, aw - 0.4, 1.5, [semibold("Plant staff"),
         "Landing page, Google sign-in, dashboard and the Arc panel."], size=14, line_spacing=1.15)
    card(s, nm(), ax, 4.8, aw, 1.75, line=INK, line_w=1.5)
    text(s, nm(), ax + 0.2, 4.97, aw - 0.4, 1.5, [semibold("Human approval"),
         "Ticks the review check and presses Approve. Arc has no approve tool."], size=14, line_spacing=1.15)

    # Column B: Firebase and Cloud Run
    card(s, nm(), bx, 1.95, bw, 0.85)
    text(s, nm(), bx + 0.2, 2.07, bw - 0.4, 0.65, [semibold("Firebase Authentication", 16),
         "Google sign-in, session cookie"], size=12, color=MUTED)
    card(s, nm(), bx, 2.95, bw, 3.6)
    text(s, nm(), bx + 0.2, 3.1, bw - 0.4, 0.35, [semibold("Cloud Run, asia-south1")])
    rows = [("Checks", "Request size, session owner and same-origin writes."),
            ("Runs Arc", "17 tools and at most 2 model calls a turn."),
            ("Guards approval", "Only the manager and supervisor roles can approve.")]
    for i, (k, v) in enumerate(rows):
        y = 3.6 + i * 0.98
        rule = s.shapes.add_connector(1, Inches(bx + 0.2), Inches(y - 0.08), Inches(bx + bw - 0.2), Inches(y - 0.08))
        rule.name = "divider"
        rule.line.color.rgb = rgb(LINE)
        rule.line.width = Pt(1)
        text(s, nm(), bx + 0.2, y, bw - 0.4, 0.85, [[(k, {"size": 12, "color": MUTED})], v],
             size=14, line_spacing=1.1)

    # Column C: Gemini (the accent), BigQuery, state and files
    card(s, nm(), cx, 1.95, cw, 1.55, fill=ACCENT_SOFT, line=ACCENT, line_w=2.25)
    text(s, nm(), cx + 0.25, 2.1, cw - 0.5, 1.3, [semibold("Vertex AI Gemini", 16, ACCENT_INK),
         "Reads the purchase order, explains the plan, answers Arc questions and classifies approved photos.",
         [("gemini-3.5-flash; Arc router: gemini-3.5-flash-lite", {"size": 12, "color": MUTED})]],
         size=14, color=INK)
    card(s, nm(), cx, 3.7, cw, 1.4)
    text(s, nm(), cx + 0.25, 3.85, cw - 0.5, 1.15, [semibold("BigQuery and BigQuery ML"),
         "117-item catalog, modeled history, five defect-risk models, constrained settings search and job records."],
         size=14)
    card(s, nm(), cx, 5.3, cw, 1.25)
    half = cw / 2
    text(s, nm(), cx + 0.25, 5.43, half - 0.4, 1.0, [semibold("Firestore", 16),
         "Sessions, PO reviews, lot revisions, Gemini budget"], size=12, color=INK)
    text(s, nm(), cx + half + 0.15, 5.43, half - 0.4, 1.0, [semibold("Cloud Storage", 16),
         "Approved inputs and photos, job-card PDFs"], size=12, color=INK)
    sep = s.shapes.add_connector(1, Inches(cx + half), Inches(5.45), Inches(cx + half), Inches(6.4))
    sep.name = "divider"
    sep.line.color.rgb = rgb(LINE)
    sep.line.width = Pt(1)

    # Arrows and their labels
    def link(x1, y1, x2, y2, label, ly):
        arrow(s, f"arrow_{label}", x1, y1, x2, y2, color=MUTED)
        text(s, nm(), min(x1, x2) + 0.05, ly, abs(x2 - x1) - 0.1, 0.25, label, size=12, color=MUTED,
             align=PP_ALIGN.CENTER)

    link(ax + aw, 2.4, bx, 2.4, "sign in", 2.07)
    link(ax + aw, 3.3, bx, 3.3, "request", 2.97)
    link(ax + aw, 5.7, bx, 5.7, "approve", 5.37)
    link(bx + bw, 3.2, cx, 3.2, "ask", 2.87)
    link(bx + bw, 4.4, cx, 4.4, "query", 4.07)
    link(bx + bw, 5.9, cx, 5.9, "read, write", 5.57)


def build(template, out):
    prs = open_template(template)
    draw(new_slide(prs), page=7)
    prs.save(out)


if __name__ == "__main__":
    build(sys.argv[1], sys.argv[2])
