import {
  advanceKey,
  isConcreteSide,
  sameBowlTeam,
  type BowlGuesses,
} from './bowlBracket.ts'
import {
  pickCodeForSide,
  type BowlConfidenceRow,
} from './bowlConfidence.ts'
import {
  emptyBowlSide,
  formatBowlSpread,
  formatBowlSpreadSize,
  type BowlGame,
} from './bowlPickem.ts'

export type BowlSheetPick = 'A' | 'H'

export type BowlSheetGame = {
  sheetRow: number
  bowlName: string
  location: string | null
  date: string
  dateLabel: string
  timeLabel: string | null
  away: string
  home: string
  submittedPick: BowlSheetPick | null
  /** Filled only on a returned workbook. A blank admin sheet is null. */
  submittedPoints: number | null
}

export type BowlSheetFile = {
  seasonYear: number
  seasonLabel: string
  pointMax: number
  source: string
  games: BowlSheetGame[]
}

export type BowlSheetLine = {
  key: string
  dateLabel: string
  /** Printed kickoff, used to sort the date column. Missing dates sort last. */
  kickoff: string | null
  bowlName: string
  location: string | null
  timeLabel: string | null
  away: string
  home: string
  pick: BowlSheetPick | null
  points: number | null
  /** Dave’s right-hand team. Negative means that team is laying points. */
  spread: number | null
  spreadLabel: string
  /** American odds of the favorite. Shown when other games share this spread. */
  favoriteOdds: number | null
  duplicate: boolean
  tba: boolean
  /** CFP row whose matchup is not set. Point value still counts; A/H stays blank. */
  openPick: boolean
  /** Resolved teams when the sheet still says winner-of or bowl winner. */
  projection: string | null
}

export const BOWL_SHEET_HEADER = [
  'DATE',
  'BOWL',
  'LOCATION',
  'TIME',
  'AWAY  VS  HOME',
  'A or H',
  'Point Value',
] as const

export function isTbaMatchup(away: string, home: string) {
  return (
    !away.trim() ||
    !home.trim() ||
    away.trim().toUpperCase() === 'TBA' ||
    home.trim().toUpperCase() === 'TBA'
  )
}

/** Both sides are named schools. Winner-of and bowl-winner slots are not. */
export function matchupPickReady(away: string, home: string) {
  return isConcreteSide(away) && isConcreteSide(home)
}

export function sheetGameId(seasonYear: number, sheetRow: number) {
  return `sheet-${seasonYear}-${sheetRow}`
}

const SHEET_TIME_ZONE = 'America/New_York'

function parseSheetClock(timeLabel: string | null | undefined) {
  const match = (timeLabel ?? '').match(/(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)/i)
  if (!match) return null
  let hour = Number(match[1])
  const minute = Number(match[2] ?? '0')
  const meridiem = match[3].toLowerCase().replace(/\./g, '')
  if (meridiem === 'am') {
    if (hour === 12) hour = 0
  } else if (hour !== 12) {
    hour += 12
  }
  if (hour > 23 || minute > 59) return null
  return { hour, minute }
}

function wallClockAsUtc(ms: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(ms))
  const value = (type: string) => parts.find((part) => part.type === type)?.value
  const year = value('year')
  const month = value('month')
  const day = value('day')
  const hour = value('hour')
  const minute = value('minute')
  const second = value('second')
  if (!year || !month || !day || !hour || !minute || !second) return null
  const normalizedHour = hour === '24' ? '00' : hour
  const stamp = Date.parse(`${year}-${month}-${day}T${normalizedHour}:${minute}:${second}.000Z`)
  return Number.isFinite(stamp) ? stamp : null
}

/**
 * Clock time printed on the admin sheet, stored as UTC so same-day ties
 * sort by that clock. A missing or TBA time sorts after any printed time
 * that day. The stamp is only a rank key; the sheet still shows timeLabel.
 */
export function sheetKickoff(date: string | null | undefined, timeLabel: string | null | undefined) {
  if (!date) return null
  const clock = parseSheetClock(timeLabel)
  if (!clock) return `${date}T23:59:00.000Z`
  const hh = String(clock.hour).padStart(2, '0')
  const mm = String(clock.minute).padStart(2, '0')
  return `${date}T${hh}:${mm}:00.000Z`
}

