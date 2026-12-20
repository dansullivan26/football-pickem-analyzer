import { readFile, writeFile } from 'node:fs/promises'
import { bowlGamesFromBookRows, mergeBowlOdds } from '../src/bowlOdds.ts'
import { emptyBowlPickem } from '../src/bowlPickem.ts'
import { updateLineHistory } from '../src/lineHistory.ts'
import {
  bookStartTime,
  distinctMatchingEvents,
  matchSlateGame,
} from '../src/oddsMatch.ts'
import {
  SHARP_MAX_429_RETRIES,
  sharpOddsUrl,
  sharpRetryDelayMs,
} from '../src/sharpApi.ts'

const API_KEY = process.env.SHARP_API_KEY
const BOOKS = ['draftkings']
const MAX_PAGES = 25

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
const ROOT = new URL('../', import.meta.url)
const slate = JSON.parse(
  await readFile(new URL('src/data/current-slate.json', ROOT), 'utf8'),
)

if (!API_KEY) {
  throw new Error('SHARP_API_KEY is required')
}

const aliases = new Map([
  ['miamifla', 'miamifl'],
  ['miamihurricanes', 'miamifl'],
  ['miamioh', 'miamiohio'],
  ['olemiss', 'mississippi'],
  ['thecitadel', 'citadel'],
])

function normalize(value) {
  const normalized = value
    .toLowerCase()
    .replace(/\bst\.?\b/g, 'state')
    .replace(/[^a-z0-9]/g, '')
  return aliases.get(normalized) ?? normalized
}

// Matching is exact against known spellings rather than substring based, so
// that "Idaho @ Utah" cannot be mistaken for "Idaho State @ Utah State".
function teamAliases(team) {
  const { name, location, abbrev, nickname } = team
  return new Set(
    [
      name,
      location,
      abbrev,
      `${location} ${nickname}`,
      `${name} ${nickname}`,
      `${abbrev} ${nickname}`,
    ]
      .filter(Boolean)
      .map(normalize),
  )
}

function teamMatches(cbsTeam, bookTeam) {
  return (
    typeof bookTeam === 'string' &&
    teamAliases(cbsTeam).has(normalize(bookTeam))
  )
}

function kickoffClose(game, startTime) {
  return (
    Math.abs(
      new Date(game.kickoff).getTime() - new Date(startTime).getTime(),
    ) <= 6 * 60 * 60 * 1000
  )
}

function sidesAligned(game, row) {
  return (
    teamMatches(game.home, row.home_team) &&
    teamMatches(game.away, row.away_team)
  )
}

function sidesSwapped(game, row) {
  return (
    teamMatches(game.home, row.away_team) &&
    teamMatches(game.away, row.home_team)
  )
}

function rowMatchesGame(game, row) {
  return sidesAligned(game, row) || sidesSwapped(game, row)
}

function bookEventCountForGame(game) {
  return distinctMatchingEvents(
    rawRows,
    (row) => rowMatchesGame(game, row),
    (row) => {
      const eventId = row.event_id ?? row.event_uuid
      return eventId == null || eventId === '' ? null : String(eventId)
    },
  )
}

function matchGame(row) {
  const startTime = bookStartTime(row.event_start_time)
  const teamsMatch = (game) => rowMatchesGame(game, row)
  if (startTime) {
    return matchSlateGame(slate.games, startTime, teamsMatch, kickoffClose)
  }
  const named = slate.games.filter(teamsMatch)
  if (named.length !== 1) return undefined
  return matchSlateGame(
    slate.games,
    null,
    teamsMatch,
    kickoffClose,
    bookEventCountForGame(named[0]),
  )
}

