import { sameBowlTeam } from './bowlBracket.ts'
import type { NcaafScheduleGame } from './ncaafSchedule.ts'
import { sheetKickoffInstant, type BowlSheetGame, type BowlSheetPick } from './bowlSheet.ts'

export type BowlPoolEntry = {
  pick: BowlSheetPick | null
  points: number | null
}

export type BowlPoolGame = {
  sheetRow: number
  bowlName: string
  away: string
  home: string
  picks: Record<string, BowlPoolEntry>
}

export type BowlPoolFile = {
  seasonYear: number
  players: string[]
  games: BowlPoolGame[]
}

/** A recorded final. `winner` is null on a tie, so nobody scores. */
export type BowlPoolFinal = {
  winner: BowlSheetPick | null
  /** Scores in sheet order: away is Dave’s left team. */
  awayScore: number
  homeScore: number
}

export type BowlPoolStanding = {
  player: string
  earned: number
  remaining: number
  potential: number
  correct: number
  rank: number
}

export type BowlPoolSortColumn =
  | 'correct'
  | 'earned'
  | 'remaining'
  | 'potential'
  | 'win'

export type BowlPoolSort = {
  column: BowlPoolSortColumn
  direction: 'asc' | 'desc'
}

/** Page load order: most points earned, then best possible, then the sheet. */
export const DEFAULT_BOWL_POOL_SORT: BowlPoolSort = {
  column: 'earned',
  direction: 'desc',
}

/** Bowl season only. Earlier meetings of the same schools are not the bowl. */
const WINDOW_START = Date.parse('2026-12-12T00:00:00.000Z')
const WINDOW_END = Date.parse('2027-02-01T00:00:00.000Z')

export function bowlFinalForMatchup(
  away: string,
  home: string,
  schedule: Pick<
    NcaafScheduleGame,
    'kickoff' | 'away' | 'home' | 'awayScore' | 'homeScore'
  >[],
) {
  return finalForSheetGame({ away, home }, schedule)
}

export type PublicBowlFinal = {
  sheetRow: number
  bowlName: string
  away: string
  home: string
  awayScore: number
  homeScore: number
  winnerName: string | null
}

/** Completed bowl rows in sheet order, for a standings page. */
export function publicBowlFinals(
  games: Pick<BowlPoolGame, 'sheetRow' | 'bowlName' | 'away' | 'home'>[],
  schedule: Pick<
    NcaafScheduleGame,
    'kickoff' | 'away' | 'home' | 'awayScore' | 'homeScore'
  >[],
): PublicBowlFinal[] {
  const rows: PublicBowlFinal[] = []
  for (const game of games) {
    const final = finalForSheetGame(game, schedule)
    if (!final) continue
    rows.push({
      sheetRow: game.sheetRow,
      bowlName: game.bowlName,
      away: game.away,
      home: game.home,
      awayScore: final.awayScore,
      homeScore: final.homeScore,
      winnerName:
        final.winner === 'A' ? game.away : final.winner === 'H' ? game.home : null,
    })
  }
  return rows.sort((left, right) => left.sheetRow - right.sheetRow)
}

export function bowlResultsFromSchedule(
  games: Pick<BowlPoolGame, 'sheetRow' | 'away' | 'home'>[],
  schedule: Pick<
    NcaafScheduleGame,
    'kickoff' | 'away' | 'home' | 'awayScore' | 'homeScore'
  >[],
) {
  const results = new Map<number, BowlPoolFinal>()
  for (const game of games) {
    const final = finalForSheetGame(game, schedule)
    if (final) results.set(game.sheetRow, final)
  }
  return results
}

