import { isConcreteSide } from './bowlBracket.ts'
import {
  emptyBowlSide,
  formatFavoriteSpread,
  type BowlGame,
} from './bowlPickem.ts'

export type BowlStraightUpSide = 'home' | 'away' | 'pickem'

export type BowlConfidenceRow = {
  game: BowlGame
  confidence: number
  pickSide: BowlStraightUpSide
  pickCode: 'A' | 'H' | null
  pickName: string | null
  spreadMagnitude: number | null
  priced: boolean
}

function kickoffMs(value: string | null | undefined) {
  if (!value) return Number.POSITIVE_INFINITY
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? parsed : Number.POSITIVE_INFINITY
}

function spreadMagnitude(game: BowlGame) {
  return typeof game.homeSpread === 'number' ? Math.abs(game.homeSpread) : null
}

export function pickCodeForSide(side: BowlStraightUpSide): 'A' | 'H' | null {
  if (side === 'away') return 'A'
  if (side === 'home') return 'H'
  return null
}

export function straightUpPick(game: BowlGame): {
  pickSide: BowlStraightUpSide
  pickName: string | null
} {
  if (game.homeSpread == null || game.homeSpread === 0) {
    return { pickSide: 'pickem', pickName: null }
  }
  if (game.homeSpread < 0) {
    return { pickSide: 'home', pickName: game.home.name }
  }
  return { pickSide: 'away', pickName: game.away.name }
}

export function compareBowlRank(left: BowlGame, right: BowlGame) {
  const leftPriced = typeof left.homeSpread === 'number' ? 1 : 0
  const rightPriced = typeof right.homeSpread === 'number' ? 1 : 0
  if (leftPriced !== rightPriced) return rightPriced - leftPriced

  const leftMag = spreadMagnitude(left) ?? -1
  const rightMag = spreadMagnitude(right) ?? -1
  if (leftMag !== rightMag) return rightMag - leftMag

  // A more expensive favorite (more negative American price) is the
  // higher point. Missing prices fall through to the printed kickoff.
  const leftPrice = typeof left.favoriteOdds === 'number' ? left.favoriteOdds : null
  const rightPrice = typeof right.favoriteOdds === 'number' ? right.favoriteOdds : null
  if (leftPrice != null || rightPrice != null) {
    if (leftPrice == null) return 1
    if (rightPrice == null) return -1
    if (leftPrice !== rightPrice) return leftPrice - rightPrice
  }

  const byKickoff = kickoffMs(left.kickoff) - kickoffMs(right.kickoff)
  if (byKickoff !== 0) return byKickoff

  return (
    left.away.name.localeCompare(right.away.name) ||
    left.home.name.localeCompare(right.home.name) ||
    left.id.localeCompare(right.id)
  )
}

function confidenceRow(game: BowlGame, confidence: number): BowlConfidenceRow {
  const pick = straightUpPick(game)
  const priced = typeof game.homeSpread === 'number'
  return {
    game,
    confidence,
    pickSide: pick.pickSide,
    pickCode: pickCodeForSide(pick.pickSide),
    pickName: pick.pickName,
    spreadMagnitude: spreadMagnitude(game),
    priced,
  }
}

/** Highest confidence is the number of games; 1 is the least confident. */
export function rankBowlConfidence(games: BowlGame[]): BowlConfidenceRow[] {
  const sorted = [...games].sort(compareBowlRank)
  const n = sorted.length
  return sorted.map((game, index) => confidenceRow(game, n - index))
}

/** Quarter, semi, and title. The first round is already a locked matchup. */
export function isOpenCfpRound(game: Pick<BowlGame, 'bowlName'>) {
  return /quarterfinal|semifinal|national championship/i.test(game.bowlName ?? '')
}

function openRoundDepth(name: string | null | undefined) {
  if (/national championship/i.test(name ?? '')) return 3
  if (/semifinal/i.test(name ?? '')) return 2
  if (/quarterfinal/i.test(name ?? '')) return 1
  return 0
}

/** A later CFP round whose path is named and already has a DraftKings line. */
export function cfpPathHasLine(game: BowlGame) {
  return (
    isOpenCfpRound(game) &&
    typeof game.homeSpread === 'number' &&
    isConcreteSide(game.away.name) &&
    isConcreteSide(game.home.name)
  )
}

/**
 * Locked bowls fill the top of the card by spread. Quarter, semi, and
 * title games stay under them until that path is named and DraftKings has
 * a line. A priced path then joins the spread ranking and the other bowls
 * move. Whatever is still open takes 1 upward: the title, then the later
 * semi, then the earlier semi, then the quarters.
 */