async function fetchLeague(league, market = 'point_spread', eventId) {
  const rows = []
  let cursor
  let pages = 0

  do {
    const url = sharpOddsUrl({
      league,
      sportsbook: BOOKS.join(','),
      market,
      eventId,
      cursor,
    })

    let response
    let bodyText = ''
    for (let attempt = 0; ; attempt += 1) {
      response = await fetch(url, { headers: { 'X-API-Key': API_KEY } })
      bodyText = await response.text()
      if (response.ok) break
      const wait = sharpRetryDelayMs(response.status, bodyText, response.headers)
      if (wait == null || attempt >= SHARP_MAX_429_RETRIES) {
        throw new Error(
          `SharpAPI ${league} request failed: ${response.status} ${bodyText}`,
        )
      }
      console.log(
        `SharpAPI ${league} ${market} ${response.status}, waiting ${Math.round(wait / 1000)}s (retry ${attempt + 1}/${SHARP_MAX_429_RETRIES}).`,
      )
      await sleep(wait)
    }

    const body = JSON.parse(bodyText)
    rows.push(...body.data)
    pages += 1
    cursor = body.pagination?.has_more ? body.pagination.next_cursor : undefined
  } while (cursor && pages < MAX_PAGES)

  console.log(
    `${league} ${market}${eventId ? ' for the tiebreaker' : ''}: ` +
      `${rows.length} rows across ${pages} page(s).`,
  )
  return rows
}

// Sequential so NFL + NCAAF first pages cannot burn the free 12/min cap together.
const nflRows = await fetchLeague('nfl')
const ncaafRows = await fetchLeague('ncaaf')
const rawRows = [...nflRows, ...ncaafRows]

const tiebreakerGame = slate.tiebreaker
  ? slate.games.find((game) => game.id === slate.tiebreaker.gameId)
  : undefined
const tiebreakerProviderEventId = tiebreakerGame
  ? rawRows.find((row) => matchGame(row)?.id === tiebreakerGame.id)?.event_id
  : undefined
const rawTotalRows =
  tiebreakerGame && tiebreakerProviderEventId
    ? await fetchLeague(
        tiebreakerGame.sport.toLowerCase(),
        'total_points',
        tiebreakerProviderEventId,
      )
    : []

const rowsByBook = new Map()
const rejections = new Map()
const now = Date.now()

function reject(reason) {
  rejections.set(reason, (rejections.get(reason) ?? 0) + 1)
}

// Rows whose main/alternate cohort has not been published yet arrive with both
// flags false, so alternate lines are excluded rather than main lines required.
function usableSpread(row) {
  const failure =
    (row.market_type !== 'point_spread' && 'not a point spread') ||
    (typeof row.line !== 'number' && 'missing line value') ||
    (row.is_live === true && 'live market') ||
    (row.is_active === false && 'suspended market') ||
    (row.is_alternate_line === true && 'alternate line')

  if (failure) {
    reject(failure)
    return false
  }
  return true
}

function usableTotal(row) {
  return (
    row.market_type === 'total_points' &&
    typeof row.line === 'number' &&
    row.is_live !== true &&
    row.is_active !== false &&
    row.is_alternate_line !== true
  )
}

function withoutPrior(entry) {
  if (!entry || typeof entry.line !== 'number') return entry
  const { previousLine: _dropped, ...rest } = entry
  return rest
}

function withPrior(line, retrievedAt, previousEntry) {
  const next = { line, retrievedAt }
  if (typeof previousEntry?.line === 'number' && previousEntry.line !== line) {
    next.previousLine = previousEntry.line
  }
  return next
}

// selection_type is unreliable — the provider has been seen labelling both sides
// of a game "home" — so the side is taken from team_side and confirmed against
// the selection name.
function rowSide(row, game) {
  if (row.selection) {
    if (teamMatches(game.home, row.selection)) return 'home'
    if (teamMatches(game.away, row.selection)) return 'away'
  }
  if (row.team_side !== 'home' && row.team_side !== 'away') return null
  if (sidesSwapped(game, row)) {
    return row.team_side === 'home' ? 'away' : 'home'
  }
  return row.team_side
}

// A true main line is priced near even money, which separates a real spread from
// a mislabelled alternate when the provider's flags disagree.
function rowRank(row) {
  return {
    main: row.is_main_line === true ? 1 : 0,
    balance: Math.abs((row.odds_american ?? -110) + 110),
  }
}

