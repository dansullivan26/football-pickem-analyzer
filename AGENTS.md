# Agent guide

Working notes for AI coding agents on `football-pickem-analyzer` (a.k.a.
"Pick'em Edge"). Read this before making changes. See `README.md` for the full
product/data-pipeline documentation; this file is the short operational guide.

## What this is

A client-only Vite + React 19 + TypeScript single-page app that compares locked
CBS Football Pick'em spreads with current DraftKings lines. There is no backend
server: the app reads static JSON from `src/data/` and `public/data/`, and data
refreshes happen through GitHub Actions, not a running service.

## Environment

- Node 22+, npm. Dependencies are declared in `package.json` /
  `package-lock.json`.
- Cloud Agent setup lives in `.cursor/environment.json`: it runs `npm install`
  on boot and starts the dev server as a `vite-dev` terminal on
  `127.0.0.1:5173`.
- Working locally, `npm install` then `npm run dev` is enough.

## Common commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the Vite dev server (default `http://localhost:5173/`). |
| `npm run build` | Type-check (`tsc -b`) then `vite build`; also copies `index.html` to `404.html` for GitHub Pages SPA routing. |
| `npm test` | Run the Node built-in test runner over `tests/*.test.ts`. |
| `npm run lint` | ESLint over the repo. |
| `npm run preview` | Serve the production build locally. |

Data-preparation scripts (`prepare-slate`, `prepare-players`,
`prepare-consensus`, `snapshot-recommendations`, `snapshot-predictions`,
`snapshot-neutral-briefs`, `apply-covers`, ...) are documented in `README.md`.
They ingest private CBS/Covers dumps and are normally run by GitHub Actions,
not by hand. `snapshot-neutral-briefs` needs `CURSOR_API_KEY` for
included Grok, or an `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` /
`GEMINI_API_KEY` fallback. The job waits until the ET kickoff day and
asks leftovers first, then recs still missing a same-day note. Edit
`src/data/leftover-scout-prompt.md` to change the scout instructions.

## Routing

Routing is path-based and served as an SPA (see `src/routes.ts`). In the browser:

- `/` — Lines
- `/players` — Players
- `/teams` and `/teams/<slug>` (e.g. `/teams/alabama`) — Teams / team profile
- `/history` — Historical money pace and prior standings
- `/performance` — Performance
- `/bowl-pickem` — Bowl Pick'em (straight-up confidence card)
- `/bad-beats` — Bad beats

GitHub Pages serves these deep links via `404.html`. `vite.config.ts` sets a
`/football-pickem-analyzer/` base for production builds only.

## Testing expectations

- Run `npm test` for logic changes; the suite covers scoring, cover results,
  team/career/line history, predictions, card strategy, bowl confidence,
  and route parsing.
- Run `npm run build` to confirm types still pass before pushing to `main`.
- Ship on `main` and skip demo recordings — see `.cursor/rules/ship-on-main.mdc`.
- Do not use computer-use or a browser to verify UI. Tests and a typecheck
  build are the verification for this repo.
- There is no backend to run; do not add server infrastructure to test.

## Known lint state

As of this file's creation, `npm run lint` reports pre-existing issues that are
unrelated to environment setup and should not be "fixed" incidentally:

- `src/teamPerformance.ts` — unused `FrozenRecommendation` import
  (`@typescript-eslint/no-unused-vars`).
- `src/BadBeatsView.tsx` — `setState` inside an effect
  (`react-hooks/set-state-in-effect`).
- `src/PlayersView.tsx` — `useMemo` missing-dependency warning
  (`react-hooks/exhaustive-deps`).

Only address these if the task explicitly touches that code or asks for lint
cleanup.

## Conventions

- TypeScript throughout (`.ts` / `.tsx`); ES modules (`"type": "module"`).
- View components are `*View.tsx`; pure logic lives in sibling `.ts` modules
  with matching tests under `tests/`.
- Static data is committed under `src/data/`; raw private dumps are gitignored
  and never belong in this repo.
- Secrets (`SHARP_API_KEY`, `CFBD_API_KEY`, `DROPS_TOKEN`, `GH_DISPATCH_TOKEN`,
  GrokBot webhook values) are GitHub Actions/repo secrets — never commit them
  or print them.
- Bad-beat stamps are published by **Save bad beat** into
  `src/data/bad-beats.json`. Browser `localStorage` is only an overlay until
  that file (and Pages) catch up. Do not treat a local `bad-beats.json` as
  having a stamp that exists only in one browser.
- Kickoff weather buckets live in `src/data/weather-history.json` and are
  frozen by **Refresh sportsbook lines** (`npm run snapshot-weather`). Do
  not reconstruct ATS from weather.
- Off-slate NCAAF common opponents come from `src/data/ncaaf-schedule.json`,
  written by **Refresh last kickoff** (`npm run snapshot-last-kickoff`).
  Those rows are straight-up CFBD results, not CBS ATS, and are not in
  the recommendation.
- NFL starter-status vs DraftKings coincidences live in
  `src/data/injury-line-history.json`, written by **Refresh sportsbook
  lines** after `refresh-nfl-injuries`. Same-hour line movement is a
  coincidence, not a causal claim.
- ESPN first-team depth changes for the current pool week live in
  `src/data/nfl-depth-history.json`. The injury refresh uses earlier snapshots
  to retain ruled-out starters after ESPN moves replacements above them.
- Bowl Pick'em is a separate straight-up confidence pool. The admin sheet
  is A/H plus unique 1–N points in schedule order (`src/data/bowl-sheet-2025.json`
  is last year's 41-game workbook). The 2026 card is Dave's 48-row workbook
  in `src/data/bowl-sheet-2026.json`: A is the left team and H is the right
  team, which is not always the venue home team. Points go on every row now,
  including CFP. Quarters, semis, and the title stay at the bottom of
  the card (the championship is 1) until that path is named and
  DraftKings has a line. A priced path then joins the spread ranking
  and the other bowls move. Locked games, including the CFP first
  round, fill from the next number through N by DraftKings spread.
  A first-round path pick writes that row’s A or H; with no pick the
  favorite is the suggestion. A/H stays blank on winner-of and bowl-winner
  rows until he resends those
  picks. DraftKings numbers live in `src/data/bowl-pickem.json`;
  the hourly odds job harvests NCAAF rows in the Dec 16–Jan 21 window and
  those lines are joined onto the sheet. A moved number keeps
  `previousHomeSpread`, and the bowl page opens a heads-up when that
  pull changes generated confidence points. CFP “winner of” slots are a what-if:
  pick the team you think lands there and the card re-ranks from pair lines.
  The 2025 demo uses sandbox CFP lines in
  `src/data/bowl-cfp-sandbox-2025.json`, not closing numbers. Head-coach
  snapshots live in `src/data/coaching-snapshot.json`
  (`npm run snapshot-bowl-context`). Opt-outs are recorded in the bowl
  file, not inferred from the spread.
