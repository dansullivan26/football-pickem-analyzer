# Pick'em Edge

A mobile-friendly Vite app that compares locked CBS Football Pick'em spreads
with current DraftKings lines from SharpAPI.

## Local development

```bash
npm install
npm run dev
```

Lines is `/`, Players is `/players`, Teams is `/teams`, a team profile is
`/teams/alabama` (or `/teams/north-carolina`, and so on), League History is
`/history`, Performance is `/performance`, Bowl Pick'em is `/bowl-pickem`,
and Bad beats is `/bad-beats`.
GitHub Pages serves the same SPA for those paths via `404.html`.
Teams grades each side against the locked CBS line (home/away, favorite/dog)
from the same covers Performance uses.

The app loads its public slate from `src/data/current-slate.json`. Full CBS
exports are ignored by git so private pool URLs and settings are not published.
Each game may include a CBS `venue` (`stadium`, `city`, `state`, `indoor`);
team `location` is still the school, not where the game is played.
The slate may also include one top-level `tiebreaker` (`gameId`,
`cbsEventId`, `order`, `type`, `question`, `questionId`) and
`games[].tiebreakerOrder` (1 on that matchup, null elsewhere).
Games may include `awayScore` / `homeScore` when CBS has a score.
Lines shows **Final** or **Live** from that score. The kickoff filters are
mutually exclusive: Upcoming only, In progress (kicked off, not final), and
Completed (CBS final status). After GrokBot’s post-kickoff player dump,
in-progress games can show Actual pool share and Our pick on the card.
A dump taken before kickoff still has hidden CBS sides, so Actual pool
waits on a later ingest. Our pick falls back to the side already written
through Complete Card until that dump reveals the CBS row.

To prepare a newly captured slate:

```bash
npm run prepare-slate -- --input path/to/cbs-slate.json
```

Commit the generated `src/data/current-slate.json`. Normalized odds are loaded
from `public/data/odds.json`. The odds refresh fetches DraftKings **main**
spreads for the slate (`is_alternate_line=false`), then uses the matched
SharpAPI event ID to request `total_points` only for the weekly tiebreaker
game. Alternate ladders stay off the request so a free-tier key (12
requests/min) does not page through every extra number. NFL and NCAAF are
fetched one league at a time; a 429 waits and retries.

The same command also merges every team on that slate into
`src/data/team-roster.json` (sport, abbrev, name, location, nickname,
conference, CBS team id). Frozen recommendations only keep abbrevs, so Teams
reads that roster to name a team whose week has already rolled off the live
slate — without it, a Week 1 school shows as `ARKST` with no conference and no
logo once Week 2 lands. A later slate can correct a value but never blanks one
we already know. Commit this file alongside the slate.

To prepare a GrokBot player-history export:

```bash
npm run prepare-players -- --input path/to/players.json
```

This validates the roster and weekly pick grids, strips the private pool URL,
and writes `src/data/player-history.json`. When the incoming `seasonYear` is
newer than the file already on disk, that prior season is copied to
`src/data/player-seasons/{year}.json` so picker habits can keep a career
sample. Each weekly entry may include
`tiebreaker.answer` as an integer (or null). The Players view can render
unpicked weeks immediately; tendency metrics populate as scored Tuesday
exports add selections, results, and tiebreaker totals. Each current-week
pick may include `firstSeenAt` (the dump time that side first appeared or
last flipped). `pickChanges` is this dump's deltas; ingest appends those
rows into a lasting log and drops GrokBot-only snapshot paths. The Actual
picks list shows those coarse dump windows, not CBS submit times. Graded pick
`result` values (`win` / `loss` / `push`) also stamp `cover` on the
frozen recommendation snapshot so the Performance page can score those
games. A later overwrite of the same dump updates covers again. Line-value agreement
and tiebreaker ±2 use the frozen recommendation snapshot, not live odds.

To ingest GrokBot's one-time CBS `standings.overall` archive for prior pool
editions:

```bash
npm run prepare-season-history -- \
  --input path/to/football-fanatics-pool-season-history.json
```