function outranks(candidate, current) {
  if (candidate.main !== current.main) return candidate.main > current.main
  return candidate.balance < current.balance
}

const matched = new Map()
const unmatched = new Map()
const matchedWithoutStart = new Set()
const tiebreakerTotals = new Map()

// Set DEBUG_EVENT_ID to a cbsEventId to dump every raw row for that matchup,
// including rows the filters discard.
const DEBUG_EVENT_ID = process.env.DEBUG_EVENT_ID
const debugGame = DEBUG_EVENT_ID
  ? slate.games.find((game) => String(game.cbsEventId) === DEBUG_EVENT_ID)
  : undefined
const debugRows = []

for (const row of rawRows) {
  rowsByBook.set(row.sportsbook, (rowsByBook.get(row.sportsbook) ?? 0) + 1)

  if (
    debugGame &&
    (teamMatches(debugGame.home, row.home_team) ||
      teamMatches(debugGame.home, row.away_team) ||
      teamMatches(debugGame.away, row.home_team) ||
      teamMatches(debugGame.away, row.away_team))
  ) {
    debugRows.push(row)
  }

  if (!usableSpread(row)) continue

  const game = matchGame(row)
  if (game && !bookStartTime(row.event_start_time)) {
    matchedWithoutStart.add(game.cbsEventId)
  }
  if (!game) {
    unmatched.set(
      `${row.away_team} @ ${row.home_team}`,
      bookStartTime(row.event_start_time) ?? '',
    )
    continue
  }

  if (new Date(game.kickoff).getTime() <= now) {
    reject('already kicked off')
    continue
  }

  const side = rowSide(row, game)
  if (!side) {
    reject('side could not be identified')
    continue
  }

  const entry = matched.get(game.cbsEventId) ?? { game, books: new Map() }
  const rank = rowRank(row)
  const candidate = { line: side === 'home' ? row.line : -row.line, ...rank }
  const previous = entry.books.get(row.sportsbook)
  if (!previous || outranks(candidate, previous)) {
    entry.books.set(row.sportsbook, candidate)
  }
  matched.set(game.cbsEventId, entry)
}

for (const row of rawTotalRows) {
  if (!usableTotal(row) || !tiebreakerGame) continue
  if (matchGame(row)?.id !== tiebreakerGame.id) continue

  const rank = rowRank(row)
  const candidate = { line: row.line, ...rank }
  const previous = tiebreakerTotals.get(row.sportsbook)
  if (!previous || outranks(candidate, previous)) {
    tiebreakerTotals.set(row.sportsbook, candidate)
  }
}

if (debugGame) {
  console.log(
    `\nRaw rows touching ${debugGame.away.name} @ ${debugGame.home.name} (${debugRows.length}):`,
  )
  for (const row of debugRows) {
    console.log(JSON.stringify(row))
  }
}

const OUTPUT = new URL('public/data/odds.json', ROOT)

// Book coverage fluctuates between runs, so a game priced earlier can vanish
// from a later snapshot. Keep the last known price until kickoff rather than
// letting the site lose a line it already had.
const previousEvents = new Map()
let previousUpdatedAt = null
try {
  const previous = JSON.parse(await readFile(OUTPUT, 'utf8'))
  previousUpdatedAt = previous.updatedAt ?? null
  for (const event of previous.events ?? []) {
    previousEvents.set(event.cbsEventId, event)
  }
} catch {
  // First run, or the file was never generated.
}

const runAt = new Date().toISOString()
let carried = 0
let frozen = 0

// Markets never disagree with a locked pool line by this much. A gap this large
// means the row was misread — a flipped sign or a bad match — so it is dropped
// rather than published as an enormous fake edge.
const MAX_DISAGREEMENT = 14
const suspect = []
const spreadMoves = []
const totalMoves = []

