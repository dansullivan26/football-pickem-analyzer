import { pairLinesFromGames, resolveBowlGames } from './bowlBracket.ts'
import { rankBowlSheetCard } from './bowlConfidence.ts'
import type { BowlGame, BowlPickemFile } from './bowlPickem.ts'
import {
  bowlGamesFromAdminSheet,
  linesFromOfficialSheet,
  type BowlSheetFile,
} from './bowlSheet.ts'

export type BowlRankMove = {
  key: string
  bowlName: string
  away: string
  home: string
  beforePoints: number
  afterPoints: number
  beforeSpread: string
  afterSpread: string
}

const STORAGE_KEY = 'bowl-rank-moves-seen'

/**
 * Book lines from just before the latest pull that changed a number.
 * Null when that pull did not record the previous spread.
 */
export function gamesBeforeLatestPull(file: BowlPickemFile): BowlGame[] | null {
  if (!file.oddsUpdatedAt) return null
  const changed = file.games.filter((game) => game.spreadUpdatedAt === file.oddsUpdatedAt)
  if (changed.length === 0) return null
  if (changed.some((game) => !Object.hasOwn(game, 'previousHomeSpread'))) return null
  return file.games.map((game) => {
    if (game.spreadUpdatedAt !== file.oddsUpdatedAt) return game
    return { ...game, homeSpread: game.previousHomeSpread ?? null }
  })
}

function rankedLines(sheet: BowlSheetFile, games: BowlGame[]) {
  const base = bowlGamesFromAdminSheet(sheet)
  const resolved = resolveBowlGames(base, {}, pairLinesFromGames(games))
  return linesFromOfficialSheet(sheet, rankBowlSheetCard(resolved), 'sheet')
}

/** Generated confidence changes caused by the latest DraftKings pull. */
export function bowlRankMoves(
  sheet: BowlSheetFile,
  current: readonly BowlGame[],
  previous: readonly BowlGame[] | null,
): BowlRankMove[] {
  if (!previous) return []
  const before = new Map(rankedLines(sheet, [...previous]).map((line) => [line.key, line]))
  const moves: BowlRankMove[] = []
  for (const line of rankedLines(sheet, [...current])) {
    const prior = before.get(line.key)
    if (!prior || prior.points == null || line.points == null) continue
    if (prior.points === line.points) continue
    moves.push({
      key: line.key,
      bowlName: line.bowlName,
      away: line.away,
      home: line.home,
      beforePoints: prior.points,
      afterPoints: line.points,
      beforeSpread: prior.spreadLabel,
      afterSpread: line.spreadLabel,
    })
  }
  return moves.sort(
    (left, right) =>
      Math.abs(right.afterPoints - right.beforePoints) -
        Math.abs(left.afterPoints - left.beforePoints) || right.afterPoints - left.afterPoints,
  )
}

export function bowlRankMoveSignature(
  oddsUpdatedAt: string,
  moves: readonly BowlRankMove[],
) {
  return `${oddsUpdatedAt}|${moves
    .map((move) => `${move.key}:${move.beforePoints}>${move.afterPoints}`)
    .join(',')}`
}

export function readSeenRankMoves(
  storage: Pick<Storage, 'getItem'> | null = typeof localStorage === 'undefined'
    ? null
    : localStorage,
) {
  if (!storage) return ''
  try {
    return storage.getItem(STORAGE_KEY) ?? ''
  } catch {
    return ''
  }
}

export function rememberSeenRankMoves(
  signature: string,
  storage: Pick<Storage, 'setItem'> | null = typeof localStorage === 'undefined'
    ? null
    : localStorage,
) {
  if (!storage) return
  try {
    storage.setItem(STORAGE_KEY, signature)
  } catch {
    // The note can show again next visit if storage is blocked.
  }
}
