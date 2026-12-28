import {
  advanceKey,
  bowlWinnerToken,
  isConcreteSide,
  lookupPairLine,
  pairLinesFromGames,
  parseBowlSide,
  sameBowlTeam,
  type BowlPairLine,
} from './bowlBracket.ts'
import { sheetGameId, type BowlSheetFile, type BowlSheetPick } from './bowlSheet.ts'
import {
  bowlResultsFromSchedule,
  easternDateKey,
  scoreBowlPool,
  type BowlPoolFile,
  type BowlPoolFinal,
  type BowlPoolGame,
} from './bowlPool.ts'
import type { BowlGame } from './bowlPickem.ts'
import type { NcaafScheduleGame } from './ncaafSchedule.ts'

const SIGMA = 15
const YOU = 'DANNY'

export type BowlWinChance = {
  player: string
  sole: number
  trials: number
  percent: number
}

export type BowlDayGame = {
  sheetRow: number
  bowlName: string
  away: string
  home: string
  yourSide: string | null
  yourPoints: number | null
}

export type BowlDayOutcome = {
  winners: Array<{ sheetRow: number; winner: BowlSheetPick; winnerName: string }>
  label: string
  yourScore: number
  yourRank: number
  winPercent: number
  jumpedBy: string[]
}

export type BowlDayOutlook = {
  date: string
  games: BowlDayGame[]
  outcomes: BowlDayOutcome[]
  best: BowlDayOutcome | null
  yourPicksWin: BowlDayOutcome | null
  searchedAll: boolean
  todayFinal: boolean
}

type ScheduleRow = Pick<
  NcaafScheduleGame,
  'kickoff' | 'away' | 'home' | 'awayScore' | 'homeScore'
>

type SideRef =
  | { kind: 'name'; name: string }
  | { kind: 'feeder'; row: number }

type ScoreRule = {
  points: number
  side: BowlSheetPick | null
  team: string | null
}

type SimGame = {
  sheetRow: number
  away: SideRef
  home: SideRef
  /** Set when both sides are already known. Dynamic playoff games look the line up. */
  homeSpread: number | null
  rules: ScoreRule[][]
}

type SimModel = {
  players: string[]
  earned: number[]
  games: SimGame[]
  lines: BowlPairLine[]
  knownWinners: string[]
}

function erf(x: number) {
  const sign = x < 0 ? -1 : 1
  const a1 = 0.254829592
  const a2 = -0.284496736
  const a3 = 1.421413741
  const a4 = -1.453152027
  const a5 = 1.061405429
  const p = 0.3275911
  const t = 1 / (1 + p * Math.abs(x))
  const y =
    1 - ((((a5 * t + a4) * t + a3) * t + a2) * t + a1) * t * Math.exp(-x * x)
  return sign * y
}

function pHomeWin(homeSpread: number | null) {
  if (typeof homeSpread !== 'number') return 0.5
  return 0.5 * (1 + erf(-homeSpread / SIGMA / Math.SQRT2))
}

