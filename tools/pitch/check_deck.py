#!/usr/bin/env python3
"""QA checks for the AI Builder Cup deck. Adapted from the kit script to allow extra slides.

Usage:
    python3 tools/check_deck.py out/Momentum_AI_Builder_Cup_Deck.pptx
    python3 tools/check_deck.py out/Momentum_Stage_Cut.pptx --stage

Shape-naming contract (see CLAUDE.md): label, headline, body_*, source, footer, page.
Exit code 1 if any ERROR. WARN lines need a human decision.
"""
import re
import sys
from collections import defaultdict

from pptx import Presentation
from pptx.enum.shapes import MSO_SHAPE_TYPE

# (exact template label, optional?)
EXPECTED = [
    ("Brief about the idea", False),
    ("Opportunities", False),
    ("List of features offered by the solution", False),
    ("Process flow diagram or Use-case diagram", False),
    ("Wireframes/Mock diagrams of the proposed solution (optional)", True),
    ("Architecture diagram of the proposed solution", False),
    ("Technologies to be used in the solution", False),
    ("Estimated implementation cost (optional)", True),
    ("Snapshots of the prototype", False),
    ("Prototype Performance report/Benchmarking", False),
    ("Additional Details/Future Development (if any)", False),
    ("Provide links to your:", False),
]
# Slides added beyond the template. Their labels are ours; template slides keep their exact titles.
EXTRA_LABELS = [
    "The problem", "Why Gemini", "Live demo", "Arc in the product", "Compare and approve",
    "How the numbers are produced", "A proof story", "Safety checks", "Where the evidence stops",
]
COVER_LABEL = "Team Details"
COVER_FIELDS = ["Team name", "Team leader name", "Problem Statement"]
OPPORTUNITY_QS = [
    "How different is it from any of the other existing ideas?",
    "How will it be able to solve the problem?",
    "USP of the proposed solution",
]
LINK_ITEMS = ["GitHub Public Repository", "Demo Video Link (3 Minutes)", "Final Product Link"]

FORBIDDEN = re.compile(
    r"\b(Situation|Complication|Key insight|So what|Pyramid|MECE|significant(ly)?|robust|best-in-class)\b",
    re.I,
)
WEAK = re.compile(r"\b(leading|world-class|cutting-edge|state-of-the-art)\b", re.I)
PLACEHOLDER = re.compile(r"(\[[^\]]+\]|TODO|TBD|NEEDS INPUT|lorem|XXX|\bFIXME\b)", re.I)
NUMBER = re.compile(r"\d[\d,\.]*(?:\s?%|\s?(?:K\+?|M|x|ms|s|min|hrs?)\b)?", re.I)

errors, warns = [], []


def err(slide, msg):
    errors.append(f"ERROR slide {slide}: {msg}")


def warn(slide, msg):
    warns.append(f"WARN  slide {slide}: {msg}")


def walk(shapes):
    for sh in shapes:
        yield sh
        if sh.shape_type == MSO_SHAPE_TYPE.GROUP:
            yield from walk(sh.shapes)


def text_of(sh):
    parts = []
    if sh.has_text_frame:
        parts.append(sh.text_frame.text)
    if getattr(sh, "has_table", False) and sh.has_table:
        for row in sh.table.rows:
            for cell in row.cells:
                parts.append(cell.text_frame.text)
    return "\n".join(p for p in parts if p)


def runs_of(sh):
    if sh.has_text_frame:
        for para in sh.text_frame.paragraphs:
            for run in para.runs:
                yield para, run
    if getattr(sh, "has_table", False) and sh.has_table:
        for row in sh.table.rows:
            for cell in row.cells:
                for para in cell.text_frame.paragraphs:
                    for run in para.runs:
                        yield para, run


