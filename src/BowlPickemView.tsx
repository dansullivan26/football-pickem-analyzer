import { useEffect, useMemo, useState } from 'react'
import BowlRankMovesModal from './BowlRankMovesModal'
import {
  applyConfidenceOverrides,
  completeSandboxPoints,
  favoriteLineLabel,
  rankBowlConfidence,
  rankBowlSheetCard,
  type BowlConfidenceRow,
} from './bowlConfidence'
import sandbox2025Data from './data/bowl-cfp-sandbox-2025.json'
import lastYearSheetData from './data/bowl-sheet-2025.json'
import sheet2026Data from './data/bowl-sheet-2026.json'
import {
  bowlRankMoveSignature,
  bowlRankMoves,
  gamesBeforeLatestPull,
  readSeenRankMoves,
  rememberSeenRankMoves,
} from './bowlRankMoves'
import {
  cfpAdvanceQuestions,
  sameBowlTeam,
  cfpTeamNames,
  hasBracketQuestions,
  pairLinesFromGames,
  toggleAdvanceGuess,
  resolveBowlGames,
  tbaSlotsFromGames,
  winnerForksFromGames,
  type BowlGuesses,
  type BowlPairLine,
  type CfpAdvanceQuestion,
  type TbaSlot,
  type WinnerFork,
} from './bowlBracket'
import {
  BOWL_OPT_OUT_LABELS,
  BOWL_STAFF_CHANGE_LABELS,
  BOWL_STAFF_ROLE_LABELS,
  attachRosterToBowlGames,
  formatAmericanOdds,
  type BowlGame,
  type BowlOptOut,
  type BowlPickemFile,
  type BowlStaffChange,
} from './bowlPickem'
import poolData from './data/bowl-pool-2026.json'
import submissionData from './data/bowl-submission-2026.json'
import {
  bowlFinalForMatchup,
  bowlResultsFromSchedule,
  DEFAULT_BOWL_POOL_SORT,
  completedBowlGames,
  easternDateKey,
  todayBowlGames,
  rankBowlPoolDisplayOrder,
  scoreBowlPool,
  sortBowlPoolStandings,
  type BowlPoolSort,
  type BowlPoolSortColumn,
  type BowlPoolFile,
  type BowlPoolFinal,
} from './bowlPool'
import type { NcaafScheduleFile, NcaafScheduleGame } from './ncaafSchedule'
import {
  bowlDayOutlook,
  bowlDayWriteup,
  formatWinPercent,
  simulateBowlWinChances,
  type BowlDayOutlook,
  type BowlWinChance,
} from './bowlWinChance'
import { dispatchBowlSubmission } from './dispatchBowlSubmission'
import { dispatchLastKickoff } from './dispatchLastKickoff'
import {
  bowlLineMovers,
  chooseBowlSubmission,
  formatPointShift,
  parseBowlSubmission,
  readStoredSubmission,
  favoriteFlipTitle,
  favoriteFlipped,
  lockedLineMove,
  lockedLineTitle,
  lockedPickResult,
  submissionByKey,
  submissionFromLines,
  writeStoredSubmission,
  type BowlSubmissionFile,
  type BowlSubmissionRow,
  type LockedPickResult,
} from './bowlSubmission'
import {
  bowlGamesFromAdminSheet,
  formatBowlPicksTsv,
  formatBowlSheetTsv,
  linesFromAdminSheet,
  linesFromOfficialSheet,
  linesFromRankedGames,
  linesWithEnteredPoints,
  sortBowlSheetByDate,
  spreadLabelsWithCompany,
  sortBowlSheetByPoints,
  sortBowlSheetBySpread,
  type BowlSheetFile,
  type BowlSheetLine,
} from './bowlSheet'
import type { TeamRosterFile } from './teamRoster'

const lastYearSheet = lastYearSheetData as BowlSheetFile
const sheet2026 = sheet2026Data as BowlSheetFile
const publishedSubmission = submissionData as BowlSubmissionFile
const sandbox2025Lines = sandbox2025Data.lines as BowlPairLine[]
const ADVANCE_STORAGE_KEY = 'bowl-cfp-advances-2026'
const POINT_STORAGE_KEY = 'bowl-point-overrides-2026'
const SANDBOX_POINT_STORAGE_KEY = 'bowl-sandbox-points-2026'
const SANDBOX_ADVANCE_STORAGE_KEY = 'bowl-sandbox-advances-2026'

function publishedAdvances(): BowlGuesses {
  const submission = chooseBowlSubmission(publishedSubmission, readStoredSubmission())
  const locked = submission?.advances ?? {}
  const stored = readStoredAdvances()
  if (!Object.keys(locked).length) return stored
  const merged: BowlGuesses = { ...locked }
  for (const [key, team] of Object.entries(stored)) {
    if (!merged[key]) merged[key] = team
  }
  return merged
}

function readStoredAdvances(key = ADVANCE_STORAGE_KEY): BowlGuesses {
  if (typeof localStorage === 'undefined') return {}
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object') return {}
    const guesses: BowlGuesses = {}
    for (const [entryKey, value] of Object.entries(parsed)) {
      if (typeof value === 'string' && value) guesses[entryKey] = value
    }
    return guesses
  } catch {
    return {}
  }
}

/** Sandbox path starts from the locked card until this browser saves a what-if. */
function readSandboxAdvances(): BowlGuesses {
  if (typeof localStorage === 'undefined') return publishedAdvances()
  try {
    if (!localStorage.getItem(SANDBOX_ADVANCE_STORAGE_KEY)) return publishedAdvances()
  } catch {
    return publishedAdvances()
  }
  return readStoredAdvances(SANDBOX_ADVANCE_STORAGE_KEY)
}

function shortCfpBowl(name: string) {
  return name
    .replace(/^College Football Playoff /, '')
    .replace('Quarterfinal (', '')
    .replace('Semifinal (', '')
    .replace(/\)$/, '')
    .replace('Rose Bowl Bowl', 'Rose Bowl')
}

type BowlTab = '2026' | '2025'
type PageTab = 'sheet' | 'standings' | 'movement'
type SheetView = 'sheet' | 'sandbox'
type SheetMode = 'whatif' | 'submitted'

function formatWhen(iso: string | null | undefined) {
  if (!iso) return null
  const stamp = Date.parse(iso)
  if (!Number.isFinite(stamp)) return null
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(stamp))
}

function readStoredPoints(key: string): Record<string, number> {
  if (typeof localStorage === 'undefined') return {}
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object') return {}
    const points: Record<string, number> = {}
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === 'number' && Number.isInteger(value)) points[key] = value
    }
    return points
  } catch {
    return {}
  }
}

type BowlSheetSort =
  | { column: 'date'; direction: 'early' | 'late' }
  | { column: 'spread'; direction: 'high' | 'low' }
  | null