This separate, allowlisted pipeline writes `src/data/season-history.json`; it
never modifies current-season `player-history.json` or `player-seasons/`.
Historical `entryId` values remain season-specific. Cross-season identity is
the exact CBS display name. Weekly rows use each period's own score, so playoff
weeks with two or three games do not need a fixed slate-size assumption. A
season may contain totals only (for example, 2023) by omitting `weeklyWins`.
Weekly rows store CBS `periodScore` (as `wins`). `weeklyLeader` is ignored: it
is a co-high pick-score flag, can be true for multiple people, and is blank on
the 2024/2025 archive, so it is not the official weekly winner after
tiebreakers. When 2024 or 2025 is present, ingest also reconciles the top three
against the hand-entered final money table. History shows those cashers'
estimated final win rates (correct picks over a 25-game card when the weekly
high reached 12, otherwise that week's high) next to the operator's current
ATS so a live season can be compared with what actually cashed.

Current week entries can also carry CBS's hidden-card progress:
`picksCount`, `maxPicksCount`, entry-level `pickStatus`,
`revealedPicksCount`, and `picksCountFirstSeenAt`. The Players view shows the
submitted N/25 count even while team selections remain hidden. Ingest
sanitizes and retains `pickChanges.picksCountChanges` as
`picksCountChanges`, allowing the UI to describe the first submission as a
coarse interval between GrokBot dumps. It is never presented as an exact CBS
submit time.

The Players view also builds a weekly prediction from that player's earlier
graded weeks. A week counts as graded once any pick carries a `result`, so a
still-`in_progress` CBS week feeds the habit math as soon as Saturday finals
land — the dump's `scored` flag no longer gates training. V1 looks for
decisive home/road, favorite/dog, line-value, and public-side habits; it
withholds a call when the sample is thin or the signals conflict. The selected week's **Prediction** view is a forecast while picks are
hidden, then becomes an automatic predicted-vs-actual report after Tuesday's
player dump. Open-week forecasts keep updating until the first kickoff; after
that, `src/data/prediction-forecasts.json` freezes the v1 calls (`v1-habits`)
so later rule changes cannot rewrite the report card. Tuesday's player ingest
grades those frozen sides and refreshes the residual split (league, favorite vs
dog, habit, confidence). Historical UI reports prefer the frozen file when it
exists.

Archetype labels (for example, `Home-favorite taker` or `Public fader`) are
assigned from the strongest sufficiently supported tendency and may change as
new graded weeks arrive. The label in the player header is the current
profile, trained on every graded pick including this week's finals. The label
inside the Prediction card is the one the model held when it made that week's
calls, since a week never trains on itself — that is why Week 1 forecasts read
`0 graded picks` no matter how many Week 1 games have finished.

Under that label the header lists every tendency that cleared its bar,
strongest first, each with its rate, its hit count, and one templated
sentence. Row 1 is always the archetype. The home-favorite cross restates the
home and favorite axes, so only the strongest of that group earns a row —
a `Road-dog hunter` never also lists `Underdog hunter`. Line-value, public,
travel, and rest go active at 6 chances, which is enough to drive a call but
thin enough to mislead, so any row under 12 chances is tagged `thin`. Players
under 20 graded picks get no rows at all.

Player profiles also show a **Pick timing** read from CBS's hidden
submitted count (`picksCount` / `maxPicksCount` and `picksCountChanges`)
compared with that week's kickoff calendar. A full card by Thursday is an
early lock of weekend games and *can* indicate they are not waiting on
weekend line moves. A count that matches that day's slate (1 on a 1-game
Thursday, Saturday's games on Saturday) is game-day timing and *can*
indicate they are waiting on the live number vs CBS. Extra picks beyond
games already played that week are a partial early lock. This is not the
line-value habit, and it does not label anyone a line watcher. Display-only;
it does not steer the v1 habit forecast.

Player profiles also show a **Team loyalty watch** built from every available
pick in current and archived seasons. A team enters the take/fade list after
two appearances when the player chose one pole at least 75% of the time.
Labels warm from `Early read` (2+) to `Showing signs` (4+ at 75%),
`Pattern growing` (7+ at 80%), and `Established pattern` (12+ at 85%).
NFL teams reach those samples more quickly because every club appears each
week; college signals naturally take longer. These are display-only
observations for now and do not drive the prediction model.

The Players **Pool-wide** tab lists the same take/fade idea for the whole
field: clubs ranked by how often submitted cards took or faded them, after
at least two distinct slate games. A favorite-heavy pool will mostly surface
stronger teams on the take side and weaker teams on the fade side; each card
also shows the take rate as a favorite and as a dog so that chalk story is
visible. It also counts how the field times a card — early Thursday lock,
Friday fill, Saturday-or-later, or game-day — using the same dump-window
read as each player profile. Display-only; it does not change expected pool
or the habit model.

```bash
npm run snapshot-predictions
```

To prepare a GrokBot Covers consensus export:

```bash
npm run prepare-consensus -- --input path/to/consensus.json
```

This checks every row against the prepared slate, keeps the Covers matchup
details URL, drops the page list and internal matchup ids, and writes
`src/data/consensus.json`. Games Covers had not posted
yet stay in the file as unmatched rows and render as "No public consensus yet".
These are Covers contest-player tickets, not experts. Headline percentages
combine tickets made at multiple lines; `atsByLine` preserves each Picks Per
Line bucket. Duplicate buckets at the same number are merged (identical rows
are dropped; different pick counts are added) so a Covers scrape cannot fail
ingest. The app displays the headline without attaching it to Covers'
current Sides number, and public card picks use a meaningful ticket bucket
within one point of the locked pool line. Capture a fresh dump as close to the
day's first kickoff as practical.

Top-level `report` is optional. When present it is allowlisted as
`summary` (required), `details` (full chat-style blurb), `comparedTo` (prior
dump timestamp), and `games[]` (`cbsEventId` or `gameId`, plus `sides` and/or
`pct` prose diffs vs yesterday). The Lines page attaches that report to the
"Covers.com data collected…" line and expands it on click. Dumps without
`report` still ingest. Each game row also shows an **Expected pool** read from
the leak-free player model: the side and percent of the rest of the pool
(current roster minus the operator card). Players with no responsible call
count against that share, so the number is a floor — those no-calls could
still take the named side. That is expected contest share, not a cover
claim. The Pool-aware generated card uses the same field numbers for
leverage fades. After GrokBot ingests graded picks, the same footer adds
**Actual pool** — the side and percent of that same field, with the old
`Pool W–L–P` ATS book on that line instead of the meta chip. Hover copy
compares the two.

## GrokBot ingest

Raw CBS and Covers dumps stay out of this public repo. GrokBot writes them to
the private drop repo, then dispatches **Ingest GrokBot dump**, which runs the
matching `prepare-*` script and commits only the sanitized `src/data` files.
A players ingest whose `seasonYear` is newer than the file on disk also
commits `src/data/player-seasons/{year}.json` so last year's picks stay in
the habit model. GrokBot's dump shape does not change.

| | |
| --- | --- |
| App repo | `dansullivan26/football-pickem-analyzer` |
| Drop repo | `dansullivan26/football-pickem-analyzer-drops` (private) |
| Drop paths | `incoming/slate.json`, `incoming/players.json`, `incoming/consensus.json` |
| Workflow | `Ingest GrokBot dump` (`ingest-grokbot.yml`) |

After a scrape finishes:

```bash
# overwrite the matching drop file, then:
gh workflow run "Ingest GrokBot dump" \
  --repo dansullivan26/football-pickem-analyzer \
  -f kind=slate   # or players, or consensus
```

This public repo needs a secret named `DROPS_TOKEN` with Contents: Read on the
drop repo. GrokBot's login needs Contents: Write on the drop repo and Actions:
Write on this repo so it can push the dump and dispatch the workflow. Use
`gh auth login` (or a hidden token field) — never paste the token into chat.

Tuesday player dumps already include `weeks[].entries[].tiebreaker` with
`question` and `answer`. Populate `answer` with the integer CBS stored for
that entry (omit or null if they left it blank). `gameId` is optional. The
app freezes the DraftKings total itself at tiebreaker kickoff; GrokBot does
not need to send book totals on the player dump.

To freeze the current week's recommendations (open games update; kicked-off
games stay locked):