def by_name(slide, prefix):
    return [sh for sh in walk(slide.shapes) if (sh.name or "").lower().startswith(prefix)]


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    stage = "--stage" in sys.argv
    if not args:
        print(__doc__)
        sys.exit(2)
    prs = Presentation(args[0])
    slides = list(prs.slides)
    n = len(slides)
    print(f"{args[0]}: {n} slides, canvas {prs.slide_width/914400:.3f} x {prs.slide_height/914400:.3f} in")

    if abs(prs.slide_width / prs.slide_height - 16 / 9) > 0.005:
        err(0, "canvas is not 16:9")

    if stage:
        if n > 7:
            err(0, f"stage cut has {n} slides; target is 6 (max 7)")
    elif n < 3:
        err(0, "deck too short to be the submission deck")

    numbers = defaultdict(list)
    seen_labels = []
    after_links = False

    for i, slide in enumerate(slides, 1):
        is_cover = i == 1 and not stage
        is_last = i == n
        label_shapes = by_name(slide, "label")
        head_shapes = by_name(slide, "headline")
        source_shapes = by_name(slide, "source")
        label = text_of(label_shapes[0]).strip() if label_shapes else ""
        all_text = "\n".join(text_of(sh) for sh in walk(slide.shapes))

        # placeholders and banned wording, on every slide
        for m in PLACEHOLDER.finditer(all_text):
            err(i, f"placeholder text left: {m.group(0)!r}")
        for m in FORBIDDEN.finditer(all_text):
            err(i, f"banned word or framework label: {m.group(0)!r}")
        for m in WEAK.finditer(all_text):
            warn(i, f"vague qualifier: {m.group(0)!r}; use a number or a fact")

        # font sizes
        for sh in walk(slide.shapes):
            for para, run in runs_of(sh):
                size = run.font.size or para.font.size
                if size is None:
                    warn(i, f"font size not set explicitly in shape {sh.name!r} (cannot verify >= 12 pt)")
                    break
                if size.pt < 12:
                    err(i, f"text under 12 pt ({size.pt}) in shape {sh.name!r}")
                    break

        # template structure
        if is_cover:
            if label != COVER_LABEL:
                err(i, f"cover label must be {COVER_LABEL!r}, found {label!r}")
            for f in COVER_FIELDS:
                if f.lower() not in all_text.lower():
                    err(i, f"cover missing template field {f!r}")
            continue
        if after_links:
            continue  # closing and end slides: no label or headline rules
        if not stage:
            if label:
                seen_labels.append((i, label))
                if label not in [e[0] for e in EXPECTED] and label not in EXTRA_LABELS:
                    err(i, f"label {label!r} is not an exact template title")
            elif not is_last:
                err(i, "content slide has no shape named 'label'")

        # headline rules (content slides)
        if label or stage:
            if not head_shapes:
                err(i, "no shape named 'headline'")
            else:
                h = text_of(head_shapes[0]).strip()
                if len(h) > 90:
                    err(i, f"headline is {len(h)} chars (max 90): {h[:60]}...")
                if h.count("\n") + 1 > 2:
                    err(i, "headline has more than 2 lines")
                if len(h.split()) < 4:
                    err(i, f"headline looks like a label, not a claim: {h!r}")
                if h.lower() == label.lower():
                    err(i, "headline repeats the template label instead of making a claim")
                for para, run in runs_of(head_shapes[0]):
                    sz = run.font.size or para.font.size
                    if sz is not None and sz.pt != 24:
                        warn(i, f"headline size is {sz.pt} pt (rule: 24 pt)")
                    if run.font.bold:
                        err(i, "headline is bold (rule: regular weight)")
                    break
                print(f"  headline {i}: {h}")

        # source rule: figures need a source line
        body_text = "\n".join(
            text_of(sh)
            for sh in walk(slide.shapes)
            if (sh.name or "").lower().startswith(("body", "chart", "table"))
        )
        has_figures = bool(re.search(r"\d", body_text))
        src = text_of(source_shapes[0]).strip() if source_shapes else ""
        if has_figures and not src and label != "Provide links to your:":
            err(i, "slide shows figures but has no non-empty 'source' shape")

        # slide-specific template content
        if label == "Opportunities":
            for q in OPPORTUNITY_QS:
                if q.lower() not in all_text.lower():
                    err(i, f"Opportunities missing template question: {q!r}")
        if label == "Provide links to your:":
            for item in LINK_ITEMS:
                if item.lower() not in all_text.lower():
                    err(i, f"links slide missing item {item!r}")
            if len(re.findall(r"https?://", all_text)) < 3:
                err(i, "links slide needs three URLs (repo, video, product)")

        head_text = text_of(head_shapes[0]) if head_shapes else ""
        for m in NUMBER.finditer(body_text + "\n" + head_text):
            numbers[m.group(0).strip()].append(i)
        if label == "Provide links to your:":
            after_links = True

    # deck-level template order and completeness
    if not stage:
        order = [e[0] for e in EXPECTED]
        idx = []
        for i, lab in seen_labels:
            if lab in order:
                idx.append(order.index(lab))
        if idx != sorted(idx):
            err(0, "template slide order was changed")
        for lab, optional in EXPECTED:
            if lab not in [s[1] for s in seen_labels] and not optional:
                err(0, f"required template slide missing: {lab!r}")
        content = len(seen_labels)
        print(f"  content slides: {content}; total slides: {n} (cover + {content} content + closing/end)")

    # number inventory for human cross-check
    print("\nNumber inventory (check each number reads the same wherever it appears):")
    for num, where in sorted(numbers.items(), key=lambda kv: kv[0]):
        print(f"  {num!r}: slides {sorted(set(where))}")

    print()
    for line in warns + errors:
        print(line)
    print(f"\n{len(errors)} error(s), {len(warns)} warning(s)")
    sys.exit(1 if errors else 0)


if __name__ == "__main__":
    main()