/** Printed Eastern kickoff as a real instant. TBA and blank times are not a kickoff. */
export function sheetKickoffInstant(
  date: string | null | undefined,
  timeLabel: string | null | undefined,
) {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null
  const clock = parseSheetClock(timeLabel)
  if (!clock) return null
  const hh = String(clock.hour).padStart(2, '0')
  const mm = String(clock.minute).padStart(2, '0')
  const wall = Date.parse(`${date}T${hh}:${mm}:00.000Z`)
  if (!Number.isFinite(wall)) return null
  const shown = wallClockAsUtc(wall, SHEET_TIME_ZONE)
  if (shown == null) return null
  let utc = wall - (shown - wall)
  const shownAtUtc = wallClockAsUtc(utc, SHEET_TIME_ZONE)
  if (shownAtUtc != null && shownAtUtc !== wall) utc -= shownAtUtc - wall
  return new Date(utc).toISOString()
}

export function bowlSheetMatchup(away: string, home: string) {
  return `${away} vs ${home}`
}

export function formatSheetDate(iso: string | null | undefined) {
  if (!iso) return ''
  const stamp = Date.parse(iso.length === 10 ? `${iso}T12:00:00.000Z` : iso)
  if (!Number.isFinite(stamp)) return iso
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: iso.length === 10 ? 'UTC' : undefined,
  }).format(new Date(stamp))
}

export function formatSheetTime(iso: string | null | undefined) {
  if (!iso || iso.length === 10) return null
  const stamp = Date.parse(iso)
  if (!Number.isFinite(stamp)) return null
  return new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(new Date(stamp))
}

/** Show only the points someone typed. Missing games stay blank. */
export function linesWithEnteredPoints(
  lines: BowlSheetLine[],
  entered: Readonly<Record<string, number>>,
): BowlSheetLine[] {
  return markDuplicates(
    lines.map((line) => ({
      ...line,
      points: entered[line.key] ?? null,
    })),
  )
}

/** Highest point first. Blank cells stay at the bottom in their current order. */
export function sortBowlSheetByPoints(lines: BowlSheetLine[]): BowlSheetLine[] {
  return lines
    .map((line, index) => ({ line, index }))
    .sort((left, right) => {
      const leftPoints = left.line.points ?? -1
      const rightPoints = right.line.points ?? -1
      if (leftPoints !== rightPoints) return rightPoints - leftPoints
      return left.index - right.index
    })
    .map((entry) => entry.line)
}

function markDuplicates(lines: BowlSheetLine[]): BowlSheetLine[] {
  const dups = duplicatePointValues(lines.map((line) => line.points))
  return lines.map((line) => ({
    ...line,
    duplicate: line.points != null && dups.has(line.points),
  }))
}

export function linesFromAdminSheet(sheet: BowlSheetFile): BowlSheetLine[] {
  return markDuplicates(
    [...sheet.games]
      .sort((left, right) => left.sheetRow - right.sheetRow)
      .map((game) => ({
        key: `sheet-${sheet.seasonYear}-${game.sheetRow}`,
        dateLabel: game.dateLabel,
        kickoff: sheetKickoff(game.date, game.timeLabel),
        bowlName: game.bowlName,
        location: game.location,
        timeLabel: game.timeLabel,
        away: game.away,
        home: game.home,
        pick: game.submittedPick,
        points: game.submittedPoints,
        spread: null,
        spreadLabel: '—',
        favoriteOdds: null,
        duplicate: false,
        tba: isTbaMatchup(game.away, game.home),
        openPick: false,
        projection: null,
      })),
  )
}

export function linesFromRankedGames(
  games: BowlGame[],
  ranked: BowlConfidenceRow[],
  order: 'sheet' | 'confidence',
): BowlSheetLine[] {
  const byId = new Map(ranked.map((row) => [row.game.id, row]))
  const ordered = [...games].sort((left, right) => {
    if (order === 'confidence') {
      return (byId.get(right.id)?.confidence ?? 0) - (byId.get(left.id)?.confidence ?? 0)
    }
    return (
      (left.kickoff ?? '').localeCompare(right.kickoff ?? '') ||
      (left.bowlName ?? '').localeCompare(right.bowlName ?? '') ||
      left.id.localeCompare(right.id)
    )
  })
  return markDuplicates(
    ordered.map((game) => {
      const row = byId.get(game.id)
      return {
        key: game.id,
        dateLabel: formatSheetDate(game.kickoff),
        kickoff: game.kickoff,
        bowlName: game.bowlName ?? 'Bowl game',
        location: game.location ?? null,
        timeLabel: game.timeLabel ?? formatSheetTime(game.kickoff),
        away: game.away.name,
        home: game.home.name,
        pick: row ? pickCodeForSide(row.pickSide) : null,
        points: row?.confidence ?? null,
        spread: row?.priced ? row.game.homeSpread : null,
        spreadLabel: row?.priced ? formatBowlSpreadSize(row.game.homeSpread) : '—',
        favoriteOdds: row?.priced ? row.game.favoriteOdds ?? null : null,
        duplicate: false,
        tba: isTbaMatchup(game.away.name, game.home.name),
        openPick: false,
        projection: null,
      }
    }),
  )
}