```bash
npm run snapshot-recommendations
```

That writes `src/data/recommendation-history.json` for the Performance page.
The odds refresh workflow runs the same snapshot so live recs keep updating
until kickoff, then `npm run snapshot-predictions` so player forecasts freeze
at the week's first kickoff. Player ingest runs `npm run apply-covers` so ATS
outcomes from CBS pick results fill `cover` (`home` / `away` / `push`) without
rewriting the frozen rec. Hourly snapshots keep those covers. Open games also
store the generated-card source and strength (line value, rest/travel, or
legacy public; mild / solid / strong); those values freeze at kickoff
with the rest of the pick. Performance tracks overall ATS for every frozen
Lines recommendation (the side we liked), then line-value card picks and
their strength buckets. Rest/travel and public-source tiles are gone — those
are no longer how the card is built, though a leftover Week 1 public fill
can still appear on a frozen row. Net-edge bands start at the 0.25 pick
floor; thinner sides stay unpicked. NFL recs also split by TV window: TNF,
Sunday 1:00, Sunday 4:00 (4:05/4:25), SNF, and MNF. Players shows the same
windows for each entry and for the pool. London mornings and odd midweek
games are left out.
Play of the week locks at 8:00 AM ET the morning of the week's first
kickoff. Play of the day can be named after 8:00 AM ET on a card day
with at least two games, but it keeps following that day's #1 rec
until the day's first kickoff, then locks. A Thursday or Monday
singleton is not named play of the day; there is no field to compare. Copy card prints the week play with that as-of time;
Copy day prints that day's play when one exists. Copied recs include a
light / medium / strong word plus the primary reason (line value on the
DraftKings number, FG/TD hook, or rest/travel). Performance tracks those
named sides. Weeks from before the stamps existed are reconstructed from the
kickoff-frozen card (`backfilled: true`); later weeks lock live.

