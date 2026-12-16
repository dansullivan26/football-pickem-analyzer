import type { BowlGuesses } from './bowlBracket.ts'
import { formatBowlSpread } from './bowlPickem.ts'
import type { BowlSheetLine, BowlSheetPick } from './bowlSheet.ts'

export type LockedLineMove = 'better' | 'worse'

export type BowlSubmissionRow = {
  key: string
  pick: BowlSheetPick | null
  points: number | null
  spread: number | null
  spreadLabel: string
  favoriteOdds: number | null
}

export type BowlSubmissionFile = {
  seasonYear: number
  savedAt: string | null
  rows: BowlSubmissionRow[]
  /** Locked CFP path. Keys are `advance:<sheet game id>`. */
  advances?: BowlGuesses
}

export const BOWL_SUBMISSION_STORAGE_KEY = 'bowl-submission-2026'
const ROW_COUNT = 48

export function submissionFromLines(
  seasonYear: number,
  lines: Pick<
    BowlSheetLine,
    'key' | 'pick' | 'points' | 'spread' | 'spreadLabel' | 'favoriteOdds'
  >[],
  savedAt: string,
  advances?: BowlGuesses,
): BowlSubmissionFile {
  const path = cleanAdvances(advances)
  return {
    seasonYear,
    savedAt,
    rows: lines.map((line) => ({
      key: line.key,
      pick: line.pick,
      points: line.points,
      spread: line.spread,
      spreadLabel: line.spreadLabel,
      favoriteOdds: line.favoriteOdds,
    })),
    ...(path ? { advances: path } : {}),
  }
}

export function parseBowlSubmission(raw: unknown): BowlSubmissionFile {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Bowl submission must be an object.')
  }
  const file = raw as Record<string, unknown>
  if (file.seasonYear !== 2026) throw new Error('seasonYear must be 2026.')
  if (typeof file.savedAt !== 'string' || !Number.isFinite(Date.parse(file.savedAt))) {
    throw new Error('savedAt must be a time.')
  }
  if (!Array.isArray(file.rows) || file.rows.length !== ROW_COUNT) {
    throw new Error(`Expected ${ROW_COUNT} rows.`)
  }
  const seen = new Set<string>()
  const rows = file.rows.map((row, index) => {
    const parsed = parseRow(row, index + 1)
    if (seen.has(parsed.key)) throw new Error(`Duplicate row ${parsed.key}.`)
    seen.add(parsed.key)
    return parsed
  })
  const advances = parseAdvances(file.advances)
  return {
    seasonYear: 2026,
    savedAt: file.savedAt,
    rows,
    ...(advances ? { advances } : {}),
  }
}

function cleanAdvances(advances: BowlGuesses | undefined) {
  if (!advances) return undefined
  const path: BowlGuesses = {}
  for (const [key, team] of Object.entries(advances)) {
    if (key.startsWith('advance:') && team.trim()) path[key] = team
  }
  return Object.keys(path).length ? path : undefined
}

function parseAdvances(value: unknown) {
  if (value == null) return undefined
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('advances must be an object.')
  }
  const path: BowlGuesses = {}
  for (const [key, team] of Object.entries(value)) {
    if (!key.startsWith('advance:') || typeof team !== 'string' || !team.trim()) {
      throw new Error('advances must map a CFP game to a team.')
    }
    path[key] = team
  }
  return Object.keys(path).length ? path : undefined
}

export function submissionByKey(file: BowlSubmissionFile) {
  return new Map(file.rows.map((row) => [row.key, row]))
}

/** Points the picked side is getting. Negative means that side is laying them. */
export function pickedSideSpread(spread: number, pick: BowlSheetPick) {
  return pick === 'H' ? spread : -spread
}

/**
 * The locked number is better when the picked side is getting more points
 * (or laying fewer) than the live DraftKings line offers now.
 */