export function scoreBowlPool(
  pool: Pick<BowlPoolFile, 'players' | 'games'>,
  results: ReadonlyMap<number, BowlPoolFinal>,
): BowlPoolStanding[] {
  const totals = new Map(
    pool.players.map((player) => [
      player,
      { player, earned: 0, remaining: 0, correct: 0 },
    ]),
  )
  for (const game of pool.games) {
    const final = results.get(game.sheetRow)
    for (const player of pool.players) {
      const entry = game.picks[player]
      if (!entry || entry.points == null) continue
      const row = totals.get(player)
      if (!row) continue
      if (!final) {
        row.remaining += entry.points
        continue
      }
      if (final.winner && entry.pick === final.winner) {
        row.earned += entry.points
        row.correct += 1
      }
    }
  }
  const ordered = [...totals.values()]
    .map((row) => ({ ...row, potential: row.earned + row.remaining }))
    .sort(
      (left, right) =>
        right.earned - left.earned ||
        right.potential - left.potential ||
        pool.players.indexOf(left.player) - pool.players.indexOf(right.player),
    )
  let rank = 0
  let lastEarned = Number.NaN
  let lastPotential = Number.NaN
  return ordered.map((row, index) => {
    if (row.earned !== lastEarned || row.potential !== lastPotential) {
      rank = index + 1
      lastEarned = row.earned
      lastPotential = row.potential
    }
    return { ...row, rank }
  })
}

/**
 * Display order for the pool table. Ties fall through to the earned order
 * from `scoreBowlPool`.
 */
export function sortBowlPoolStandings(
  rows: readonly BowlPoolStanding[],
  sort: BowlPoolSort & {
    column: Exclude<BowlPoolSortColumn, 'win'>
  },
  players: readonly string[],
): BowlPoolStanding[] {
  const sign = sort.direction === 'asc' ? 1 : -1
  return [...rows].sort((left, right) => {
    const primary = (left[sort.column] - right[sort.column]) * sign
    if (primary !== 0) return primary
    return (
      right.earned - left.earned ||
      right.potential - left.potential ||
      players.indexOf(left.player) - players.indexOf(right.player)
    )
  })
}

/** Rank follows the rows as currently ordered, top to bottom. */
export function rankBowlPoolDisplayOrder(
  rows: readonly BowlPoolStanding[],
): BowlPoolStanding[] {
  return rows.map((row, index) => ({ ...row, rank: index + 1 }))
}

export type LiveBowlPick = {
  player: string
  pick: BowlSheetPick | null
  sideName: string | null
  points: number | null
}

export type CompletedBowlPick = LiveBowlPick & {
  /** True only when this side won. A tie scores nobody. */
  correct: boolean
}

export type CompletedBowlGame = {
  sheetRow: number
  bowlName: string
  away: string
  home: string
  dateLabel: string
  timeLabel: string
  kickoff: string
  awayScore: number
  homeScore: number
  winner: BowlSheetPick | null
  winnerName: string | null
  picks: CompletedBowlPick[]
}

export type LiveBowlGame = {
  sheetRow: number
  bowlName: string
  away: string
  home: string
  dateLabel: string
  timeLabel: string
  kickoff: string
  picks: LiveBowlPick[]
}

/** Calendar date in Eastern time, matching the dates printed on the sheet. */
export function easternDateKey(nowMs: number) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(nowMs))
}

/**
 * Every bowl printed for the current Eastern date, including games that
 * have not kicked off and games that already have a final.
 */
export function todayBowlGames(
  sheetGames: readonly Pick<
    BowlSheetGame,
    'sheetRow' | 'bowlName' | 'date' | 'dateLabel' | 'timeLabel' | 'away' | 'home'
  >[],
  pool: Pick<BowlPoolFile, 'players' | 'games'>,
  nowMs: number,
): LiveBowlGame[] {
  const today = easternDateKey(nowMs)
  const poolByRow = new Map(pool.games.map((game) => [game.sheetRow, game]))
  const cards: LiveBowlGame[] = []
  for (const game of sheetGames) {
    if (game.date !== today) continue
    const poolGame = poolByRow.get(game.sheetRow)
    if (!poolGame) continue
    const kickoff = sheetKickoffInstant(game.date, game.timeLabel) ?? ''
    const picks = poolGamePicks(pool.players, poolGame, game)
    cards.push({
      sheetRow: game.sheetRow,
      bowlName: game.bowlName,
      away: game.away,
      home: game.home,
      dateLabel: game.dateLabel,
      timeLabel: game.timeLabel ?? '',
      kickoff,
      picks,
    })
  }
  return cards.sort((left, right) => {
    if (left.kickoff && right.kickoff && left.kickoff !== right.kickoff) {
      return left.kickoff.localeCompare(right.kickoff)
    }
    if (left.kickoff && !right.kickoff) return -1
    if (!left.kickoff && right.kickoff) return 1
    return left.sheetRow - right.sheetRow
  })
}