const events = slate.games
  .map((game) => {
    const kickedOff = new Date(game.kickoff).getTime() <= now
    const previousEvent = previousEvents.get(game.cbsEventId)
    const previous = previousEvent?.lines ?? {}
    const isTiebreaker = game.id === slate.tiebreaker?.gameId
    const totals = {}
    if (isTiebreaker && !kickedOff) {
      for (const [book, { line }] of tiebreakerTotals) {
        const stamped = withPrior(
          line,
          runAt,
          previousEvent?.totals?.[book],
        )
        totals[book] = stamped
        if (stamped.previousLine != null) {
          totalMoves.push(
            `${game.away.name} @ ${game.home.name} — ${book} O/U ${stamped.previousLine} → ${line}`,
          )
        }
      }
    }
    if (isTiebreaker) {
      for (const [book, previousTotal] of Object.entries(
        previousEvent?.totals ?? {},
      )) {
        if (!(book in totals) && typeof previousTotal?.line === 'number') {
          totals[book] = withoutPrior(previousTotal)
        }
      }
    }

    // After kickoff keep the last pregame price and ignore anything new the
    // feed might return, including live numbers the live-market filter missed.
    if (kickedOff) {
      const lines = Object.fromEntries(
        Object.entries(previous)
          .filter(([, entry]) => typeof entry?.line === 'number')
          .map(([book, entry]) => [book, withoutPrior(entry)]),
      )
      if (Object.keys(lines).length) frozen += 1
      return {
        cbsEventId: game.cbsEventId,
        sport: game.sport,
        kickoff: game.kickoff,
        awayTeam: game.away.name,
        homeTeam: game.home.name,
        lines,
        ...(Object.keys(totals).length ? { totals } : {}),
      }
    }

    const books = matched.get(game.cbsEventId)?.books ?? new Map()
    const lines = {}

    for (const [book, { line }] of books) {
      if (Math.abs(line - game.homeSpread) > MAX_DISAGREEMENT) {
        suspect.push(
          `${game.away.name} @ ${game.home.name} — ${book} ${line} vs pool ${game.homeSpread}`,
        )
        continue
      }
      const stamped = withPrior(line, runAt, previous[book])
      lines[book] = stamped
      if (stamped.previousLine != null) {
        spreadMoves.push(
          `${game.away.name} @ ${game.home.name} — ${book} ${stamped.previousLine} → ${line}`,
        )
      }
    }

    for (const [book, previousLine] of Object.entries(previous)) {
      if (!(book in lines) && typeof previousLine?.line === 'number') {
        if (Math.abs(previousLine.line - game.homeSpread) > MAX_DISAGREEMENT) {
          suspect.push(
            `${game.away.name} @ ${game.home.name} — carried ${book} ${previousLine.line} vs pool ${game.homeSpread}`,
          )
          continue
        }
        lines[book] = withoutPrior(previousLine)
        carried += 1
      }
    }

    return {
      cbsEventId: game.cbsEventId,
      sport: game.sport,
      kickoff: game.kickoff,
      awayTeam: game.away.name,
      homeTeam: game.home.name,
      lines,
      ...(Object.keys(totals).length ? { totals } : {}),
    }
  })
  .filter(
    (event) =>
      Object.keys(event.lines).length > 0 ||
      Object.keys(event.totals ?? {}).length > 0,
  )
  .sort((a, b) => new Date(a.kickoff).getTime() - new Date(b.kickoff).getTime())

const feed = {
  provider: 'SharpAPI',
  updatedAt: runAt,
  comparedTo: previousUpdatedAt,
  books: [{ key: 'draftkings', name: 'DraftKings' }],
  events,
}

await writeFile(OUTPUT, `${JSON.stringify(feed, null, 2)}\n`)

try {
  await harvestBowlPickem(ncaafRows, slate.pool?.seasonYear, runAt)
} catch (error) {
  console.warn(
    "Bowl pick'em harvest failed:",
    error instanceof Error ? error.message : error,
  )
}

const HISTORY_OUTPUT = new URL('src/data/line-history.json', ROOT)
let previousHistory = null
try {
  previousHistory = JSON.parse(await readFile(HISTORY_OUTPUT, 'utf8'))
} catch {
  // First week of line history.
}