export function lockedLineMove(
  lockedSpread: number | null,
  liveSpread: number | null,
  pick: BowlSheetPick | null,
): LockedLineMove | null {
  if (lockedSpread == null || liveSpread == null || pick == null) return null
  const locked = pickedSideSpread(lockedSpread, pick)
  const live = pickedSideSpread(liveSpread, pick)
  if (locked === live) return null
  return locked > live ? 'better' : 'worse'
}

/** Favorite on Dave’s sheet. A negative spread means the right team (H). */
export function liveFavoritePick(spread: number | null): BowlSheetPick | null {
  if (spread == null || spread === 0) return null
  return spread < 0 ? 'H' : 'A'
}

/** The live favorite is the other side from the one that was locked. */
export function favoriteFlipped(
  lockedPick: BowlSheetPick | null,
  liveSpread: number | null,
) {
  const favorite = liveFavoritePick(liveSpread)
  return lockedPick != null && favorite != null && lockedPick !== favorite
}

export function favoriteFlipTitle(
  lockedPick: BowlSheetPick | null,
  liveSpread: number | null,
) {
  const favorite = liveFavoritePick(liveSpread)
  if (!lockedPick || !favorite || lockedPick === favorite) return undefined
  return `Live favorite flipped to ${favorite}. You locked ${lockedPick}.`
}

export const BOWL_MOVER_LIMIT = 5

export type BowlLineMover = {
  key: string
  bowlName: string
  sideName: string
  pick: BowlSheetPick | null
  /** How far the 1–N confidence value moved. */
  pointShift: number
  lockedPoints: number
  livePoints: number
  /** Your side's DraftKings number then and now. */
  lockedLabel: string
  liveLabel: string
  livePick: BowlSheetPick | null
  sideFlipped: boolean
}

/**
 * Games whose locked confidence points sit above today's spread rank, and
 * games that sit below it. A point can move because this line moved or
 * because other lines reshuffled the 1–N order. A game with no live
 * spread is still parked at the bottom of the card, so it is not a rank yet.
 */
export function bowlLineMovers(
  lines: Pick<BowlSheetLine, 'key' | 'bowlName' | 'away' | 'home' | 'spread' | 'points' | 'pick'>[],
  saved: Pick<BowlSubmissionRow, 'key' | 'pick' | 'spread' | 'points'>[],
  limit = BOWL_MOVER_LIMIT,
): { more: BowlLineMover[]; fewer: BowlLineMover[] } {
  const savedByKey = new Map(saved.map((row) => [row.key, row]))
  const movers: BowlLineMover[] = []
  for (const line of lines) {
    const row = savedByKey.get(line.key)
    if (line.spread == null) continue
    if (!row || row.points == null || line.points == null || row.points === line.points) continue
    const pick = row.pick
    movers.push({
      key: line.key,
      bowlName: line.bowlName,
      sideName: pick === 'A' ? line.away : pick === 'H' ? line.home : 'Open',
      pick,
      pointShift: Math.abs(line.points - row.points),
      lockedPoints: row.points,
      livePoints: line.points,
      lockedLabel: sideSpreadLabel(row.spread, pick),
      liveLabel: sideSpreadLabel(line.spread, pick),
      livePick: line.pick,
      sideFlipped: Boolean(pick && line.pick && pick !== line.pick),
    })
  }
  const byShift = (left: BowlLineMover, right: BowlLineMover) =>
    right.pointShift - left.pointShift ||
    left.bowlName.localeCompare(right.bowlName) ||
    left.key.localeCompare(right.key)
  const ordered = movers.sort(byShift)
  return {
    more: ordered.filter((row) => row.lockedPoints > row.livePoints).slice(0, limit),
    fewer: ordered.filter((row) => row.lockedPoints < row.livePoints).slice(0, limit),
  }
}

function sideSpreadLabel(spread: number | null, pick: BowlSheetPick | null) {
  if (spread == null) return '—'
  if (!pick) return formatBowlSpread(spread)
  return formatBowlSpread(pickedSideSpread(spread, pick))
}

