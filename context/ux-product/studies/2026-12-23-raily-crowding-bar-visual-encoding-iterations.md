---
date: 2026-12-23
site: raily
subject: ux-product
status: current
superseded_by: null
bottom_line: "Raily's corridor timeline chart went through three visual encoding iterations for non-live train crowding bars. Final design (f0137c5, deployed): live trains use solid vivid 4-band colours (green/amber/orange/crimson); historical/completed trains use muted diagonally-striped two-tint variants of the same hue family. The key architectural constraint discovered: green must be reserved exclusively for live trains — a site-wide semantic rule that any crowding visualisation must respect."
tags: [raily, ux-product, crowding-visualisation, colour-semantics, css-custom-properties, accessibility]
commits: [38f4b9e, a175dfc, f0137c5]
conversation_id: 9f20730a-abdf-4115-ace4-c443661ec253
portfolio_ref: null
---
# Raily Crowding Bar Visual Encoding: Three Iterations to Final Design

**Bottom Line:** Raily's corridor timeline chart went through three visual encoding iterations for non-live train crowding bars. Final design (f0137c5, deployed): live trains use solid vivid 4-band colours (green/amber/orange/crimson); historical/completed trains use muted diagonally-striped two-tint variants of the same hue family. The key architectural constraint discovered: green must be reserved exclusively for live trains — a site-wide semantic rule that any crowding visualisation must respect.

# Raily Crowding Bar Visual Encoding: Three Iterations

## Final Design (f0137c5, deployed 2026-12-23)

| Band | Live trains | Historical/Completed |
|------|------------|--------------------|
| <50% (Quiet) | Solid vivid green | Muted sage, diagonally striped two-tint |
| 50–74% (Moderate) | Solid vivid amber | Muted ochre/bronze, diagonally striped |
| 75–89% (Busy) | Solid vivid orange | Muted terracotta/rust, diagonally striped |
| 90%+ (Very crowded) | Solid vivid crimson | Muted dusty crimson/rosewood, diagonally striped |

## Iteration History

1. **38f4b9e** — Flipped chart to horizontal carriage-block timeline. Used solid vivid colours for all trains. Broke green=live rule.
2. **a175dfc** — Restricted vivid colours to live; monochrome ramp for non-live. **Rejected**: lost readability.
3. **f0137c5** — Muted diagonally-striped two-tint palette for non-live. **Accepted and deployed**.

## Key Architectural Decisions

- **Green = live is a hard semantic invariant** across the entire site. No visualisation may use green for non-live data.
- Shared tone helpers (`getCapacityTone`, `getMutedCapacityStyle`) co-located in `TrainSilhouette.tsx` prevent threshold drift.
- CSS custom properties follow `--crowd-muted-{band}-{a,b}` pattern across all colour-scheme contexts.
- `forcedColorAdjust: "none"` on data-colour blocks; `forced-colors:outline` for high-contrast accessibility.

## Negative Knowledge

- **Monochrome ramp rejected**: Conveyed crowding level but lost intuitive hue-to-occupancy mapping. Do not use monochrome for data that users need to quickly scan.
- **Vivid green for non-live trains**: Violates site-wide semantic rule. Never repeat.

## Timeless Invariants
- When a colour carries semantic meaning site-wide (e.g. green = live), any new visual encoding must not violate that contract — audit all surfaces before introducing colour-coded data.
- Muted + striped is a robust fallback for de-emphasised data: it preserves hue association for readability while clearly signalling 'not live' without requiring a separate legend lookup.
- Shared tone helpers (getCapacityTone / getMutedCapacityStyle) co-located with the silhouette component prevent threshold drift between chart and silhouette views.

## Failed / Reverted / Do-Not-Repeat
- **Monochrome ink-density ramp for historical/completed trains (a175dfc)** — User found it lost too much readability — the colour association that made the chart useful was gone. Monochrome conveyed crowding level but not the intuitive hue-to-occupancy mapping users had learned. *(Revisit: Only if a future redesign removes the live/non-live colour distinction entirely.)*
- **Using vivid green for non-live train crowding bars (iteration 1)** — Violated the site-wide rule that green is reserved for live trains only. This is a semantic invariant, not just a style preference. *(Revisit: Never — this is a hard product rule.)*