/** A is Dave’s left team. H is the right team. */
export function sheetSideSpreadLabel(
  homeSpread: number | null | undefined,
  side: BowlSheetPick,
  team: string,
) {
  if (typeof homeSpread !== 'number') return null
  const spread = side === 'H' ? homeSpread : -homeSpread
  if (spread === 0) return `${team} PK`
  return `${team} ${formatBowlSpread(spread)}`
}

export function pickedSheetSide(
  away: string,
  home: string,
  picked: string | null | undefined,
): BowlSheetPick | null {
  if (!picked) return null
  if (sameBowlTeam(picked, away)) return 'A'
  if (sameBowlTeam(picked, home)) return 'H'
  return null
}

/**
 * Official admin card. Row text stays exactly as printed (A is the left
 * team, H is the right team). Point values come from the ranked DraftKings
 * card. A named game uses the path pick for A/H when one is set, and the
 * favorite otherwise. Open CFP rounds keep the lowest points and a blank
 * A/H until the matchup is official.
 */
export function linesFromOfficialSheet(
  sheet: BowlSheetFile,
  ranked: BowlConfidenceRow[],
  order: 'sheet' | 'confidence',
  guesses: BowlGuesses = {},
): BowlSheetLine[] {
  const byId = new Map(ranked.map((row) => [row.game.id, row]))
  const ordered = [...sheet.games].sort((left, right) => {
    if (order === 'confidence') {
      const leftPoints = byId.get(sheetGameId(sheet.seasonYear, left.sheetRow))?.confidence ?? 0
      const rightPoints = byId.get(sheetGameId(sheet.seasonYear, right.sheetRow))?.confidence ?? 0
      return rightPoints - leftPoints || left.sheetRow - right.sheetRow
    }
    return left.sheetRow - right.sheetRow
  })
  return markDuplicates(
    ordered.map((game) => {
      const gameId = sheetGameId(sheet.seasonYear, game.sheetRow)
      const row = byId.get(gameId)
      const openPick = !matchupPickReady(game.away, game.home)
      const chosenSide = openPick
        ? null
        : pickedSheetSide(game.away, game.home, guesses[advanceKey(gameId)])
      const projectedAway = row?.game.away.name
      const projectedHome = row?.game.home.name
      const projection =
        projectedAway &&
        projectedHome &&
        isConcreteSide(projectedAway) &&
        isConcreteSide(projectedHome) &&
        (projectedAway !== game.away || projectedHome !== game.home)
          ? `${projectedAway} vs ${projectedHome}`
          : null
      return {
        key: gameId,
        dateLabel: game.dateLabel,
        kickoff: sheetKickoff(game.date, game.timeLabel),
        bowlName: game.bowlName,
        location: game.location,
        timeLabel: game.timeLabel,
        away: game.away,
        home: game.home,
        pick: openPick ? null : chosenSide ?? row?.pickCode ?? null,
        points: row?.confidence ?? null,
        spread: row?.priced ? row.game.homeSpread : null,
        spreadLabel: row?.priced ? formatBowlSpreadSize(row.game.homeSpread) : '—',
        favoriteOdds: row?.priced ? row.game.favoriteOdds ?? null : null,
        duplicate: false,
        tba: isTbaMatchup(game.away, game.home),
        openPick,
        projection,
      }
    }),
  )
}

export function formatBowlSheetTsv(lines: BowlSheetLine[]) {
  const rows = lines.map((line) =>
    [
      line.dateLabel,
      line.bowlName,
      line.location ?? '',
      line.timeLabel ?? '',
      bowlSheetMatchup(line.away, line.home),
      line.pick ?? '',
      line.points ?? '',
    ].join('\t'),
  )
  return [BOWL_SHEET_HEADER.join('\t'), ...rows].join('\n')
}

/**
 * Columns F and G only: A/H, then the point. No header, so a paste onto
 * the first game row of the workbook fills those two cells downward.
 */
export function formatBowlPicksTsv(
  lines: Pick<BowlSheetLine, 'pick' | 'points'>[],
) {
  return lines.map((line) => [line.pick ?? '', line.points ?? ''].join('\t')).join('\n')
}

