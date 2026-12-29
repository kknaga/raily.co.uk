---
date: 2026-12-18
site: raily
subject: ux-product
status: current
superseded_by: null
bottom_line: "Raily inputs/selects had a triple focus indicator (browser outline + Tailwind outline + border). Fix: replace `focus-visible:outline-2 focus-visible:outline-offset-2` with `focus:outline-none focus:ring-1 focus:ring-[var(--train-border)]` across all input components. Also added an `autoFocus` prop to StationCombobox and used a mount `useEffect` with `focus({ preventScroll: true })` to autofocus the From box on the home page."
tags: [ux-product, focus-ring, autofocus, tailwind, raily, accessibility]
commits: [7c19bc1]
conversation_id: ff034a80-43da-4cd1-ba16-5ce6f5212ec2
portfolio_ref: null
---
# Raily Double Focus Ring Fix and Autofocus Pattern

**Bottom Line:** Raily inputs/selects had a triple focus indicator (browser outline + Tailwind outline + border). Fix: replace `focus-visible:outline-2 focus-visible:outline-offset-2` with `focus:outline-none focus:ring-1 focus:ring-[var(--train-border)]` across all input components. Also added an `autoFocus` prop to StationCombobox and used a mount `useEffect` with `focus({ preventScroll: true })` to autofocus the From box on the home page.

# Raily Double Focus Ring Fix and Autofocus Pattern

## Problem
Raily's input fields (especially on the home screen) displayed a triple focus indicator: browser default outline + Tailwind `focus-visible:outline-2` + custom `focus:border-*`. This looked visually broken.

## Root Cause
Tailwind's `focus-visible:outline-*` does not suppress the browser's native focus outline on all input types. Both the native outline and the Tailwind outline rendered simultaneously, creating a double/triple ring effect.

## Fix Applied (commit `7c19bc1`)

### Focus Ring Unification
Replaced `focus-visible:outline-2 focus-visible:outline-offset-2` with:
```
focus:outline-none focus:ring-1 focus:ring-[var(--train-border)]
```
(or `focus:ring-[var(--signal-crimson)]` when error state is active)

**Files updated (9):**
- `StationCombobox.tsx`
- `HomeFinderHero.tsx`
- `UnifiedLookupCard.tsx`
- `SearchBar.tsx`
- `TableFilterBar.tsx`
- `TimetableDateBar.tsx`
- `DelayRepayChecker.tsx`
- `StationBoardExplorer.tsx`
- `SortableTable.tsx`

### Autofocus on Home Page
- Added optional `autoFocus?: boolean` prop to `StationCombobox` (default `false`).
- In `CommuterHomeDashboard.tsx`, added a mount `useEffect` calling `fromInputRef.current?.focus({ preventScroll: true })` to autofocus the From box.

## Verification
- `npm run lint` and `npx tsc --noEmit` both passed (exit code 0).
- 1 pre-existing unrelated warning in `FeedbackWidget.tsx`.

## Negative Knowledge
- **Do not** rely on `focus-visible:outline-*` alone to control focus appearance — it does not suppress the browser's native outline on all input types. Always pair with `focus:outline-none`.
- `CommuterHomeDashboard.tsx` was left unstaged due to other pre-existing uncommitted work; this file needs to be committed separately.

## Timeless Invariants
- When using Tailwind's `focus-visible:outline-*` alongside a custom `focus:border-*`, the browser's default outline can still render, producing a double/triple focus ring. Use `focus:outline-none` + `focus:ring-1` for a single crisp ring.
- For programmatic autofocus on mount, use a ref + `useEffect` calling `.focus({ preventScroll: true })` rather than the HTML `autoFocus` attribute, which can cause scroll jumps and doesn't work reliably in all browsers.

## Failed / Reverted / Do-Not-Repeat
- **Using `focus-visible:outline-2` alongside `focus:border-*` produced a double focus ring (browser default outline + Tailwind outline + border).** — Tailwind's `focus-visible:outline-*` doesn't suppress the browser's native outline on all inputs; both render simultaneously. *(Revisit: If a future Tailwind version changes how `focus-visible` interacts with native outlines, this pattern may need re-evaluation.)*
