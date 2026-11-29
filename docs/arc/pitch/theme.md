# Deck theme

Source: `web/public/arc-tokens.css` on `origin/v3` at `b226e15` (28 Nov 2026), light theme. Logo: `web/src/assets/logo-on-light.png`. Font: Inter (`web/public/fonts/`, SIL OFL).

| Role | App token | Value | Use in the deck |
|---|---|---|---|
| Page | `--bg` | #EEF0F2 | Slide background |
| Card | `--cd` | #FFFFFF | Panels and diagram boxes |
| Raised | `--rz` | #E5E8EB | Quiet fills, chart greys |
| Line | `--ln` / `--ln2` | #D5DADF / #B3BCC5 | Card borders, connectors |
| Ink | `--tx` | #14181C | Headlines, body |
| Muted | `--mu` | #46515C | Labels, sources, captions |
| Dim | `--dim` | #66717C | Not used for text under 14 pt (contrast) |
| Accent | `--ac` | #F2BE00 | The one accent: fills, rules, the highlighted step |
| Accent ink | `--arc-accent-ink` | #17130A | Text on an accent fill |
| Accent text | `--ct` | #7A5A00 | Accent-coloured text on light (amber fails as text on white) |
| Good | `--ok` | #1F7A58 | Only where the app uses it |
| Radius | `--arc-radius-card` | 12 px | Card corners, about 0.12 in on the slide |

Rules: one accent; charts grey except the one series that proves the headline; no text on amber except accent ink; weights regular (400) for headlines, semibold (600) for card titles and figures.

Type scale on the 13.333 x 7.5 in canvas: label 12 pt, body 14 pt, card title 16 pt, headline 24 pt regular, nothing under 12 pt.