function sheetRowFromLineKey(key: string) {
  const match = /^sheet-\d+-(\d+)$/.exec(key)
  return match ? Number(match[1]) : Number.POSITIVE_INFINITY
}

/**
 * Workbook row order. A postponed game can leave the printed date order
 * out of step with the sheet, and the picks paste follows the sheet rows.
 */
export function sortBowlSheetByWorkbook(lines: BowlSheetLine[]): BowlSheetLine[] {
  return lines
    .map((line, index) => ({ line, index }))
    .sort((left, right) => {
      const leftRow = sheetRowFromLineKey(left.line.key)
      const rightRow = sheetRowFromLineKey(right.line.key)
      if (leftRow !== rightRow) return leftRow - rightRow
      return left.index - right.index
    })
    .map((entry) => entry.line)
}

/** Spread sizes that appear on more than one row. Blanks are ignored. */
export function spreadLabelsWithCompany(
  lines: Pick<BowlSheetLine, 'spreadLabel'>[],
) {
  const counts = new Map<string, number>()
  for (const line of lines) {
    if (line.spreadLabel === '—') continue
    counts.set(line.spreadLabel, (counts.get(line.spreadLabel) ?? 0) + 1)
  }
  return new Set(
    [...counts].filter(([, count]) => count > 1).map(([label]) => label),
  )
}

function spreadSize(value: number | null) {
  return value == null ? null : Math.abs(value)
}

/** Early puts the soonest kickoff first. Missing dates stay at the bottom. */
export function sortBowlSheetByDate(
  lines: BowlSheetLine[],
  direction: 'early' | 'late',
): BowlSheetLine[] {
  const sign = direction === 'early' ? 1 : -1
  return lines
    .map((line, index) => ({ line, index }))
    .sort((left, right) => {
      if (!left.line.kickoff && !right.line.kickoff) return left.index - right.index
      if (!left.line.kickoff) return 1
      if (!right.line.kickoff) return -1
      if (left.line.kickoff !== right.line.kickoff) {
        return left.line.kickoff < right.line.kickoff ? -sign : sign
      }
      return left.index - right.index
    })
    .map((entry) => entry.line)
}

/**
 * High puts the largest favorite first. The same number then follows the
 * favorite's price, more expensive first. Low reverses both. Blank lines
 * stay at the bottom.
 */
export function sortBowlSheetBySpread(
  lines: BowlSheetLine[],
  direction: 'high' | 'low',
): BowlSheetLine[] {
  const sign = direction === 'high' ? -1 : 1
  return lines
    .map((line, index) => ({ line, index }))
    .sort((left, right) => {
      const leftSize = spreadSize(left.line.spread)
      const rightSize = spreadSize(right.line.spread)
      if (leftSize == null && rightSize == null) return left.index - right.index
      if (leftSize == null) return 1
      if (rightSize == null) return -1
      if (leftSize !== rightSize) return (leftSize - rightSize) * sign
      const leftPrice =
        typeof left.line.favoriteOdds === 'number' ? left.line.favoriteOdds : null
      const rightPrice =
        typeof right.line.favoriteOdds === 'number' ? right.line.favoriteOdds : null
      if (leftPrice != null || rightPrice != null) {
        if (leftPrice == null) return direction === 'high' ? 1 : -1
        if (rightPrice == null) return direction === 'high' ? -1 : 1
        if (leftPrice !== rightPrice) {
          return direction === 'high' ? leftPrice - rightPrice : rightPrice - leftPrice
        }
      }
      return left.index - right.index
    })
    .map((entry) => entry.line)
}

export function duplicatePointValues(values: Array<number | null | undefined>) {
  const counts = new Map<number, number>()
  for (const value of values) {
    if (value == null) continue
    counts.set(value, (counts.get(value) ?? 0) + 1)
  }
  return new Set(
    [...counts.entries()]
      .filter(([, count]) => count > 1)
      .map(([value]) => value),
  )
}

export function bowlGamesFromAdminSheet(sheet: BowlSheetFile): BowlGame[] {
  return sheet.games.map((game) => ({
    id: sheetGameId(sheet.seasonYear, game.sheetRow),
    providerEventId: null,
    bowlName: game.bowlName,
    location: game.location,
    timeLabel: game.timeLabel,
    kickoff: sheetKickoff(game.date, game.timeLabel),
    away: emptyBowlSide(game.away),
    home: emptyBowlSide(game.home),
    homeSpread: null,
    spreadUpdatedAt: null,
  }))
}