function SheetTable({
  lines,
  editable,
  pointMax,
  overrides,
  onPoint,
  sort,
  onSort,
  locked,
  schedule,
}: {
  lines: BowlSheetLine[]
  editable: boolean
  pointMax: number
  overrides: Record<string, number>
  onPoint: (gameId: string, point: number | null) => void
  sort: BowlSheetSort
  onSort: (sort: BowlSheetSort) => void
  locked: Map<string, BowlSubmissionRow> | null
  schedule: Pick<NcaafScheduleGame, 'kickoff' | 'away' | 'home' | 'awayScore' | 'homeScore'>[]
}) {
  const sheetSort = sort
  const setSheetSort = (next: BowlSheetSort | ((current: BowlSheetSort) => BowlSheetSort)) => {
    onSort(typeof next === 'function' ? next(sheetSort) : next)
  }
  const pricedTogether = useMemo(
    () => spreadLabelsWithCompany(lines),
    [lines],
  )
  const shown = useMemo(() => {
    if (sheetSort?.column === 'date') return sortBowlSheetByDate(lines, sheetSort.direction)
    if (sheetSort?.column === 'spread') return sortBowlSheetBySpread(lines, sheetSort.direction)
    return lines
  }, [lines, sheetSort])
  const finals = useMemo(() => {
    const byKey = new Map<string, BowlPoolFinal>()
    for (const line of lines) {
      const final = bowlFinalForMatchup(line.away, line.home, schedule)
      if (final) byKey.set(line.key, final)
    }
    return byKey
  }, [lines, schedule])
  return (
    <div className="bowl-sheet-wrap">
      <table className="bowl-sheet">
        <thead>
          <tr>
            <th aria-sort={sheetSort?.column === 'date' ? (sheetSort.direction === 'early' ? 'ascending' : 'descending') : 'none'}>
              <button
                type="button"
                className="bowl-sheet-sort"
                onClick={() =>
                  setSheetSort((current) =>
                    current?.column === 'date'
                      ? current.direction === 'early'
                        ? { column: 'date', direction: 'late' }
                        : null
                      : { column: 'date', direction: 'early' },
                  )
                }
              >
                Date
                {sheetSort?.column === 'date'
                  ? sheetSort.direction === 'early'
                    ? ' ↑'
                    : ' ↓'
                  : ''}
              </button>
            </th>
            <th>Bowl</th>
            <th className="sheet-extra">Location / time</th>
            <th>Away vs Home</th>
            <th aria-sort={sheetSort?.column === 'spread' ? (sheetSort.direction === 'high' ? 'descending' : 'ascending') : 'none'}>
              <button
                type="button"
                className="bowl-sheet-sort"
                onClick={() =>
                  setSheetSort((current) =>
                    current?.column === 'spread'
                      ? current.direction === 'high'
                        ? { column: 'spread', direction: 'low' }
                        : null
                      : { column: 'spread', direction: 'high' },
                  )
                }
              >
                DK
                {sheetSort?.column === 'spread'
                  ? sheetSort.direction === 'high'
                    ? ' ↓'
                    : ' ↑'
                  : ''}
              </button>
            </th>
            <th>A or H</th>
            <th>Pts</th>
            {locked ? (
              <>
                <th className="locked">Your DK</th>
                <th className="locked">Your A/H</th>
                <th className="locked">Your pts</th>
              </>
            ) : null}
          </tr>
        </thead>
        <tbody>
          {shown.map((line) => {
            const saved = locked?.get(line.key)
            const lineMove = saved
              ? lockedLineMove(saved.spread, line.spread, saved.pick)
              : null
            const flipped = saved ? favoriteFlipped(saved.pick, line.spread) : false
            const final = finals.get(line.key) ?? null
            const result = saved ? lockedPickResult(saved.pick, final?.winner) : null
            return (
            <tr key={line.key} className={line.tba ? 'tba' : undefined}>
              <td>{line.dateLabel || 'TBA'}</td>
              <td>
                <strong>{line.bowlName}</strong>
                <ResultMark line={line} result={result} final={final} />
              </td>
              <td className="sheet-extra">
                {line.location ?? '—'}
                {line.timeLabel ? ` · ${line.timeLabel}` : ''}
              </td>
              <td>
                <div className="bowl-sheet-matchup">
                  <span className="bowl-sheet-side">
                    {line.away}
                    <small>A</small>
                  </span>
                  <span className="bowl-sheet-vs">vs</span>
                  <span className="bowl-sheet-side">
                    {line.home}
                    <small>H</small>
                  </span>
                </div>
                {line.projection ? (
                  <small className="bowl-guess-matchup">{line.projection}</small>
                ) : null}
              </td>
              <td
                className={lineMove ? `line-move ${lineMove}` : undefined}
                title={
                  saved
                    ? lockedLineTitle(lineMove, saved.spread, line.spread, saved.pick)
                    : undefined
                }
              >
                <div className="bowl-sheet-spread">
                  <span>{line.spreadLabel}</span>
                  {pricedTogether.has(line.spreadLabel) &&
                  typeof line.favoriteOdds === 'number' ? (
                    <small title="DraftKings price on the favorite">
                      {formatAmericanOdds(line.favoriteOdds)}
                    </small>
                  ) : null}
                </div>
              </td>
              <td
                className={[
                  line.openPick ? 'pick-code deferred' : 'pick-code',
                  flipped ? 'flipped' : null,
                ]
                  .filter(Boolean)
                  .join(' ')}
                title={saved ? favoriteFlipTitle(saved.pick, line.spread) : undefined}
              >
                {line.pick ?? (line.openPick ? 'later' : '—')}
              </td>
              <td className={pointClass(line, overrides)}>
                {editable ? (
                  <PointInput
                    value={line.points}
                    pinned={overrides[line.key] != null}
                    max={pointMax}
                    label={`Points for ${line.away} vs ${line.home}`}
                    onCommit={(point) => onPoint(line.key, point)}
                  />
                ) : (
                  line.points ?? '—'
                )}
              </td>
              {locked ? (
                <>
                  <td className="locked">{saved?.spreadLabel ?? '—'}</td>
                  <td className={saved?.pick ? 'pick-code locked' : 'pick-code deferred locked'}>
                    {saved?.pick ?? 'later'}
                  </td>
                  <td className="points locked">{saved?.points ?? '—'}</td>
                </>
              ) : null}
            </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function ResultMark({
  line,
  result,
  final,
}: {
  line: BowlSheetLine
  result: LockedPickResult | null
  final: BowlPoolFinal | null
}) {
  if (!result || !final) return null
  const score = `${line.away} ${final.awayScore}, ${line.home} ${final.homeScore}`
  const won = result === 'won'
  return (
    <span
      className="bowl-result"
      role="img"
      aria-label={won ? `Won. ${score}` : `Lost. ${score}`}
      title={won ? `Won. ${score}` : `Lost. ${score}`}
    >
      {won ? '✅' : '❌'}
    </span>
  )
}

function pointClass(line: BowlSheetLine, overrides: Record<string, number>) {
  const classes = ['points']
  if (line.duplicate) classes.push('dup')
  if (overrides[line.key] != null) classes.push('pinned')
  return classes.join(' ')
}

function PointInput({
  value,
  pinned,
  max,
  label,
  onCommit,
}: {
  value: number | null
  pinned: boolean
  max: number
  label: string
  onCommit: (point: number | null) => void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const shown = draft ?? (value == null ? '' : String(value))
  return (
    <input
      inputMode="numeric"
      aria-label={label}
      value={shown}
      onFocus={() => setDraft(value == null ? '' : String(value))}
      onChange={(event) =>
        setDraft(event.target.value.replace(/[^\d]/g, '').slice(0, String(max).length))
      }
      onBlur={() => {
        const text = (draft ?? '').trim()
        const current = value == null ? '' : String(value)
        setDraft(null)
        if (draft == null || text === current) return
        if (text === '') {
          if (pinned) onCommit(null)
          return
        }
        const point = Number(text)
        if (!Number.isInteger(point) || point < 1 || point > max) return
        onCommit(point)
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur()
      }}
    />
  )
}

function GuessPanel({
  forks,
  tbaSlots,
  teams,
  guesses,
  onGuess,
  onClear,
  sandbox,
}: {
  forks: WinnerFork[]
  tbaSlots: TbaSlot[]
  teams: string[]
  guesses: BowlGuesses
  onGuess: (key: string, value: string) => void
  onClear: () => void
  sandbox?: boolean
}) {
  const tbaGames = new Map<string, TbaSlot[]>()
  for (const slot of tbaSlots) {
    const rows = tbaGames.get(slot.gameId) ?? []
    rows.push(slot)
    tbaGames.set(slot.gameId, rows)
  }

  return (
    <div className="bowl-guess-panel">
      <div className="bowl-guess-heading">
        <div>
          <span>CFP what-if</span>
          <strong>Guess who gets through</strong>
        </div>
        <button type="button" className="refresh-button in-page" onClick={onClear}>
          Reset guesses
        </button>
      </div>
      <p className="bowl-section-note">
        {sandbox
          ? 'Sandbox pair lines, not last year\'s closing numbers. Pick a first-round winner and Cotton / Orange / Rose / Sugar re-rank against the rest of the card. Fiesta, Peach, and the title stay unpriced until both sides are named and a pair line exists. Regular bowls have no sandbox spread, so they sit at the bottom — we did not backfill 41 closers, opt-outs, or staff moves.'
          : 'Every row still needs a point, including these. A/H on a winner-of or bowl-winner row stays blank until Dave resends that pick. Choosing who you think advances reprices that quarter when DraftKings already has the pair, and the 1–48 column moves with it.'}
      </p>
      {forks.map((fork) => (
        <div className="bowl-guess-row" key={fork.key}>
          <span>Winner of {fork.label}</span>
          <div className="bowl-guess-options">
            {fork.options.map((option) => (
              <button
                key={option}
                type="button"
                className={
                  guesses[fork.key] === option
                    ? 'generate-card-button'
                    : 'generate-card-button secondary'
                }
                onClick={() => onGuess(fork.key, option)}
              >
                {option}
              </button>
            ))}
          </div>
        </div>
      ))}
      {[...tbaGames.entries()].map(([gameId, slots]) => {
        const bowlName = slots[0]?.bowlName ?? 'Bowl game'
        return (
          <div className="bowl-guess-row" key={gameId}>
            <span>{bowlName}</span>
            <div className="bowl-guess-options">
              {slots.map((slot) => (
                <label key={slot.key} className="bowl-sheet-order">
                  {slot.side === 'away' ? 'Away' : 'Home'}
                  <select
                    value={guesses[slot.key] ?? ''}
                    onChange={(event) => onGuess(slot.key, event.target.value)}
                  >
                    <option value="">TBA</option>
                    {teams.map((team) => (
                      <option key={`${slot.key}-${team}`} value={team}>
                        {team}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
          </div>
        )
      })}
    </div>
  )
}

function AdvancePanel({
  questions,
  guesses,
  ranks,
  pointMax,
  overrides,
  pointsMode,
  onPoint,
  onGuess,
  onClear,
  lockedKeys,
}: {
  questions: CfpAdvanceQuestion[]
  guesses: BowlGuesses
  ranks: BowlConfidenceRow[]
  pointMax: number
  overrides: Record<string, number>
  pointsMode: 'generated' | 'entered'
  onPoint: (gameId: string, point: number | null) => void
  onGuess: (key: string, value: string) => void
  onClear: () => void
  lockedKeys?: ReadonlySet<string>
}) {
  const picked = questions.filter((question) => question.ready && guesses[question.key]).length
  const lockedCount = questions.filter((question) => lockedKeys?.has(question.key)).length
  const openReady = questions.filter(
    (question) => question.ready && !lockedKeys?.has(question.key),
  ).length
  const rankById = new Map(ranks.map((row) => [row.game.id, row]))
  return (
    <div className="bowl-guess-panel">
      <div className="bowl-guess-heading">
        <div>
          <span>CFP path</span>
          <strong>
            {lockedCount
              ? `${lockedCount} locked${openReady ? ` · ${openReady} still open` : ''}`
              : `${picked} of ${questions.length} winners picked`}
          </strong>
        </div>
        {openReady || !lockedCount ? (
          <button type="button" className="refresh-button in-page" onClick={onClear}>
            {lockedCount ? 'Reset open rounds' : 'Reset path'}
          </button>
        ) : null}
      </div>
      <p className="bowl-section-note">
        {lockedCount
          ? openReady
            ? 'Rounds already on the frozen card stay put for every browser. Semifinals and the title stay open until those winners are on the card too. The live 1–48 column follows whatever is selected.'
            : 'This path is locked with the frozen card, so every browser uses the same teams. The live 1–48 column and the point gaps below follow these matchups as the lines move.'
          : pointsMode === 'entered'
          ? 'Type a first-round point here if you want to set it yourself. Complete sheet fills the games you leave blank. The number stays on the favorite, and the live spread sits beside the matchup.'
          : 'Set a point on any CFP game and the rest of the card slides around it. The number stays on the favorite, and the live spread sits beside the matchup. Click a team again to take it back out of the later games. A later round stays at the bottom until that path has a DraftKings line, then it takes its place by the size of the line and the other bowls move. A and H name the outright winner. Those A/H cells stay blank until Dave asks.'}
      </p>
      {questions.map((question) => {
        const rank = rankById.get(question.gameId)
        const lineNote =
          question.ready && rank?.priced ? favoriteLineLabel(rank) : null
        return (
        <div className="bowl-guess-row" key={question.key}>
          <span>
            {shortCfpBowl(question.bowlName)}
            {rank ? (
              <small
                className={
                  overrides[question.gameId] != null
                    ? 'bowl-guess-matchup bowl-path-points pinned'
                    : 'bowl-guess-matchup bowl-path-points'
                }
              >
                <PointInput
                  value={
                    pointsMode === 'entered'
                      ? (overrides[question.gameId] ?? null)
                      : rank.confidence
                  }
                  pinned={overrides[question.gameId] != null}
                  max={pointMax}
                  label={`Points for ${question.bowlName}`}
                  onCommit={(point) => onPoint(question.gameId, point)}
                />
                <span>{rank.pickName ? `pts on ${rank.pickName}` : 'pts'}</span>
              </small>
            ) : null}
            {question.ready && question.options ? (
              <small className="bowl-guess-matchup">
                {question.options[0]} vs {question.options[1]}
                {lineNote ? ` · ${lineNote}` : ''}
              </small>
            ) : null}
          </span>
          {question.ready && question.options ? (
            <div className="bowl-guess-options">
              {question.options.map((option, index) => {
                const side = index === 0 ? 'A' : 'H'
                const selected = sameBowlTeam(guesses[question.key] ?? '', option)
                const rowLocked = lockedKeys?.has(question.key) === true
                return (
                <button
                  key={option}
                  type="button"
                  aria-pressed={selected}
                  disabled={rowLocked}
                  className={
                    selected
                      ? 'generate-card-button'
                      : 'generate-card-button secondary'
                  }
                  onClick={() => {
                    if (!rowLocked) onGuess(question.key, option)
                  }}
                >
                  <span className="bowl-side-code">{side}</span>
                  {option}
                </button>
                )
              })}
            </div>
          ) : (
            <span className="bowl-guess-wait">Pick the earlier game first</span>
          )}
        </div>
        )
      })}
    </div>
  )
}

function OptOutRow({ row }: { row: BowlOptOut }) {
  return (
    <div className="history-pick">
      <div className="history-matchup">
        <span>{BOWL_OPT_OUT_LABELS[row.reason]}</span>
        <strong>
          {row.player}
          {row.position ? ` · ${row.position}` : ''}
        </strong>
        <small>{row.team}</small>
      </div>
      <div className="history-selection">
        <span>{formatWhen(row.reportedAt) ?? 'Date TBA'}</span>
        <strong>{row.detail ?? 'Listed sit-out'}</strong>
      </div>
    </div>
  )
}

function StaffRow({ row }: { row: BowlStaffChange }) {
  return (
    <div className="history-pick">
      <div className="history-matchup">
        <span>
          {BOWL_STAFF_ROLE_LABELS[row.role]} · {BOWL_STAFF_CHANGE_LABELS[row.change]}
        </span>
        <strong>{row.person}</strong>
        <small>{row.team}</small>
      </div>
      <div className="history-selection">
        <span>{formatWhen(row.reportedAt) ?? 'Date TBA'}</span>
        <strong>
          {row.change === 'departed' && row.destination
            ? `To ${row.destination}`
            : row.change === 'hired' && row.previousTeam
              ? `From ${row.previousTeam}`
              : row.destination ?? row.previousTeam ?? 'Move recorded'}
        </strong>
      </div>
    </div>
  )
}

function PoolSortHeading({
  column,
  label,
  sort,
  onSort,
}: {
  column: BowlPoolSortColumn
  label: string
  sort: BowlPoolSort
  onSort: (column: BowlPoolSortColumn) => void
}) {
  const active = sort.column === column
  return (
    <th aria-sort={active ? (sort.direction === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button type="button" className="bowl-sheet-sort" onClick={() => onSort(column)}>
        {label}
        {active ? (sort.direction === 'desc' ? ' ↓' : ' ↑') : ''}
      </button>
    </th>
  )
}

function BowlDayOutlookPanel({
  outlook,
  yourPlace,
}: {
  outlook: BowlDayOutlook | null
  yourPlace: { earned: number; rank: number } | null
}) {
  const lines =
    outlook && yourPlace ? bowlDayWriteup(outlook, yourPlace) : []
  return (
    <div className="bowl-day-outlook">
      <h3 className="bowl-live-title">Your Best Possible Outcome Today</h3>
      {!outlook ? (
        <p className="bowl-section-note">Checking today’s results against the pool.</p>
      ) : lines.length === 0 ? (
        <p className="bowl-section-note">No bowl is still open today.</p>
      ) : (
        lines.map((line) => (
          <p key={line} className="bowl-section-note">
            {line}
          </p>
        ))
      )}
    </div>
  )
}

function BowlPoolStandings({
  schedule,
  chances,
  outlook,
}: {
  schedule: NcaafScheduleFile | null
  chances: BowlWinChance[] | null
  outlook: BowlDayOutlook | null
}) {
  const pool = poolData as BowlPoolFile
  const [tab, setTab] = useState<'standings' | 'live' | 'completed'>('standings')
  const [openCompleted, setOpenCompleted] = useState<number | null | undefined>(undefined)
  const [sort, setSort] = useState<BowlPoolSort>(DEFAULT_BOWL_POOL_SORT)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(id)
  }, [])
  const { rows, finals, scored } = useMemo(() => {
    const results = bowlResultsFromSchedule(pool.games, schedule?.games ?? [])
    const nextScored = scoreBowlPool(pool, results)
    const chanceByPlayer = new Map((chances ?? []).map((row) => [row.player, row.percent]))
    const ordered =
      sort.column === 'win'
        ? [...nextScored].sort((left, right) => {
            const leftWin = chanceByPlayer.get(left.player) ?? -1
            const rightWin = chanceByPlayer.get(right.player) ?? -1
            const primary = (leftWin - rightWin) * (sort.direction === 'asc' ? 1 : -1)
            if (primary !== 0) return primary
            return (
              right.earned - left.earned ||
              right.potential - left.potential ||
              pool.players.indexOf(left.player) - pool.players.indexOf(right.player)
            )
          })
        : sortBowlPoolStandings(
            nextScored,
            sort as BowlPoolSort & {
              column: Exclude<BowlPoolSortColumn, 'win'>
            },
            pool.players,
          )
    return {
      rows: rankBowlPoolDisplayOrder(ordered),
      finals: results.size,
      scored: nextScored,
    }
  }, [pool, schedule, sort, chances])
  const todayGames = useMemo(
    () => todayBowlGames(sheet2026.games, pool, now),
    [pool, now],
  )
  const completedGames = useMemo(
    () => completedBowlGames(sheet2026.games, pool, schedule?.games ?? []),
    [pool, schedule],
  )
  const selectedCompleted =
    openCompleted === null
      ? null
      : (completedGames.find((game) => game.sheetRow === openCompleted) ??
        (openCompleted === undefined ? (completedGames[0] ?? null) : null))
  const sortBy = (column: BowlPoolSortColumn) => {
    setSort((current) =>
      current.column === column
        ? { column, direction: current.direction === 'desc' ? 'asc' : 'desc' }
        : { column, direction: 'desc' },
    )
  }
  return (
    <section className="week-card">
      <div className="week-card-heading">
        <div>
          <span>Pool</span>
          <strong>
            {finals} of {pool.games.length} final
          </strong>
        </div>
      </div>
      <div className="bowl-sheet-tabs" role="tablist" aria-label="Pool view">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'standings'}
          className={tab === 'standings' ? 'generate-card-button' : 'generate-card-button secondary'}
          onClick={() => setTab('standings')}
        >
          Standings
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'live'}
          className={tab === 'live' ? 'generate-card-button' : 'generate-card-button secondary'}
          onClick={() => setTab('live')}
        >
          {todayGames.length > 0 ? `On Today · ${todayGames.length}` : 'On Today'}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'completed'}
          className={
            tab === 'completed' ? 'generate-card-button' : 'generate-card-button secondary'
          }
          onClick={() => setTab('completed')}
        >
          {completedGames.length > 0
            ? `Completed · ${completedGames.length}`
            : 'Completed'}
        </button>
      </div>
      {tab === 'standings' ? (
        <>
          <p className="bowl-section-note">
            Danny’s row is the card frozen on this page. A game scores when
            the schedule snapshot has a final for those two teams, and that
            side keeps the points they put on it. A tie scores nobody.
            Winner-of rows stay open until both schools have names.
            Correct, Earned, Left, Best, and Win % sort this table. Rank follows
            that order. Win % is the share of simulated finishes where
            that player is alone in first. Each remaining game uses the
            DraftKings spread. Your blank playoff rows use the teams saved on
            the locked card. Anyone else with points and no side is given the
            favorite.
          </p>
          <div className="bowl-sheet-wrap">
            <table className="bowl-sheet bowl-pool">
              <thead>
                <tr>
                  <th>Rank</th>
                  <th>Player</th>
                  <PoolSortHeading column="correct" label="Correct" sort={sort} onSort={sortBy} />
                  <PoolSortHeading column="earned" label="Earned" sort={sort} onSort={sortBy} />
                  <PoolSortHeading column="remaining" label="Left" sort={sort} onSort={sortBy} />
                  <PoolSortHeading column="potential" label="Best" sort={sort} onSort={sortBy} />
                  <PoolSortHeading column="win" label="Win %" sort={sort} onSort={sortBy} />
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const chance = chances?.find((item) => item.player === row.player)
                  return (
                    <tr key={row.player} className={row.player === 'DANNY' ? 'you' : undefined}>
                      <td>{row.rank}</td>
                      <td>
                        <strong>{row.player}</strong>
                      </td>
                      <td className="points">{row.correct}</td>
                      <td className="points">{row.earned}</td>
                      <td className="points">{row.remaining}</td>
                      <td className="points">{row.potential}</td>
                      <td className="points">
                        {chance ? formatWinPercent(chance.percent) : '…'}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </>
      ) : tab === 'live' ? (
        <>
          <p className="bowl-section-note">
            Every bowl printed for today, in Eastern time. Games stay here
            before kickoff and after a final. Points are highest first.
          </p>
          <BowlDayOutlookPanel
            outlook={outlook}
            yourPlace={scored.find((row) => row.player === 'DANNY') ?? null}
          />
          {todayGames.length === 0 ? (
            <p className="bowl-section-note">No bowl is on today.</p>
          ) : (
            todayGames.map((game) => (
              <div key={game.sheetRow}>
                <h3 className="bowl-live-title">
                  {game.bowlName}
                  <small>
                    {game.away} vs {game.home}
                    {game.dateLabel ? ` · ${game.dateLabel}` : ''}
                    {game.timeLabel ? ` · ${game.timeLabel}` : ''}
                  </small>
                </h3>
                <div className="bowl-sheet-wrap">
                  <table className="bowl-sheet bowl-pool">
                    <thead>
                      <tr>
                        <th>Player</th>
                        <th>Side</th>
                        <th>Pts</th>
                      </tr>
                    </thead>
                    <tbody>
                      {game.picks.map((pick) => (
                        <tr
                          key={pick.player}
                          className={pick.player === 'DANNY' ? 'you' : undefined}
                        >
                          <td>
                            <strong>{pick.player}</strong>
                          </td>
                          <td>{pick.sideName ? `${pick.sideName} (${pick.pick})` : '—'}</td>
                          <td className="points">{pick.points ?? '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))
          )}
        </>
      ) : (
        <>
          <p className="bowl-section-note">
            A game lands here when the results file has a final, the same
            moment the standings score it. Newest kickoff is first. Open a
            game to see every pick, and click it again to close it. Points
            are highest first, and a correct side is marked.
          </p>
          {completedGames.length === 0 ? (
            <p className="bowl-section-note">No bowl has a final yet.</p>
          ) : (
            <div className="bowl-completed-list">
              {completedGames.map((game) => {
                const open = selectedCompleted?.sheetRow === game.sheetRow
                return (
                  <div key={game.sheetRow}>
                    <button
                      type="button"
                      aria-expanded={open}
                      className={open ? 'bowl-completed-game open' : 'bowl-completed-game'}
                      onClick={() =>
                        setOpenCompleted(open ? null : game.sheetRow)
                      }
                    >
                      <strong>{game.bowlName}</strong>
                      <small>
                        {game.away} {game.awayScore}, {game.home} {game.homeScore}
                        {' · '}
                        {game.winnerName ? `${game.winnerName} wins` : 'Tie'}
                        {game.dateLabel ? ` · ${game.dateLabel}` : ''}
                      </small>
                    </button>
                    {open ? (
                      <div className="bowl-sheet-wrap">
                        <table className="bowl-sheet bowl-pool">
                          <thead>
                            <tr>
                              <th>Player</th>
                              <th>Side</th>
                              <th>Pts</th>
                              <th>Result</th>
                            </tr>
                          </thead>
                          <tbody>
                            {game.picks.map((pick) => (
                              <tr
                                key={pick.player}
                                className={pick.player === 'DANNY' ? 'you' : undefined}
                              >
                                <td>
                                  <strong>{pick.player}</strong>
                                </td>
                                <td>
                                  {pick.sideName ? `${pick.sideName} (${pick.pick})` : '—'}
                                </td>
                                <td className="points">{pick.points ?? '—'}</td>
                                <td
                                  className={
                                    pick.pick == null || game.winner == null
                                      ? undefined
                                      : pick.correct
                                        ? 'pick-right'
                                        : 'pick-miss'
                                  }
                                >
                                  {pick.pick == null || game.winner == null
                                    ? '—'
                                    : pick.correct
                                      ? 'Right'
                                      : 'Miss'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : null}
                  </div>
                )
              })}
            </div>
          )}
        </>
      )}
    </section>
  )
}

function BowlMovers({
  lines,
  saved,
}: {
  lines: BowlSheetLine[]
  saved: BowlSubmissionRow[]
}) {
  const { more, fewer } = useMemo(
    () => bowlLineMovers(lines, saved),
    [lines, saved],
  )
  return (
    <section className="week-card">
      <div className="week-card-heading">
        <div>
          <span>Movers</span>
          <strong>Your points versus today’s rank</strong>
        </div>
      </div>
      <p className="bowl-section-note">
        You locked more is where your points sit above today’s spread
        rank. You locked fewer is the other way. Each list is the top
        five. A game with no DraftKings number yet stays off both lists.
        The DraftKings number is your side then and now.
      </p>
      <div className="bowl-movers">
        <MoverList
          title="You locked more"
          rows={more}
          empty="Nothing on your card is above today’s rank."
        />
        <MoverList
          title="You locked fewer"
          rows={fewer}
          empty="Nothing on your card is below today’s rank."
        />
      </div>
    </section>
  )
}

function MoverList({
  title,
  rows,
  empty,
}: {
  title: string
  rows: ReturnType<typeof bowlLineMovers>['more']
  empty: string
}) {
  return (
    <div>
      <h3>{title}</h3>
      {rows.length === 0 ? (
        <p className="bowl-mover-empty">{empty}</p>
      ) : (
        rows.map((row) => (
          <div className="bowl-mover" key={row.key}>
            <strong>{row.bowlName}</strong>
            <span className="shift">{formatPointShift(row.pointShift)}</span>
            <small>
              {row.pick ? `${row.sideName} (${row.pick})` : row.sideName} {row.lockedPoints} →{' '}
              {row.livePoints}
              {' · '}
              DK {row.lockedLabel} → {row.liveLabel}
              {row.sideFlipped ? ` · live side is ${row.livePick}` : ''}
            </small>
          </div>
        ))
      )}
    </div>
  )
}

export default function BowlPickemView({
  file,
  seasonYear,
  teamRoster,
  draftKingsUpdatedAt,
  refreshing,
  onRefresh,
  schedule = null,
}: {
  file: BowlPickemFile
  seasonYear: number
  teamRoster: TeamRosterFile
  draftKingsUpdatedAt: string | null
  refreshing: boolean
  onRefresh: () => void
  schedule?: NcaafScheduleFile | null
}) {
  const [bowlTab, setBowlTab] = useState<BowlTab>('2026')
  const [pageTab, setPageTab] = useState<PageTab>('sheet')
  const [sheetView, setSheetView] = useState<SheetView>('sheet')
  const [sheetMode, setSheetMode] = useState<SheetMode>('whatif')
  const [order, setOrder] = useState<'sheet' | 'confidence'>('sheet')
  const [copied, setCopied] = useState<null | 'sheet' | 'picks'>(null)
  const [sheetSort, setSheetSort] = useState<BowlSheetSort>({
    column: 'date',
    direction: 'early',
  })
  const [liveGuesses, setLiveGuesses] = useState<BowlGuesses>(publishedAdvances)
  const [sandboxGuesses, setSandboxGuesses] = useState<BowlGuesses>(readSandboxAdvances)
  const [resultsRefreshing, setResultsRefreshing] = useState(false)
  const [resultsNote, setResultsNote] = useState<{ text: string; error: boolean } | null>(null)
  const [pointOverrides, setPointOverrides] = useState<Record<string, number>>(() =>
    readStoredPoints(POINT_STORAGE_KEY),
  )
  const [sandboxPoints, setSandboxPoints] = useState<Record<string, number>>(() =>
    readStoredPoints(SANDBOX_POINT_STORAGE_KEY),
  )
  const [localSubmission, setLocalSubmission] = useState<BowlSubmissionFile | null>(
    readStoredSubmission,
  )
  const [publishing, setPublishing] = useState(false)
  const [publishNote, setPublishNote] = useState<string | null>(null)
  const [seenRankMoves, setSeenRankMoves] = useState(readSeenRankMoves)
  const [demoGuesses, setDemoGuesses] = useState<BowlGuesses>({})
  const [poolChances, setPoolChances] = useState<BowlWinChance[] | null>(null)
  const [poolOutlook, setPoolOutlook] = useState<BowlDayOutlook | null>(null)
  const [poolClock, setPoolClock] = useState(() => Date.now())
  useEffect(() => {
    const id = window.setInterval(() => setPoolClock(Date.now()), 60_000)
    return () => window.clearInterval(id)
  }, [])
  const poolTodayKey = easternDateKey(poolClock)
  useEffect(() => {
    let cancelled = false
    const scheduleGames = schedule?.games ?? []
    const advances = publishedSubmission.advances ?? {}
    const pool = poolData as BowlPoolFile
    const handle = window.setTimeout(() => {
      const nextChances = simulateBowlWinChances({
        pool,
        bookGames: file.games,
        schedule: scheduleGames,
        advances,
      })
      const nextOutlook = bowlDayOutlook({
        pool,
        sheet: sheet2026,
        bookGames: file.games,
        schedule: scheduleGames,
        advances,
        nowMs: Date.now(),
      })
      if (!cancelled) {
        setPoolChances(nextChances)
        setPoolOutlook(nextOutlook)
      }
    }, 0)
    return () => {
      cancelled = true
      window.clearTimeout(handle)
    }
  }, [file.games, schedule, poolTodayKey])

  const liveBase = useMemo(
    () =>
      attachRosterToBowlGames(
        bowlGamesFromAdminSheet(sheet2026),
        teamRoster,
      ),
    [teamRoster],
  )
  const bookLines = useMemo(
    () => pairLinesFromGames(attachRosterToBowlGames(file.games, teamRoster)),
    [file.games, teamRoster],
  )
  const demoBase = useMemo(
    () => bowlGamesFromAdminSheet(lastYearSheet),
    [],
  )
  const liveResolved = useMemo(
    () =>
      resolveBowlGames(liveBase, liveGuesses, bookLines),
    [liveBase, liveGuesses, bookLines],
  )
  const demoResolved = useMemo(
    () => resolveBowlGames(demoBase, demoGuesses, sandbox2025Lines),
    [demoBase, demoGuesses],
  )

  const showing2025 = bowlTab === '2025'
  const showingSandbox = !showing2025 && sheetView === 'sandbox'
  const showingSubmitted = showing2025 && sheetMode === 'submitted'
  const activeGames: BowlGame[] = showing2025 ? demoResolved : liveResolved
  const generated = useMemo(
    () =>
      showing2025
        ? rankBowlConfidence(activeGames)
        : rankBowlSheetCard(activeGames),
    [showing2025, activeGames],
  )
  const ranked = useMemo(
    () => (showing2025 ? generated : applyConfidenceOverrides(generated, pointOverrides)),
    [showing2025, generated, pointOverrides],
  )
  const liveLines = useMemo(
    () =>
      showing2025
        ? linesFromRankedGames(activeGames, ranked, order)
        : linesFromOfficialSheet(sheet2026, ranked, order, liveGuesses),
    [showing2025, activeGames, ranked, order, liveGuesses],
  )
  const submittedLines = useMemo(
    () => linesFromAdminSheet(lastYearSheet),
    [],
  )
  const sandboxResolved = useMemo(
    () => resolveBowlGames(liveBase, sandboxGuesses, bookLines),
    [liveBase, sandboxGuesses, bookLines],
  )
  const sandboxGenerated = useMemo(
    () => rankBowlSheetCard(sandboxResolved),
    [sandboxResolved],
  )
  const sandboxQuestions = useMemo(
    () => cfpAdvanceQuestions(liveBase, sandboxResolved),
    [liveBase, sandboxResolved],
  )
  const sandboxLines = useMemo(() => {
    const sheetOrder = linesFromOfficialSheet(
      sheet2026,
      sandboxGenerated,
      'sheet',
      sandboxGuesses,
    )
    const entered = linesWithEnteredPoints(sheetOrder, sandboxPoints)
    return order === 'confidence' ? sortBowlSheetByPoints(entered) : entered
  }, [sandboxGenerated, sandboxGuesses, order, sandboxPoints])
  const lines = showingSubmitted
    ? submittedLines
    : showingSandbox
      ? sandboxLines
      : liveLines
  const previousBook = useMemo(() => gamesBeforeLatestPull(file), [file])
  const rankMoves = useMemo(
    () => bowlRankMoves(sheet2026, file.games, previousBook),
    [file.games, previousBook],
  )
  const rankMoveSignature = file.oddsUpdatedAt
    ? bowlRankMoveSignature(file.oddsUpdatedAt, rankMoves)
    : ''
  const awaiting = !showing2025 && sheet2026.games.length === 0
  const dupCount = lines.filter((line) => line.duplicate).length
  const forks = showing2025
    ? winnerForksFromGames(demoBase)
    : winnerForksFromGames(liveBase)
  const tbaSlots = showing2025
    ? tbaSlotsFromGames(demoBase)
    : tbaSlotsFromGames(liveBase)
  const teams = showing2025 ? cfpTeamNames(demoBase) : cfpTeamNames(liveBase)
  const guesses = showing2025 ? demoGuesses : liveGuesses
  const setGuesses = showing2025 ? setDemoGuesses : setLiveGuesses
  const showGuesses =
    !showingSubmitted && hasBracketQuestions(showing2025 ? demoBase : liveBase)

  useEffect(() => {
    const previous = document.title
    document.title = "Bowl Pick'em · Pick'em Edge"
    return () => {
      document.title = previous
    }
  }, [])

  useEffect(() => {
    try {
      localStorage.setItem(ADVANCE_STORAGE_KEY, JSON.stringify(liveGuesses))
    } catch {
      // The card still works for this visit if storage is blocked.
    }
  }, [liveGuesses])

  useEffect(() => {
    try {
      localStorage.setItem(SANDBOX_ADVANCE_STORAGE_KEY, JSON.stringify(sandboxGuesses))
    } catch {
      // The what-if path still works for this visit if storage is blocked.
    }
  }, [sandboxGuesses])

  useEffect(() => {
    try {
      localStorage.setItem(POINT_STORAGE_KEY, JSON.stringify(pointOverrides))
    } catch {
      // The card still works for this visit if storage is blocked.
    }
  }, [pointOverrides])

  useEffect(() => {
    try {
      localStorage.setItem(SANDBOX_POINT_STORAGE_KEY, JSON.stringify(sandboxPoints))
    } catch {
      // The card still works for this visit if storage is blocked.
    }
  }, [sandboxPoints])

  function writePoint(
    setPoints: (update: (current: Record<string, number>) => Record<string, number>) => void,
    gameId: string,
    point: number | null,
  ) {
    setPoints((current) => {
      const next = { ...current }
      if (point == null) {
        delete next[gameId]
        return next
      }
      for (const [id, value] of Object.entries(next)) {
        if (id !== gameId && value === point) delete next[id]
      }
      next[gameId] = point
      return next
    })
  }

  function setPoint(gameId: string, point: number | null) {
    writePoint(setPointOverrides, gameId, point)
  }

  function setSandboxPoint(gameId: string, point: number | null) {
    writePoint(setSandboxPoints, gameId, point)
  }

  function completeSandbox() {
    setSandboxPoints(completeSandboxPoints(sandboxGenerated, sandboxPoints))
  }

  const picksCopyReady =
    sheetSort?.column === 'date' && sheetSort.direction === 'early'

  async function copyText(kind: 'sheet' | 'picks', text: string) {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(kind)
      window.setTimeout(() => setCopied(null), 2000)
    } catch {
      setCopied(null)
    }
  }

  function copySheet() {
    return copyText('sheet', formatBowlSheetTsv(lines))
  }

  function copyPicks() {
    if (!picksCopyReady) return Promise.resolve()
    return copyText('picks', formatBowlPicksTsv(sortBowlSheetByDate(lines, 'early')))
  }

  const submission = chooseBowlSubmission(publishedSubmission, localSubmission)
  const lockedRows =
    !showing2025 && !showingSandbox && submission?.savedAt
      ? submissionByKey(submission)
      : null

  async function saveSubmission() {
    if (publishing || showing2025 || showingSandbox) return
    const savedAt = new Date().toISOString()
    let next
    try {
      next = parseBowlSubmission(
        submissionFromLines(2026, liveLines, savedAt, liveGuesses),
      )
    } catch (error) {
      setPublishNote(error instanceof Error ? error.message : 'This card cannot be published.')
      return
    }
    const when = formatWhen(savedAt)
    if (
      !window.confirm(
        `Publish this card for everyone${when ? ` at ${when}` : ''}? Saving again replaces it.`,
      )
    ) {
      return
    }
    setPublishing(true)
    setPublishNote(null)
    writeStoredSubmission(next)
    setLocalSubmission(next)
    try {
      await dispatchBowlSubmission(next)
      setPublishNote(
        `Saved ${when ?? 'just now'}. Your buddy will see the Your columns once the site finishes updating.`,
      )
    } catch (error) {
      setPublishNote(error instanceof Error ? error.message : 'Could not publish the card.')
    } finally {
      setPublishing(false)
    }
  }

  const draftKingsUpdated = formatWhen(draftKingsUpdatedAt)
  const resultsUpdated = formatWhen(schedule?.updatedAt)
  async function refreshResults() {
    if (resultsRefreshing) return
    setResultsRefreshing(true)
    setResultsNote(null)
    try {
      await dispatchLastKickoff()
      setResultsNote({
        text: 'Results refresh started. The board updates after the site finishes deploying.',
        error: false,
      })
    } catch (error) {
      setResultsNote({
        text: error instanceof Error ? error.message : 'Could not start the results refresh.',
        error: true,
      })
    } finally {
      setResultsRefreshing(false)
    }
  }

  function dismissRankMoves() {
    rememberSeenRankMoves(rankMoveSignature)
    setSeenRankMoves(rankMoveSignature)
  }

  return (
    <main>
      {!showing2025 &&
      rankMoves.length > 0 &&
      seenRankMoves !== rankMoveSignature ? (
        <BowlRankMovesModal moves={rankMoves} onDismiss={dismissRankMoves} />
      ) : null}
      <section className="hero players-hero bowl-hero">
        <div>
          <p className="eyebrow">Straight-up · A or H · unique 1–N</p>
          <h1>Bowl Pick&apos;em</h1>
          <p className="hero-copy">
            The admin sheet is not ATS. Each row is a bowl in Dave’s
            order: pick A (left) or H (right), then a unique point from
            1 to {sheet2026.pointMax}. This year’s workbook is loaded.
            Semis and the title stay at the bottom, with the championship
            at 1. First-round points sit next to those choices. Once a
            later round has both teams, its DraftKings line shows up.
            A/H on the open CFP rows stays blank until Dave resends them.
          </p>
        </div>
        <div className="hero-aside">
          {showing2025 ? (
            <div className="week-chip">
              <span>2025-26 demo</span>
              <strong>{sheetMode === 'submitted' ? 'As submitted' : 'What-if'}</strong>
              <small>{lastYearSheet.pointMax} games from the workbook</small>
            </div>
          ) : null}
          <div className="week-chip">
            <span>DraftKings</span>
            <strong>{draftKingsUpdated ? 'Live' : '—'}</strong>
            <small>
              {draftKingsUpdated
                ? `Updated ${draftKingsUpdated}`
                : 'Waiting for first odds refresh'}
            </small>
            <button
              className="refresh-button in-page"
              type="button"
              onClick={onRefresh}
              disabled={refreshing}
            >
              <span aria-hidden="true">↻</span>
              {refreshing ? 'Starting…' : 'Refresh lines'}
            </button>
          </div>
          {showing2025 ? null : (
            <div className="week-chip">
              <span>Results</span>
              <strong>{resultsUpdated ? 'Posted' : '—'}</strong>
              <small>
                {resultsUpdated
                  ? `Updated ${resultsUpdated}`
                  : 'Waiting for the first final'}
              </small>
              <button
                className="refresh-button in-page"
                type="button"
                onClick={() => void refreshResults()}
                disabled={resultsRefreshing}
              >
                <span aria-hidden="true">↻</span>
                {resultsRefreshing ? 'Starting…' : 'Refresh results'}
              </button>
            </div>
          )}
        </div>
      </section>
      {resultsNote ? (
        <div className={resultsNote.error ? 'notice error' : 'notice'} role="status">
          {resultsNote.text}
        </div>
      ) : null}

      {showing2025 ? (
        <p className="bowl-history">
          <button
            type="button"
            onClick={() => {
              setBowlTab('2026')
              window.scrollTo(0, 0)
            }}
          >
            Back to {seasonYear}
          </button>
        </p>
      ) : null}

      {showing2025 ? null : (
        <div className="bowl-year-tabs" role="tablist" aria-label="Bowl page">
          {(
            [
              ['sheet', 'Our Sheet'],
              ['standings', 'Standings'],
              ['movement', 'Movement Details'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={pageTab === id}
              className={
                pageTab === id ? 'generate-card-button' : 'generate-card-button secondary'
              }
              onClick={() => setPageTab(id)}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {showing2025 && showGuesses ? (
        <GuessPanel
          forks={forks}
          tbaSlots={tbaSlots}
          teams={teams}
          guesses={guesses}
          sandbox
          onGuess={(key, value) =>
            setGuesses((current) => {
              const next = { ...current }
              if (!value) delete next[key]
              else next[key] = value
              return next
            })
          }
          onClear={() => setGuesses({})}
        />
      ) : null}
      {showing2025 || pageTab === 'sheet' ? (
      <section className="week-card bowl-sheet-card">
        <div className="week-card-heading">
          <div>
            <span>
              {showing2025
                ? sheetMode === 'submitted'
                  ? '2025-26 admin sheet'
                  : '2025 what-if card'
                : awaiting
                  ? 'Waiting on 2026 bowls'
                  : 'Sheet to submit'}
            </span>
            <strong>
              {showingSandbox
                ? `${lines.filter((line) => line.points != null).length} of ${sheet2026.pointMax} points entered`
                : showingSubmitted
                  ? `${lastYearSheet.pointMax} rows · A/H and unique points`
                  : awaiting
                    ? 'History at the bottom opens last year’s CFP forks'
                    : order === 'sheet'
                      ? 'Schedule order, like the workbook'
                      : `${ranked.length} down to 1`}
            </strong>
          </div>
          <div className="bowl-sheet-actions">
            {showing2025 ? (
              <label className="bowl-sheet-order">
                View
                <select
                  value={sheetMode}
                  onChange={(event) =>
                    setSheetMode(event.target.value as SheetMode)
                  }
                >
                  <option value="whatif">What-if rank</option>
                  <option value="submitted">As submitted</option>
                </select>
              </label>
            ) : null}
            {!awaiting && !showingSubmitted ? (
              <label className="bowl-sheet-order">
                Order
                <select
                  value={order}
                  onChange={(event) =>
                    setOrder(event.target.value as 'sheet' | 'confidence')
                  }
                >
                  <option value="sheet">Sheet</option>
                  <option value="confidence">By points</option>
                </select>
              </label>
            ) : null}
            {showingSandbox ? (
              <button
                type="button"
                className="refresh-button in-page"
                onClick={completeSandbox}
                disabled={
                  lines.length > 0 &&
                  lines.every((line) => line.points != null) &&
                  new Set(lines.map((line) => line.points)).size === lines.length
                }
              >
                Complete sheet
              </button>
            ) : null}
            {showingSandbox && Object.keys(sandboxPoints).length > 0 ? (
              <button
                type="button"
                className="refresh-button in-page"
                onClick={() => setSandboxPoints({})}
              >
                Clear points
              </button>
            ) : null}
            {!showing2025 && !showingSandbox && Object.keys(pointOverrides).length > 0 ? (
              <button
                type="button"
                className="refresh-button in-page"
                onClick={() => setPointOverrides({})}
              >
                Restore default points
              </button>
            ) : null}
            <button
              type="button"
              className="refresh-button in-page"
              onClick={() => void copySheet()}
            >
              {copied === 'sheet' ? 'Copied' : 'Copy sheet'}
            </button>
            <button
              type="button"
              className="refresh-button in-page"
              disabled={!picksCopyReady}
              title={
                picksCopyReady
                  ? 'A or H and the point value. Paste into column F of the first game.'
                  : 'Sort Date soonest-first to copy picks into the workbook.'
              }
              onClick={() => void copyPicks()}
            >
              {copied === 'picks' ? 'Copied' : 'Copy picks'}
            </button>
            {showing2025 || showingSandbox ? null : (
              <button
                type="button"
                className="refresh-button in-page"
                disabled={publishing}
                title="Publish this card so other visitors see the frozen A/H, DK, and points"
                onClick={() => void saveSubmission()}
              >
                {publishing
                  ? 'Saving…'
                  : submission?.savedAt
                    ? 'Replace submission'
                    : 'Save submission'}
              </button>
            )}
          </div>
        </div>
        {!showing2025 && !awaiting ? (
          <div className="bowl-sheet-tabs" role="tablist" aria-label="Sheet to submit">
            <button
              type="button"
              role="tab"
              aria-selected={sheetView === 'sheet'}
              className={
                sheetView === 'sheet'
                  ? 'generate-card-button'
                  : 'generate-card-button secondary'
              }
              onClick={() => setSheetView('sheet')}
            >
              Locked
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={sheetView === 'sandbox'}
              className={
                sheetView === 'sandbox'
                  ? 'generate-card-button'
                  : 'generate-card-button secondary'
              }
              onClick={() => setSheetView('sandbox')}
            >
              Sandbox
            </button>
          </div>
        ) : null}
        {awaiting ? (
          <p className="bowl-section-note">
            2026 pairings are not priced yet. History, at the bottom of
            this page, opens last year&apos;s 41-game workbook. Click
            Miami vs Texas AM to watch Cotton&apos;s point value move.
          </p>
        ) : showingSubmitted ? (
          <p className="bowl-section-note">
            Last year&apos;s filled workbook — 41 bowls, A or H, each
            point used once. Fiesta, Peach, and the title game were still
            TBA and took 2, 3, and 1.
          </p>
        ) : showingSandbox ? (
          <p className="bowl-section-note">
            What-if. These path picks and points stay on this browser
            and do not change the locked card or the standings. Same
            games and live spreads, with every point left blank. Type
            the cells you want to set. Complete sheet fills the rest
            from the largest spread down to the smallest. The title,
            semis, and quarters stay in the lowest numbers until that
            path has a DraftKings line or you claim the number.
            {dupCount
              ? ` ${dupCount} row${dupCount === 1 ? '' : 's'} share a point value — the admin sheet flags that in red.`
              : ''}
          </p>
        ) : showing2025 ? (
          <p className="bowl-section-note">
            Suggested A/H is the favorite on the resolved matchup. Point
            values are unique. Switch a first-round winner and the 1…N
            column updates immediately.
            {dupCount
              ? ` ${dupCount} row${dupCount === 1 ? '' : 's'} share a point value.`
              : ''}
          </p>
        ) : (
          <p className="bowl-section-note">
            Dave’s {sheet2026.pointMax}-row workbook, due Friday, Dec 11
            at noon. A is the left team on his sheet and H is the right
            team. Suggested A/H is the DraftKings favorite where both
            teams are already named, and the DK column is the size of
            that line. Type a point to lock that row; the other rows
            slide into the remaining numbers. The title, semis, and
            quarters stay in the lowest numbers until that path has a
            DraftKings line, then the game takes its place by the size
            of the line and the other bowls move. “Later” means leave
            that A/H blank.
            {file.oddsUpdatedAt
              ? ` Last DK pull ${formatWhen(file.oddsUpdatedAt)}.`
              : ''}
            {dupCount
              ? ` ${dupCount} row${dupCount === 1 ? '' : 's'} share a point value — the admin sheet flags that in red.`
              : ''}
            {submission?.savedAt && !showingSandbox
              ? ` Your card was saved ${formatWhen(submission.savedAt)}. The Your columns stay put while the live DK and points keep moving. DK is green when your locked number is better for your side than this live line, and red when it is worse. A or H turns red when the live favorite is the other side from the one you locked.`
              : ''}
            {publishNote ? ` ${publishNote}` : ''}
          </p>
        )}
        {awaiting ? null : (
          <SheetTable
            lines={lines}
            editable={!showing2025}
            pointMax={sheet2026.pointMax}
            overrides={
              showingSandbox ? sandboxPoints : showing2025 ? {} : pointOverrides
            }
            onPoint={showingSandbox ? setSandboxPoint : setPoint}
            sort={sheetSort}
            onSort={setSheetSort}
            locked={lockedRows}
            schedule={schedule?.games ?? []}
          />
        )}
      </section>
      ) : null}

      {showing2025 || pageTab !== 'sheet' || !showingSandbox ? null : (
        <AdvancePanel
          questions={sandboxQuestions}
          guesses={sandboxGuesses}
          ranks={sandboxGenerated}
          pointMax={sheet2026.pointMax}
          overrides={sandboxPoints}
          pointsMode="entered"
          onPoint={setSandboxPoint}
          onGuess={(key, value) =>
            setSandboxGuesses((current) => toggleAdvanceGuess(liveBase, current, key, value))
          }
          onClear={() => setSandboxGuesses({})}
        />
      )}

      {showing2025 || pageTab !== 'standings' ? null : (
        <BowlPoolStandings
          schedule={schedule}
          chances={poolChances}
          outlook={poolOutlook}
        />
      )}

      {showing2025 || pageTab !== 'movement' ? null : submission ? (
        <BowlMovers lines={liveLines} saved={submission.rows} />
      ) : (
        <section className="week-card">
          <div className="week-card-heading">
            <div>
              <span>Movers</span>
              <strong>Your points versus today’s rank</strong>
            </div>
          </div>
          <p className="bowl-section-note">
            Save the card to compare the locked points with today’s rank.
          </p>
        </section>
      )}

      {showing2025 || pageTab !== 'movement' ? null : (
        <>
          <section className="week-card">
            <div className="week-card-heading">
              <div>
                <span>Player opt-outs</span>
                <strong>
                  {file.optOuts.length === 0
                    ? 'None recorded'
                    : `${file.optOuts.length} listed`}
                </strong>
              </div>
            </div>
            {file.optOuts.length === 0 ? (
              <p className="team-empty">
                No sit-outs yet. Spreads will move when stars declare for
                the draft or enter the portal; this list is the roster of
                names, not a second model.
              </p>
            ) : (
              <div className="pick-history-list">
                {file.optOuts.map((row) => (
                  <OptOutRow key={row.id} row={row} />
                ))}
              </div>
            )}
          </section>

          <section className="week-card">
            <div className="week-card-heading">
              <div>
                <span>Staff turnover</span>
                <strong>
                  {file.staffChanges.length === 0
                    ? 'Baseline pending'
                    : `${file.staffChanges.length} moves`}
                </strong>
              </div>
            </div>
            {file.staffChanges.length === 0 ? (
              <p className="team-empty">
                No head-coach changes recorded against the
                CollegeFootballData snapshot yet. Taking that snapshot now
                — before the carousel — is what makes a December hire show
                up as a real diff instead of the new normal.
              </p>
            ) : (
              <div className="pick-history-list">
                {file.staffChanges.map((row) => (
                  <StaffRow key={row.id} row={row} />
                ))}
              </div>
            )}
          </section>
        </>
      )}

      {showing2025 ? null : (
        <p className="bowl-history">
          History
          <button
            type="button"
            onClick={() => {
              setBowlTab('2025')
              window.scrollTo(0, 0)
            }}
          >
            2025 demo
          </button>
        </p>
      )}
    </main>
  )
}
