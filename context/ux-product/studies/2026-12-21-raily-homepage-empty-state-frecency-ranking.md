---
date: 2026-12-21
site: raily
subject: ux-product
status: current
superseded_by: null
bottom_line: "Raily's commuter homepage now ranks frequent routes via a frecency heuristic (>=3 visits = frequent, 1-2 = recent) layered over pinned defaults, surfaced through a browser-local visited-rail store with no account required. The empty state doubles as onboarding: it explains that routes appear automatically, offers an inline add-route form, and a 3-step 'How it works' explainer. 139/139 tests pass; deployed cleanly to 192.168.0.162 with raily-worker untouched."
tags: [raily, ux-product, empty-state, frecency, next-js, ssr-hydration, pm2-deploy, onboarding]
commits: [cf20131, bf77609, cbaf789, 73be839]
conversation_id: 83148230-dd63-4ac2-a29c-a3d5e86ba35d
portfolio_ref: null
---
# Raily Homepage Empty State and Frecency Route Ranking

**Bottom Line:** Raily's commuter homepage now ranks frequent routes via a frecency heuristic (>=3 visits = frequent, 1-2 = recent) layered over pinned defaults, surfaced through a browser-local visited-rail store with no account required. The empty state doubles as onboarding: it explains that routes appear automatically, offers an inline add-route form, and a 3-step 'How it works' explainer. 139/139 tests pass; deployed cleanly to 192.168.0.162 with raily-worker untouched.

# Raily Homepage Empty State & Frecency Route Ranking

**Date:** 2026-12-21 · **Site:** raily.co.uk · **Commits:** bf77609, cf20131, 73be839 (pushed cbaf789..73be839)

## Bottom line
First-time visitors to Raily's commuter homepage now see a dashed **"Your commute board"** empty-state card explaining that frequent routes appear automatically as they check trains (or can be added right away), paired with an inline add-route form and a 3-step *How it works* explainer. Frequent visited routes are ranked client-side via a frecency heuristic and surfaced on the board with no account required.

## Frecency ranking logic
`rankHomeJourneys(saved, visited, maxJourneys)` in `src/lib/saved-rail.ts` orders journeys:

| Priority | Source |
|---|---|
| 1 | Default pinned journey |
| 2 | Other pinned journeys |
| 3 | Frequent visited (**>= 3** visits) |
| 4 | Recent visited (**1-2** visits) |

Duplicates removed; stations filtered out. Covered by `saved-rail.test.ts`.

## Implementation notes
- Visited items read via `readVisitedRailItems()` inside `useSyncExternalStore`; `visited` initialized to `[]` for **SSR hydration safety**.
- Inline add-route form carries over text from the top search bar, supports station swap, Escape-key handling that respects the open combobox dropdown, validation, focus return on cancel, and saves as default journey via `saveAndSetDefaultJourney` so the board renders immediately.
- Empty-state hero padding tightened `pt-10 sm:pt-16` -> `pt-6 sm:pt-10`; non-positional hover states only (avoids layout shift).
- Semantic landmark labelling, heading hierarchy with `font-mono`/`font-sans` overrides over serif defaults.

## Verification
- `npm test`: **139/139 passed** (0 failures)
- `npm run typecheck`: exit 0 · `npm run lint`: exit 0 (1 pre-existing warning, `FeedbackWidget.tsx#L35`)
- `npm run build`: exit 0, **15/15 static pages** generated

## Deploy
- Pushed `cbaf789..73be839` to `origin/main`; server `192.168.0.162` pulled fast-forward in `/home/kkmet/raily`, built cleanly, restarted **raily-web** via PM2 only.
- `raily-worker` left untouched (no worker/DB schema/dependency/PM2 changes in the batch) — remained online, uptime 45h, 0 restarts.
- Health: `/api/health` -> `{"ok":true,"database":"connected"}`, both `consist` and `darwin` feeds healthy. `HOME_HTTP=200`. raily-web pid 1581936, 230.5 MB, ready in 167ms, no error-log entries.

## Negative knowledge
- Local `main` was already 1 commit ahead of `origin/main` (bf77609) before the new work — an initial push attempt was a no-op. Check ahead/behind before assuming a push did nothing.
- Pre-existing lint warning in `FeedbackWidget.tsx#L35` still unresolved.

## Durable patterns
- Empty states should teach the data model *and* offer an immediate action.
- Browser-local persistence = zero-friction onboarding for utility sites.
- Scope restarts to the process actually affected by the diff.

## Timeless Invariants
- Empty states for first-time visitors should explain how data will populate AND offer an immediate action, not just say 'nothing here yet'.
- Browser-local (no-account) persistence keeps onboarding friction at zero for utility sites like a train checker.
- SSR hydration safety: initialize client-only stores (visited rail items) to [] on the server snapshot to avoid hydration mismatch.
- Deploy scoping: if a commit batch touches no worker/DB schema/dependency/PM2 config, restart only the web process and leave the worker running to avoid unnecessary downtime.

## Failed / Reverted / Do-Not-Repeat
- **Local main was already 1 commit ahead of origin/main (bf77609) before the new work, so the assistant's initial 'push' step reported nothing was pushed.** — Unpushed local commits accumulated; the push was deferred to the next explicit request. *(Revisit: Always check git status / ahead-behind count before assuming a push is a no-op.)*
- **Pre-existing lint warning in src/components/FeedbackWidget.tsx#L35 persists across builds.** — Never addressed; tolerated as 0-error lint exit. *(Revisit: Clean up when touching FeedbackWidget or when lint policy tightens to zero warnings.)*