## Last kickoff (rest)

Rest chips use the later of the last CBS-card kickoff and a season-schedule
last kickoff. College games come from [CollegeFootballData](https://collegefootballdata.com)
(Actions only). NFL games come from the public [nflverse](https://github.com/nflverse/nflverse-data)
schedule file — no key. The browser never calls either source. Covers still
come from player-dump agreement, never from these schedules.

1. Request a free CFBD key at https://collegefootballdata.com/key (email only,
   no credit card).
2. Add it as the GitHub Actions secret `CFBD_API_KEY`.
3. Run **Refresh last kickoff**, or wait for its daily schedule
   (`17 10 * * *` UTC). A new CBS slate ingest also dispatches that
   refresh so teams that were off the card last week still get their
   real last game, not the last pool appearance. Without the key, NFL
   rows still refresh and any previous college rows are kept. A change
   to `last-kickoff.json` or `ncaaf-schedule.json` deploys Pages; a
   GITHUB_TOKEN push alone would leave the site on slate-gap rest.
   The same CFBD pull writes completed college scores into
   `src/data/ncaaf-schedule.json` so Lines can show NCAAF common
   opponents that never had a CBS number. Those rows are straight-up
   only and stay out of the recommendation.

A 13+ day college gap is a bye only when that schedule row exists. A card
gap alone stays a long week. NFL byes were already schedule-honest on the
card; nflverse covers a Thursday/London game the pool slate might skip.

## Leftover scout notes

Manual-review leftovers on the ATS card can carry a scout paragraph: a lean
from team splits, this week's situation (site, favorite/dog, rest, travel,
weather), recent covers, head-to-head, the DraftKings line path, and the
expected pool. On game day the same job writes a color note on algorithm
recs. The paragraph is context only. It never checks Send, never flips
Deviate, and does not change v8. A disagreement is a flag, not a vote.
The algorithm recs stay the recs.

**Refresh Gemini notes** waits until the game's Eastern kickoff day so
injury reports and line movement can settle. A note written earlier in
the week is stale on game day and gets rewritten. Leftovers go first,
then recs still missing a same-day note, six per run by default. It
runs about every 20 minutes (`7,27,47 * * * *` UTC) and can still be
started by hand. Midweek runs that have no game-day games ask nothing
and do not spend Grok. `--all` lifts the budget but still stays on
today's slate (the Action's **Run workflow** form has an Ask all
checkbox). The same form can set an ET **Scout day** (`YYYY-MM-DD`) to
fill Saturday on Friday night, or any other day, without waiting for
midnight. Cron still uses today ET. Asks are one game at a time, with
an 8-second pause between them on top of the model call. `--force` rewrites notes that are already
same-day fresh. `SCOUT_ASK_LIMIT` overrides the budget. A 503 / 429 is
stored as a retry note, not a freeze.