export function rankBowlSheetCard(games: BowlGame[]): BowlConfidenceRow[] {
  const open = games.filter((game) => isOpenCfpRound(game) && !cfpPathHasLine(game))
  const locked = games.filter((game) => !open.includes(game))
  const openSorted = [...open].sort((left, right) => {
    const byRound = openRoundDepth(right.bowlName) - openRoundDepth(left.bowlName)
    if (byRound !== 0) return byRound
    const byKickoff = kickoffMs(right.kickoff) - kickoffMs(left.kickoff)
    if (byKickoff !== 0) return byKickoff
    return right.id.localeCompare(left.id)
  })
  return [
    ...rankBowlConfidence(locked).map((row) => ({
      ...row,
      confidence: row.confidence + open.length,
    })),
    ...openSorted.map((game, index) => confidenceRow(game, index + 1)),
  ]
}

/**
 * Lock specific games to point values and slide the rest into the open
 * slots, keeping each number from 1 through N once. Unpinned games keep
 * their generated order. A repeated or out-of-range lock is ignored.
 */
export function applyConfidenceOverrides(
  rows: BowlConfidenceRow[],
  overrides: Readonly<Record<string, number>>,
): BowlConfidenceRow[] {
  const count = rows.length
  if (count === 0) return rows
  const generated = [...rows].sort(
    (left, right) => right.confidence - left.confidence || left.game.id.localeCompare(right.game.id),
  )
  const claimed = new Map<number, BowlConfidenceRow>()
  for (const row of generated) {
    const wanted = overrides[row.game.id]
    if (!Number.isInteger(wanted) || wanted < 1 || wanted > count || claimed.has(wanted)) continue
    claimed.set(wanted, row)
  }
  const pinned = new Set([...claimed.values()].map((row) => row.game.id))
  const slots: Array<BowlConfidenceRow | undefined> = Array.from({ length: count + 1 })
  for (const [point, row] of claimed) slots[point] = row
  const open = generated.filter((row) => !pinned.has(row.game.id))
  let nextOpen = 0
  for (let point = count; point >= 1; point -= 1) {
    if (slots[point]) continue
    slots[point] = open[nextOpen]
    nextOpen += 1
  }
  const pointById = new Map<string, number>()
  for (let point = 1; point <= count; point += 1) {
    const row = slots[point]
    if (row) pointById.set(row.game.id, point)
  }
  return rows.map((row) => ({
    ...row,
    confidence: pointById.get(row.game.id) ?? row.confidence,
  }))
}

/**
 * Sandbox fill. Typed points stay put. Every other game takes the next
 * open number in generated order, largest spread first.
 */
export function completeSandboxPoints(
  rows: BowlConfidenceRow[],
  entered: Readonly<Record<string, number>>,
): Record<string, number> {
  return Object.fromEntries(
    applyConfidenceOverrides(rows, entered).map((row) => [row.game.id, row.confidence]),
  )
}

export function bowlConfidencePoints(gameCount: number) {
  if (gameCount <= 0) return 0
  return (gameCount * (gameCount + 1)) / 2
}

export function favoriteLineLabel(row: BowlConfidenceRow) {
  if (!row.priced || row.game.homeSpread == null) return 'No DraftKings number yet'
  if (row.pickSide === 'pickem') return 'Pick\'em'
  if (!row.pickName) return formatFavoriteSpread(row.game.homeSpread)
  return `${row.pickName} ${formatFavoriteSpread(row.game.homeSpread)}`
}

function exampleGame(
  id: string,
  bowlName: string,
  away: string,
  home: string,
  homeSpread: number | null,
  kickoff: string,
): BowlGame {
  return {
    id,
    providerEventId: null,
    bowlName,
    kickoff,
    away: emptyBowlSide(away),
    home: emptyBowlSide(home),
    homeSpread,
    spreadUpdatedAt: null,
  }
}

/** Layout-only sample. Never mixed into the live file. */
export const EXAMPLE_BOWL_GAMES: BowlGame[] = [
  exampleGame(
    'example-lock',
    'Example Bowl',
    'Sample State',
    'Example University',
    -14.5,
    '2026-12-27T17:00:00.000Z',
  ),
  exampleGame(
    'example-solid',
    'Demo Bowl',
    'Placeholder A&M',
    'Demo Tech',
    -7,
    '2026-12-28T20:00:00.000Z',
  ),
  exampleGame(
    'example-lean',
    'Fixture Bowl',
    'Fixture College',
    'Mock State',
    -3,
    '2027-01-01T17:00:00.000Z',
  ),
  exampleGame(
    'example-coin',
    'Coin Flip Classic',
    'Toss-up State',
    'Coin Flip U',
    0,
    '2027-01-02T00:00:00.000Z',
  ),
]