/**
 * Bowls the schedule has scored, newest kickoff first. Picks stay in the
 * same points order as the live list, and a correct side is marked.
 */
export function completedBowlGames(
  sheetGames: readonly Pick<
    BowlSheetGame,
    'sheetRow' | 'bowlName' | 'date' | 'dateLabel' | 'timeLabel' | 'away' | 'home'
  >[],
  pool: Pick<BowlPoolFile, 'players' | 'games'>,
  schedule: Pick<NcaafScheduleGame, 'kickoff' | 'away' | 'home' | 'awayScore' | 'homeScore'>[],
): CompletedBowlGame[] {
  const poolByRow = new Map(pool.games.map((game) => [game.sheetRow, game]))
  const cards: CompletedBowlGame[] = []
  for (const game of sheetGames) {
    const poolGame = poolByRow.get(game.sheetRow)
    if (!poolGame) continue
    const final = finalForSheetGame(poolGame, schedule)
    if (!final) continue
    const kickoff = sheetKickoffInstant(game.date, game.timeLabel) ?? ''
    cards.push({
      sheetRow: game.sheetRow,
      bowlName: game.bowlName,
      away: game.away,
      home: game.home,
      dateLabel: game.dateLabel,
      timeLabel: game.timeLabel ?? '',
      kickoff,
      awayScore: final.awayScore,
      homeScore: final.homeScore,
      winner: final.winner,
      winnerName:
        final.winner === 'A' ? game.away : final.winner === 'H' ? game.home : null,
      picks: poolGamePicks(pool.players, poolGame, game).map((pick) => ({
        ...pick,
        correct: final.winner != null && pick.pick === final.winner,
      })),
    })
  }
  return cards.sort(
    (left, right) =>
      right.kickoff.localeCompare(left.kickoff) || right.sheetRow - left.sheetRow,
  )
}

function poolGamePicks(
  players: readonly string[],
  poolGame: BowlPoolGame,
  game: Pick<BowlSheetGame, 'away' | 'home'>,
): LiveBowlPick[] {
  return players
    .map((player) => {
      const entry = poolGame.picks[player]
      const pick = entry?.pick ?? null
      return {
        player,
        pick,
        sideName: pick === 'A' ? game.away : pick === 'H' ? game.home : null,
        points: entry?.points ?? null,
      }
    })
    .sort(
      (left, right) =>
        (right.points ?? -1) - (left.points ?? -1) ||
        left.player.localeCompare(right.player),
    )
}

function finalForSheetGame(
  game: Pick<BowlPoolGame, 'away' | 'home'>,
  schedule: Pick<
    NcaafScheduleGame,
    'kickoff' | 'away' | 'home' | 'awayScore' | 'homeScore'
  >[],
): BowlPoolFinal | null {
  const played = schedule
    .filter((row) => {
      const at = Date.parse(row.kickoff)
      if (!Number.isFinite(at) || at < WINDOW_START || at >= WINDOW_END) return false
      return teamsMatch(game.away, game.home, row.away, row.home)
    })
    .sort((left, right) => right.kickoff.localeCompare(left.kickoff))
  const row = played[0]
  if (!row) return null
  const sheetHomeIsScheduleHome = sameBowlTeam(game.home, row.home)
  const awayScore = sheetHomeIsScheduleHome ? row.awayScore : row.homeScore
  const homeScore = sheetHomeIsScheduleHome ? row.homeScore : row.awayScore
  return {
    winner: awayScore === homeScore ? null : awayScore > homeScore ? 'A' : 'H',
    awayScore,
    homeScore,
  }
}

function teamsMatch(away: string, home: string, scheduleAway: string, scheduleHome: string) {
  return (
    (sameBowlTeam(away, scheduleAway) && sameBowlTeam(home, scheduleHome)) ||
    (sameBowlTeam(away, scheduleHome) && sameBowlTeam(home, scheduleAway))
  )
}