The browser never calls the model. The Action prefers **Cursor Grok** when
`CURSOR_API_KEY` is set (the included Cursor Models pool). Edit the prompt
in `src/data/leftover-scout-prompt.md` and commit — the next scout run
sends that file, then the game packet. Other providers still work as a
fallback:

| Provider | Secret | `SCOUT_PROVIDER` | Default `SCOUT_MODEL` |
| --- | --- | --- | --- |
| Cursor Grok | `CURSOR_API_KEY` | `cursor` | `grok-4.7` |
| OpenAI | `OPENAI_API_KEY` | `openai` | `gpt-4.1` |
| Anthropic | `ANTHROPIC_API_KEY` | `anthropic` | `claude-sonnet-4-5` |
| Gemini | `GEMINI_API_KEY` | `gemini` | `gemini-3.8-flash` |

If `SCOUT_PROVIDER` is unset, the job uses Cursor, then OpenAI, then
Anthropic, then Gemini, depending on which key is present. Override the
model with the `SCOUT_MODEL` repository variable. The same command is:

```bash
CURSOR_API_KEY=... npm run snapshot-neutral-briefs
```

That writes `src/data/neutral-briefs.json`. A GITHUB_TOKEN push does not
deploy Pages, so the Action dispatches **Deploy to GitHub Pages** when it
commits.

## Refresh sportsbook lines

1. Create a free SharpAPI account.
2. Add the API key to the GitHub repository as an Actions secret named
   `SHARP_API_KEY`.
3. Run the **Refresh sportsbook lines** workflow manually, or wait for its
   hourly schedule (`23 * * * *` UTC). GitHub can delay or skip cron jobs, so
   the Action history is the source of truth, not the clock. SharpAPI's free
   tier is 12 requests/min; the job asks for main lines only and retries a
   429 instead of failing the refresh.

Each refresh also appends DraftKings ticks to `src/data/line-history.json`
when a home spread or the tiebreaker total actually changes. The Lines page
expands that week-long path from the meta line and on each game card. Unchanged
hourly pulls do not add a row; a new slate week starts a new file. Implausible
jumps (the same bound used to drop a bad match vs the pool line) are ignored
so a flipped snapshot cannot masquerade as movement.

The same hourly job snapshots ESPN first-team NFL availability and first-team
depth charts. `src/data/nfl-depth-history.json` keeps only depth-chart changes
for the current pool week. If ESPN moves a ruled-out starter behind his
replacement, earlier snapshots keep that player eligible for the starter
injury join; the file resets on a new slate week. When a starter’s status tier
changes versus the last pull, that change is stored in
`src/data/injury-line-history.json` next to the DraftKings home spread from
**that same refresh** (`previousLine` → current print). The card reports the
coincidence; it does not claim the injury caused the move. Comment-only ESPN
updates that stay in the same tier are ignored. A new slate week starts a
new file.

## Bowl Pick'em

CBS's bowl challenge is a separate competition: straight-up winners with a
unique confidence value on every game (1 = least sure, N = most sure, where
N is the number of bowls). Last year the admin workbook had 41 rows. It is
not ATS and it does not use the weekly slate. Each row is DATE, BOWL,
LOCATION, TIME, AWAY vs HOME, A or H, and Point Value (each number once;
duplicates show in red). Later CFP games can still be TBA and still take a
point slot.

`/bowl-pickem` opens on the current bowl season. A History link at the
bottom opens the 2025 demo, which loads
last year's 41-game workbook from `src/data/bowl-sheet-2025.json` and can
toggle as-submitted vs a CFP what-if: pick Miami or Texas AM (and the
other first-round forks) and the 1…N column re-ranks live. Pair lines for
that demo live in `src/data/bowl-cfp-sandbox-2025.json` and are labeled
sandbox — not closing numbers. We did not backfill opt-outs, staff moves,
or 41 bowl closers. When 2026 games exist in `src/data/bowl-pickem.json`,
suggested A/H is the DraftKings favorite and the same what-if uses live
harvested pairings. Copy sheet dumps TSV in the workbook's column order.
The hourly **Refresh sportsbook lines** job already fetches every NCAAF
DraftKings spread; after the weekly slate match, leftover rows whose
kickoff falls between 12 December and 21 January are harvested into that
file. Empty pulls leave the awaiting-matchups page in place. When
CollegeFootballData posts postseason games, **Refresh last kickoff**
(`npm run snapshot-bowl-context`) copies bowl names from `notes` and diffs
head coaches against `src/data/coaching-snapshot.json` so December staff
turnover has a baseline taken before the carousel. Player opt-outs are
listed by hand in the same bowl file — they show up in the spread
automatically, but the names are not inferred.