function mulberry32(seed: number) {
  let state = seed >>> 0
  return () => {
    state += 0x6d2b79f5
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function resolveSide(
  raw: string,
  winners: ReadonlyMap<number, string>,
  games: readonly Pick<BowlPoolGame, 'sheetRow' | 'bowlName' | 'away' | 'home'>[],
) {
  const spec = parseBowlSide(raw)
  if (spec.kind === 'team') return spec.name
  if (spec.kind === 'winner-of') {
    const feeder = games.find((game) => {
      const away = parseBowlSide(game.away)
      const home = parseBowlSide(game.home)
      if (away.kind !== 'team' || home.kind !== 'team') return false
      return (
        (sameBowlTeam(away.name, spec.options[0]) &&
          sameBowlTeam(home.name, spec.options[1])) ||
        (sameBowlTeam(away.name, spec.options[1]) &&
          sameBowlTeam(home.name, spec.options[0]))
      )
    })
    return (feeder && winners.get(feeder.sheetRow)) || raw
  }
  if (spec.kind === 'bowl-winner') {
    const feeder = games.find((game) => bowlWinnerToken(game.bowlName) === spec.token)
    return (feeder && winners.get(feeder.sheetRow)) || raw
  }
  return raw
}

function recordedWinners(
  games: readonly BowlPoolGame[],
  results: ReadonlyMap<number, BowlPoolFinal>,
) {
  const winners = new Map<number, string>()
  const ordered = [...games].sort((left, right) => left.sheetRow - right.sheetRow)
  for (const game of ordered) {
    const final = results.get(game.sheetRow)
    if (!final?.winner) continue
    const away = resolveSide(game.away, winners, games)
    const home = resolveSide(game.home, winners, games)
    const name = final.winner === 'A' ? away : home
    if (isConcreteSide(name)) winners.set(game.sheetRow, name)
  }
  return winners
}

function withFixedResults(
  results: Map<number, BowlPoolFinal>,
  fixed: ReadonlyMap<number, BowlSheetPick>,
) {
  const next = new Map(results)
  for (const [row, winner] of fixed) {
    next.set(row, {
      winner,
      awayScore: winner === 'A' ? 20 : 10,
      homeScore: winner === 'H' ? 20 : 10,
    })
  }
  return next
}

function sideRef(
  raw: string,
  games: readonly Pick<BowlPoolGame, 'sheetRow' | 'bowlName' | 'away' | 'home'>[],
): SideRef {
  const spec = parseBowlSide(raw)
  if (spec.kind === 'team') return { kind: 'name', name: spec.name }
  if (spec.kind === 'winner-of') {
    const feeder = games.find((game) => {
      const away = parseBowlSide(game.away)
      const home = parseBowlSide(game.home)
      if (away.kind !== 'team' || home.kind !== 'team') return false
      return (
        (sameBowlTeam(away.name, spec.options[0]) &&
          sameBowlTeam(home.name, spec.options[1])) ||
        (sameBowlTeam(away.name, spec.options[1]) &&
          sameBowlTeam(home.name, spec.options[0]))
      )
    })
    if (feeder) return { kind: 'feeder', row: feeder.sheetRow }
  }
  if (spec.kind === 'bowl-winner') {
    const feeder = games.find((game) => bowlWinnerToken(game.bowlName) === spec.token)
    if (feeder) return { kind: 'feeder', row: feeder.sheetRow }
  }
  return { kind: 'name', name: raw }
}

function sideName(side: SideRef, winners: readonly string[]) {
  if (side.kind === 'name') return side.name
  return winners[side.row] || ''
}

function buildModel(
  pool: BowlPoolFile,
  bookGames: BowlGame[],
  schedule: ScheduleRow[],
  advances: Record<string, string>,
  fixed: ReadonlyMap<number, BowlSheetPick>,
): SimModel {
  const results = withFixedResults(bowlResultsFromSchedule(pool.games, schedule), fixed)
  const known = recordedWinners(pool.games, results)
  const knownWinners = Array.from({ length: 49 }, (_, row) => known.get(row) ?? '')
  const scored = scoreBowlPool(pool, results)
  const earned = pool.players.map(
    (player) => scored.find((row) => row.player === player)?.earned ?? 0,
  )
  const lines = pairLinesFromGames(bookGames)
  const games: SimGame[] = []
  for (const game of pool.games) {
    if (results.has(game.sheetRow)) continue
    const away = sideRef(game.away, pool.games)
    const home = sideRef(game.home, pool.games)
    const awayName = sideName(away, knownWinners)
    const homeName = sideName(home, knownWinners)
    const concrete = isConcreteSide(awayName) && isConcreteSide(homeName)
    games.push({
      sheetRow: game.sheetRow,
      away,
      home,
      homeSpread: concrete ? (lookupPairLine(awayName, homeName, lines)?.homeSpread ?? null) : null,
      rules: pool.players.map((player) => {
        const entry = game.picks[player]
        if (!entry || entry.points == null) return []
        const saved =
          player === YOU && !entry.pick
            ? (advances[advanceKey(sheetGameId(pool.seasonYear, game.sheetRow))] ?? null)
            : null
        return [{ points: entry.points, side: entry.pick, team: saved }]
      }),
    })
  }
  games.sort((left, right) => left.sheetRow - right.sheetRow)
  return {
    players: pool.players,
    earned,
    games,
    lines,
    knownWinners,
  }
}

function runTrials(model: SimModel, trials: number, seed: number) {
  const random = mulberry32(seed)
  const wins = new Array(model.players.length).fill(0)
  const score = new Float64Array(model.players.length)
  const winners = model.knownWinners.slice()
  const spreadCache = new Map<string, number | null>()

  for (let trial = 0; trial < trials; trial += 1) {
    for (let i = 0; i < model.earned.length; i += 1) score[i] = model.earned[i] ?? 0
    for (let row = 0; row < model.knownWinners.length; row += 1) {
      winners[row] = model.knownWinners[row] ?? ''
    }

    for (const game of model.games) {
      const away = sideName(game.away, winners)
      const home = sideName(game.home, winners)
      let spread = game.homeSpread
      if (spread == null && isConcreteSide(away) && isConcreteSide(home)) {
        const key = `${away}\n${home}`
        if (!spreadCache.has(key)) {
          spreadCache.set(key, lookupPairLine(away, home, model.lines)?.homeSpread ?? null)
        }
        spread = spreadCache.get(key) ?? null
      }
      const homeWins = random() < pHomeWin(spread)
      const winnerName = homeWins ? home : away
      const winnerSide: BowlSheetPick = homeWins ? 'H' : 'A'
      if (winnerName) winners[game.sheetRow] = winnerName
      const favorite: BowlSheetPick = pHomeWin(spread) >= 0.5 ? 'H' : 'A'
      for (let i = 0; i < game.rules.length; i += 1) {
        const rule = game.rules[i]?.[0]
        if (!rule) continue
        if (rule.team) {
          if (sameBowlTeam(winnerName, rule.team)) score[i] += rule.points
          continue
        }
        const side = rule.side ?? favorite
        if (side === winnerSide) score[i] += rule.points
      }
    }

    let best = -1
    let leaders = 0
    for (let i = 0; i < score.length; i += 1) {
      const value = score[i] ?? 0
      if (value > best) {
        best = value
        leaders = 1
      } else if (value === best) leaders += 1
    }
    if (leaders !== 1) continue
    for (let i = 0; i < score.length; i += 1) {
      if (score[i] === best) wins[i] += 1
    }
  }

  return model.players.map((player, index) => ({
    player,
    sole: wins[index] ?? 0,
    trials,
    percent: (100 * (wins[index] ?? 0)) / trials,
  }))
}

export function simulateBowlWinChances(input: {
  pool: BowlPoolFile
  bookGames: BowlGame[]
  schedule: ScheduleRow[]
  advances: Record<string, string>
  fixed?: ReadonlyMap<number, BowlSheetPick>
  trials?: number
  seed?: number
}): BowlWinChance[] {
  const model = buildModel(
    input.pool,
    input.bookGames,
    input.schedule,
    input.advances,
    input.fixed ?? new Map(),
  )
  return runTrials(model, input.trials ?? 40_000, input.seed ?? 20261228)
}

function outcomeLabel(winners: BowlDayOutcome['winners']) {
  return winners.map((winner) => winner.winnerName).join(' and ')
}

function masksForDay(count: number) {
  if (count <= 4) {
    return {
      searchedAll: true,
      masks: Array.from({ length: 1 << count }, (_, mask) => mask),
    }
  }
  const masks = new Set<number>([0, (1 << count) - 1])
  for (let index = 0; index < count; index += 1) {
    masks.add(1 << index)
    masks.add(((1 << count) - 1) ^ (1 << index))
  }
  return { searchedAll: false, masks: [...masks] }
}

export function bowlDayOutlook(input: {
  pool: BowlPoolFile
  sheet: BowlSheetFile
  bookGames: BowlGame[]
  schedule: ScheduleRow[]
  advances: Record<string, string>
  nowMs: number
  trials?: number
}): BowlDayOutlook {
  const today = easternDateKey(input.nowMs)
  const results = bowlResultsFromSchedule(input.pool.games, input.schedule)
  const known = recordedWinners(input.pool.games, results)
  const printedToday = input.sheet.games.filter((game) => game.date === today)
  const games = printedToday
    .filter((game) => !results.has(game.sheetRow))
    .map((game) => {
      const poolGame = input.pool.games.find((row) => row.sheetRow === game.sheetRow)
      const pick = poolGame?.picks[YOU]
      const saved =
        input.advances[advanceKey(sheetGameId(input.sheet.seasonYear, game.sheetRow))]
      const away = poolGame
        ? resolveSide(poolGame.away, known, input.pool.games)
        : game.away
      const home = poolGame
        ? resolveSide(poolGame.home, known, input.pool.games)
        : game.home
      const yourSide =
        pick?.pick === 'A'
          ? away
          : pick?.pick === 'H'
            ? home
            : (saved ?? null)
      return {
        sheetRow: game.sheetRow,
        bowlName: game.bowlName,
        away,
        home,
        yourSide,
        yourPoints: pick?.points ?? null,
      }
    })

  if (games.length === 0) {
    return {
      date: today,
      games,
      outcomes: [],
      best: null,
      yourPicksWin: null,
      searchedAll: true,
      todayFinal: printedToday.length > 0,
    }
  }

  const { searchedAll, masks } = masksForDay(games.length)
  const trials = input.trials ?? (games.length > 3 ? 8_000 : 16_000)
  const before = scoreBowlPool(input.pool, results)
  const yourBefore = before.find((row) => row.player === YOU)
  const outcomes: BowlDayOutcome[] = []

  for (const mask of masks) {
    const fixed = new Map<number, BowlSheetPick>()
    const winners: BowlDayOutcome['winners'] = []
    games.forEach((game, index) => {
      const winner: BowlSheetPick = mask & (1 << index) ? 'H' : 'A'
      fixed.set(game.sheetRow, winner)
      winners.push({
        sheetRow: game.sheetRow,
        winner,
        winnerName: winner === 'A' ? game.away : game.home,
      })
    })
    const after = scoreBowlPool(input.pool, withFixedResults(results, fixed))
    const you = after.find((row) => row.player === YOU)
    const chances = simulateBowlWinChances({
      ...input,
      fixed,
      trials,
      seed: 20261228 + mask,
    })
    const jumpedBy = after
      .filter((row) => {
        const prior = before.find((item) => item.player === row.player)
        return (
          row.player !== YOU &&
          (prior?.earned ?? 0) < (yourBefore?.earned ?? 0) &&
          row.earned > (you?.earned ?? 0)
        )
      })
      .map((row) => row.player)
    outcomes.push({
      winners,
      label: outcomeLabel(winners),
      yourScore: you?.earned ?? 0,
      yourRank: you?.rank ?? 0,
      winPercent: chances.find((row) => row.player === YOU)?.percent ?? 0,
      jumpedBy,
    })
  }

  outcomes.sort(
    (left, right) =>
      right.winPercent - left.winPercent || right.yourScore - left.yourScore,
  )
  const yourPicksWin =
    outcomes.find((outcome) =>
      outcome.winners.every((winner) => {
        const game = games.find((item) => item.sheetRow === winner.sheetRow)
        return game?.yourSide != null && sameBowlTeam(winner.winnerName, game.yourSide)
      }),
    ) ?? null

  return {
    date: today,
    games,
    outcomes,
    best: outcomes[0] ?? null,
    yourPicksWin,
    searchedAll,
    todayFinal: false,
  }
}

export function formatWinPercent(percent: number) {
  if (percent > 0 && percent < 0.1) return '<0.1%'
  return `${percent.toFixed(1)}%`
}

function ordinal(rank: number) {
  const mod = rank % 100
  if (mod >= 11 && mod <= 13) return `${rank}th`
  if (rank % 10 === 1) return `${rank}st`
  if (rank % 10 === 2) return `${rank}nd`
  if (rank % 10 === 3) return `${rank}rd`
  return `${rank}th`
}

export function bowlDayWriteup(
  outlook: BowlDayOutlook,
  yourPlace: { earned: number; rank: number },
) {
  if (outlook.todayFinal) {
    return ['Today’s bowls are final, so there is no remaining result to choose.']
  }
  if (!outlook.best || outlook.games.length === 0) return []
  const best = outlook.best
  const picks = outlook.games
    .map((game) =>
      game.yourSide
        ? `${game.yourSide} for ${game.yourPoints ?? '—'}`
        : `${game.bowlName}, with no side saved`,
    )
    .join(', and ')
  const lines = [
    `The best result today for your chance to win the pool is ${best.label}. That leaves you at ${best.yourScore}, ${ordinal(best.yourRank)}, with a ${formatWinPercent(best.winPercent)} chance to finish alone in first.`,
    `Your picks today are ${picks}.`,
  ]
  if (outlook.yourPicksWin && outlook.yourPicksWin.label !== best.label) {
    lines.push(
      `If every one of those picks wins, the result is ${outlook.yourPicksWin.label}. You would be at ${outlook.yourPicksWin.yourScore}, ${ordinal(outlook.yourPicksWin.yourRank)}, and the win chance would be ${formatWinPercent(outlook.yourPicksWin.winPercent)}.`,
    )
  } else if (outlook.yourPicksWin) {
    lines.push('That best result is the same as every one of your picks winning.')
  }
  const others = outlook.outcomes.filter((outcome) => outcome.label !== best.label)
  if (others.length > 0) {
    lines.push(
      `${outlook.searchedAll ? 'The other results today' : 'The other results checked today'}: ${others
        .map(
          (outcome) =>
            `${outcome.label} leaves you at ${outcome.yourScore} with ${formatWinPercent(outcome.winPercent)}`,
        )
        .join('; ')}.`,
    )
  }
  if (!outlook.searchedAll) {
    lines.push(
      'More than four bowls are still open today, so this compares your picks, the favorites, and each one-game change from those two cards.',
    )
  }
  if (best.jumpedBy.length === 0) {
    lines.push(`Nobody behind you at ${yourPlace.earned} passes you in that best result.`)
  } else {
    lines.push(`${best.jumpedBy.join(', ')} would pass you if ${best.label} happens.`)
  }
  const jumpedElsewhere = outlook.outcomes.filter(
    (outcome) => outcome.label !== best.label && outcome.jumpedBy.length > 0,
  )
  if (jumpedElsewhere.length === 0 && outlook.outcomes.length > 1) {
    lines.push('None of the other results checked today let a player behind you pass you.')
  } else if (jumpedElsewhere.length > 0) {
    lines.push(
      `A player behind you can pass you in ${jumpedElsewhere
        .map((outcome) => `${outcome.label} (${outcome.jumpedBy.join(', ')})`)
        .join('; ')}.`,
    )
  }
  lines.push(
    'Each remaining game uses the current DraftKings spread. A blank playoff row on your card uses the team saved with the locked picks. Anyone else with points and no side is given the favorite. A tie for first does not count as a win.',
  )
  return lines
}
