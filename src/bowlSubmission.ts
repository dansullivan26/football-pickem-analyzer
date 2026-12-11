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
): BowlSubmissionFile {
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
  return { seasonYear: 2026, savedAt: file.savedAt, rows }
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

/** This browser's unpublished card wins until the site file catches up. */
export function chooseBowlSubmission(
  published: BowlSubmissionFile,
  local: BowlSubmissionFile | null,
) {
  if (!local?.savedAt) return published.savedAt ? published : null
  if (!published.savedAt || local.savedAt >= published.savedAt) return local
  return published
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