The browser's **Refresh lines** button starts **Refresh review data**, which
runs **Ingest GrokBot dump** (`kind=consensus`, the latest Covers file already
in the private drop repo) and then **Refresh sportsbook lines** (DraftKings
via SharpAPI). It does not scrape Covers itself. A stale or week-mismatched
Covers dump (typical right after a new slate lands) leaves `consensus.json`
unchanged and warns; it does not fail **Refresh review data**. DraftKings
still refreshes and deploys. The ingest run itself stays green on a week
mismatch and only fails on a broken dump.
After the jobs finish and Pages deploys, reload the site. The toast is only
an acknowledgement — data will not appear instantly.

To enable the button on GitHub Pages, create a fine-grained personal access
token with **Actions: Read and write** on this repository only. Add it as a
repository secret named `GH_DISPATCH_TOKEN`. That token is baked into the
public JS bundle, so anyone can dispatch those two workflows and burn Actions
minutes; they cannot read `SHARP_API_KEY` or `DROPS_TOKEN`. For local testing,
put the same token in `.env.local` as `VITE_GH_DISPATCH_TOKEN`.

Stamping or clearing a **bad beat** uses that same token to dispatch **Save
bad beat** (`save-bad-beat.yml`). The Action writes `src/data/bad-beats.json`
and redeploys Pages so every device sees the same list. Marks stay in
`localStorage` on the browser that made them until that deploy lands; opening
the live site on that browser publishes any stamps that never made it into
the committed file. Anyone who can read the baked-in token can add or remove
stamps the same way they can start a refresh.

## Complete a card on CBS

The generated-card modal sends GrokBot this JSON:

```json
{
  "week": 1,
  "source": "football-pickem-analyzer",
  "picks": [
    {
      "gameId": "<slate games[].id>",
      "pickedTeamId": "<that game's away.id or home.id>",
      "pickedSide": "home",
      "deviate": false
    }
  ],
  "tiebreaker": {
    "questionId": "<slate tiebreaker.questionId>",
    "gameId": "<slate tiebreaker.gameId>",
    "answer": 47
  }
}
```

The modal starts with every game deselected. Only checked games are sent;
ATS-card leftovers can show a scout paragraph next to Manual review.
Recs get a same-day color note on game day. Those notes do not check Send.
**Select all** checks every recommended game plus manual-review games that
already have a side chosen. Each day heading has a **Send** box that checks
or clears that day's recommended games only; manual-review sides stay as they
are. Unselected and unpicked games are omitted; GrokBot validates against the
live Week N slate.
`pickedTeamId` / `pickedSide` are the team to save on CBS. If **Deviate** is
checked on a pick, those fields are already the flipped side and `deviate` is
`true`. Checking Deviate also checks **Send** so the flipped side is in the
payload. GrokBot should save that team as-is and not flip it again.
The generated card shows the tiebreaker matchup and DraftKings O/U beside an
optional whole-number answer. If the answer is blank, `tiebreaker` is omitted
from the webhook so CBS remains blank. A valid total is enough to enable
**Complete Card on CBS** even when no game is marked Send.

The Complete card Action also writes `src/data/card-overrides.json` (sent
side, plus any deviation flag) and re-runs the recommendation snapshot so
Performance can score deviations against the opposite of the frozen card
pick. Opening Generate card again in the same week pre-checks those flips and
the **Send** boxes for games already written to the override file.
Send selection is independent from the deviation checkbox except that
turning Deviate on also turns Send on. Unchecking Send does not clear the
flip. A partial send keeps prior
sent sides for omitted games, including future games still on the live
card. A mark changes only when that game is sent again with a different
deviation setting.