const lineHistory = updateLineHistory({
  previous: previousHistory,
  week: { ...slate.week, seasonYear: slate.pool?.seasonYear },
  events,
  runAt,
  previousUpdatedAt,
})
await writeFile(HISTORY_OUTPUT, `${JSON.stringify(lineHistory, null, 2)}\n`)
const weekMoves = lineHistory.games.filter((game) => game.ticks.length > 1).length
const totalWeekMoves = lineHistory.games.filter(
  (game) => (game.totals?.length ?? 0) > 1,
).length

console.log(`\nMatched ${matched.size}/${slate.games.length} slate games.`)
if (matchedWithoutStart.size) {
  console.log(
    `Matched ${matchedWithoutStart.size} game(s) by team name because the book row had no start time.`,
  )
}
if (carried) {
  console.log(`Carried forward ${carried} price(s) missing from this snapshot.`)
}
if (frozen) {
  console.log(`Froze ${frozen} kicked-off game(s) at the last pregame price.`)
}
if (weekMoves || totalWeekMoves) {
  console.log(
    `Line history: ${weekMoves} spread${weekMoves === 1 ? '' : 's'} and ${totalWeekMoves} total${totalWeekMoves === 1 ? '' : 's'} have moved this week.`,
  )
}
if (spreadMoves.length) {
  console.log(`\nSpreads that moved since last pull (${spreadMoves.length}):`)
  for (const line of spreadMoves) {
    console.log(`  - ${line}`)
  }
}
if (totalMoves.length) {
  console.log(`\nTotals that moved since last pull (${totalMoves.length}):`)
  for (const line of totalMoves) {
    console.log(`  - ${line}`)
  }
}
if (suspect.length) {
  console.log(`\nDropped ${suspect.length} implausible price(s):`)
  for (const line of suspect) {
    console.log(`  - ${line}`)
  }
}

console.log('\nRows returned per sportsbook:')
for (const book of new Set([...BOOKS, ...rowsByBook.keys()])) {
  console.log(`  - ${book}: ${rowsByBook.get(book) ?? 0}`)
}

const coverage = BOOKS.map(
  (book) =>
    `${book}: ${feed.events.filter((event) => book in event.lines).length}`,
)
console.log(`\nSlate games priced per book — ${coverage.join(', ')}`)

if (rejections.size) {
  console.log('\nRows skipped:')
  for (const [reason, count] of [...rejections].sort((a, b) => b[1] - a[1])) {
    console.log(`  - ${reason}: ${count}`)
  }
}

const missing = slate.games.filter((game) => !matched.has(game.cbsEventId))
if (missing.length) {
  console.log(`\nSlate games without a book line (${missing.length}):`)
  for (const game of missing) {
    console.log(`  - ${game.away.name} @ ${game.home.name} (${game.kickoffLabel})`)
  }
}

if (unmatched.size) {
  console.log(`\nBook events not matched to the slate (${unmatched.size}):`)
  for (const [name, start] of [...unmatched].sort((a, b) =>
    a[1].localeCompare(b[1]),
  )) {
    console.log(`  - ${name} (${start || 'no start time'})`)
  }
}

async function harvestBowlPickem(rows, seasonYear, harvestedAt) {
  if (!seasonYear) return
  const BOWL_OUTPUT = new URL('src/data/bowl-pickem.json', ROOT)
  let previous = emptyBowlPickem(seasonYear)
  try {
    previous = JSON.parse(await readFile(BOWL_OUTPUT, 'utf8'))
  } catch {
    // First bowl file.
  }
  const games = bowlGamesFromBookRows(rows, seasonYear)
  const { file, changed } = mergeBowlOdds({
    previous,
    seasonYear,
    games,
    runAt: harvestedAt,
  })
  if (!changed) {
    console.log(`\nBowl pick'em: ${file.games.length} game(s) — unchanged.`)
    return
  }
  await writeFile(BOWL_OUTPUT, `${JSON.stringify(file, null, 2)}\n`)
  console.log(
    `\nBowl pick'em: ${file.status}, ${file.games.length} game(s) in the Dec–Jan window.`,
  )
}