export function formatPointShift(shift: number) {
  const label = Number.isInteger(shift) ? String(shift) : shift.toFixed(1)
  return `${label} pt${shift === 1 ? '' : 's'}`
}

export function lockedLineTitle(
  move: LockedLineMove | null,
  lockedSpread: number | null,
  liveSpread: number | null,
  pick: BowlSheetPick | null,
) {
  if (!move || lockedSpread == null || liveSpread == null || pick == null) return undefined
  const yours = formatBowlSpread(pickedSideSpread(lockedSpread, pick))
  const live = formatBowlSpread(pickedSideSpread(liveSpread, pick))
  const word = move === 'better' ? 'Better' : 'Worse'
  return `${word} than the live line for this side. You had ${yours}; DraftKings is ${live} now.`
}

export type LockedPickResult = 'won' | 'lost'

/** Your frozen A/H against a posted final. A tie is not a win or a loss. */
export function lockedPickResult(
  pick: BowlSheetPick | null | undefined,
  winner: BowlSheetPick | null | undefined,
): LockedPickResult | null {
  if (!pick || winner == null) return null
  return pick === winner ? 'won' : 'lost'
}

/** This browser's unpublished card wins until the site file catches up. */
export function chooseBowlSubmission(
  published: BowlSubmissionFile,
  local: BowlSubmissionFile | null,
) {
  const chosen = !local?.savedAt
    ? published.savedAt
      ? published
      : null
    : !published.savedAt || local.savedAt >= published.savedAt
      ? local
      : published
  if (!chosen) return null
  if (chosen.advances && Object.keys(chosen.advances).length) return chosen
  const other = chosen === local ? published : local
  if (!other?.advances || !Object.keys(other.advances).length) return chosen
  return { ...chosen, advances: other.advances }
}

export function readStoredSubmission(): BowlSubmissionFile | null {
  if (typeof localStorage === 'undefined') return null
  try {
    const raw = localStorage.getItem(BOWL_SUBMISSION_STORAGE_KEY)
    if (!raw) return null
    return parseBowlSubmission(JSON.parse(raw))
  } catch {
    return null
  }
}

export function writeStoredSubmission(file: BowlSubmissionFile) {
  try {
    localStorage.setItem(BOWL_SUBMISSION_STORAGE_KEY, JSON.stringify(file))
  } catch {
    // Private mode can block localStorage. The published file still lands.
  }
}

function parseRow(raw: unknown, index: number): BowlSubmissionRow {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(`Row ${index} must be an object.`)
  }
  const row = raw as Record<string, unknown>
  const key = row.key
  if (typeof key !== 'string' || !/^sheet-2026-\d+$/.test(key)) {
    throw new Error(`Row ${index} has a bad key.`)
  }
  const pick = row.pick
  if (pick !== null && pick !== 'A' && pick !== 'H') {
    throw new Error(`Row ${index} pick must be A, H, or blank.`)
  }
  const points = row.points
  if (
    points !== null &&
    (typeof points !== 'number' || !Number.isInteger(points) || points < 1 || points > ROW_COUNT)
  ) {
    throw new Error(`Row ${index} points must be 1–${ROW_COUNT} or blank.`)
  }
  const spread = row.spread
  if (spread !== null && typeof spread !== 'number') {
    throw new Error(`Row ${index} spread must be a number or blank.`)
  }
  if (typeof row.spreadLabel !== 'string' || !row.spreadLabel) {
    throw new Error(`Row ${index} needs a spread label.`)
  }
  const favoriteOdds = row.favoriteOdds
  if (favoriteOdds !== null && typeof favoriteOdds !== 'number') {
    throw new Error(`Row ${index} price must be a number or blank.`)
  }
  return {
    key,
    pick,
    points,
    spread,
    spreadLabel: row.spreadLabel,
    favoriteOdds,
  }
}