If a still-upcoming game’s live card pick flips to the other side after it
was sent, Lines opens a **Heads up** modal listing what went to CBS and
what the card wants now. The comparison waits for DraftKings odds so a
line-less first paint cannot flash rest/travel mismatches that disappear
once the feed loads. Dismissing it stays quiet until a new flip
appears. Older override rows that only stored `deviate: true` have no sent
side and cannot raise that alert.

The browser cannot POST that webhook directly. GrokBot's server answers the
CORS preflight and will not allow the Pages origin, so the button dispatches
**Complete card on CBS** (`complete-card.yml`) and the Action forwards the body
server-side. Add the routine URL and sender key as repository secrets named
`GROKBOT_WEBHOOK_URL` and `GROKBOT_WEBHOOK_TOKEN`. Neither is exposed to the
browser; the button reuses `GH_DISPATCH_TOKEN`. The button opens a password
prompt first. The check is a string in `src/completeCard.ts` — change
`COMPLETE_CARD_PASSWORD` there. It is not real auth; it only stops a casual
click. Anyone who reads the built JS can still skip it and dispatch the Action.

A successful click only means the Action started. If GrokBot never posts the
card in chat, read that workflow run for the status it returned. Nothing is
saved on CBS until you confirm in chat.

## Deploy

In the GitHub repository settings, set **Pages → Build and deployment → Source**
to **GitHub Actions**. Pushes to `main` then deploy automatically.

## Recommendation rules

- **Lock:** 4 or more points of value
- **Hammer:** 3 or 3.5 points
- **Lean:** 1.5–2.5 points
- **Slight:** 0.5–1 point
- **Neutral:** lines match (no edge)

The comparison uses the current DraftKings home-team spread. When CBS and
DraftKings differ, the generated card picks the team receiving the better
number, and the band is the size of that gap. A favorable field-goal hook is
worth 0.5 spread points and a touchdown hook is worth 0.75. Injuries, rest,
and travel are added in both directions. The note shows that sum, even when it
falls below the line gap. The number used to rank inside the band does not
fall below the gap, and the factors cannot flip the side or wipe the pick.
When the lines match, a favorable hook can still break the tie, and injuries,
rest, and travel can still recommend a side.
NFL first-team availability (ESPN, unofficial) is a small signed term: Out 0.25,
Doubtful 0.15, Reserve 0.20, Questionable 0.05. Each side is summed, then
the signed gap (visitor minus home) is capped at ±0.5. Two dinged teams
keep their difference; a massacre versus a healthy roster cannot exceed
half a point. College games skip it. Rest
adds or subtracts 0.25 spread points per day from the normal seven-day baseline,
capped at 0.75 per matchup. Travel subtracts 0.25 per crossed time zone, also
capped at 0.75. The combined rest/travel adjustment is capped at one spread
point. With no line gap, nets below 0.25 spread points stay unpicked, so a
Questionable-count cannot print a recommendation by itself. A no-gap game also
stays unpicked when the remaining factors cancel.
Missing context is neutral rather than inferred. Covers percentages remain
visible but never select or rank a recommendation.

If the pool number is
the good side of a field-goal (2.5 / 3.5) or touchdown (6.5 / 7.5) hook versus
DraftKings, the Lines card shows a favorable hook badge and the generated card
adds the hook value to its net edge. Favorable-hook picks retain a solid
line-value floor (not mild) with an FG/TD hook badge.
If the recommended pool number sits on the bad side of 3 or 7 (favorite −3.5 /
−7.5, dog +2.5 / +6.5), the card shows an unfavorable hook badge instead. On a
line-gap pick that hook is part of the shown net. The ranking number does not
fall below the line gap.
Generated-card Recommendation
sort matches the Lines page: lock, then hammer, then lean, then slight, then
neutral/context-only picks. Inside a tier, the ranking number is the signed
sum of the line gap, hook, injuries, rest, and travel, and it does not fall
below the line gap. A shown net under the gap stays in that band and still
ranks ahead of a no-line pick. A hammer stays ahead of a lean even when the
lean's number is higher. Raw line edge and hook kind break remaining ties. A
favorable hook still badges as solid but stays in its raw line-value tier.
