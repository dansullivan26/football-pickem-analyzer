import { normalizeScheduleName } from './lastKickoff.ts'
import { emptyBowlSide, type BowlGame } from './bowlPickem.ts'

export type BowlSideSpec =
  | { kind: 'team'; name: string }
  | { kind: 'winner-of'; options: [string, string] }
  | { kind: 'bowl-winner'; token: string }
  | { kind: 'tba' }

export type BowlPairLine = {
  away: string
  home: string
  homeSpread: number
  /** American odds of the side laying the points. */
  favoriteOdds?: number | null
}

export type BowlGuesses = Record<string, string>

export type WinnerFork = {
  key: string
  options: [string, string]
  label: string
}

export type TbaSlot = {
  gameId: string
  bowlName: string
  side: 'away' | 'home'
  key: string
}

export type CfpAdvanceQuestion = {
  key: string
  gameId: string
  bowlName: string
  ready: boolean
  options: [string, string] | null
}

/** Sheet abbreviations that do not normalize to the first-round school name. */
const TEAM_ALIASES: Record<string, string> = {
  jmu: 'james madison',
  ou: 'oklahoma',
  // CollegeFootballData shortens Appalachian State on completed games.
  'app state': 'appalachian state',
  'texas a m': 'texas am',
  'texas a and m': 'texas am',
  'ohio state': 'ohio st',
  'ole miss': 'ole miss',
  'miami fl': 'miami',
  'miami florida': 'miami',
  'miami ohio': 'miami oh',
  // DraftKings drops the A&M. "&" collapses to "aandm" in the name key.
  'prairie view': 'prairie view aandm',
}

function teamKey(name: string) {
  const normalized = normalizeScheduleName(name)
  return TEAM_ALIASES[normalized] ?? normalized
}

export function sameBowlTeam(left: string, right: string) {
  const a = teamKey(left)
  const b = teamKey(right)
  return Boolean(a) && a === b
}

const BOWL_TOKEN = /\b(fiesta|cotton|rose|peach|orange|sugar)\b/i

export function bowlWinnerToken(name: string | null | undefined) {
  return (name ?? '').match(BOWL_TOKEN)?.[1]?.toLowerCase() ?? null
}

export function advanceKey(gameId: string) {
  return `advance:${gameId}`
}

export function isConcreteSide(name: string | null | undefined) {
  const spec = parseBowlSide(name)
  if (spec.kind !== 'team') return false
  return !/winner$/i.test(spec.name)
}

export function concreteBowlGames(games: BowlGame[]) {
  return games.filter(
    (game) => isConcreteSide(game.away.name) && isConcreteSide(game.home.name),
  )
}

export function parseBowlSide(raw: string | null | undefined): BowlSideSpec {
  const name = (raw ?? '').replace(/\s+/g, ' ').trim()
  if (!name || /^tba$/i.test(name)) return { kind: 'tba' }
  const winner = name.match(/^winner of (.+?)\s*\/\s*(.+)$/i)
  if (winner?.[1] && winner[2]) {
    return { kind: 'winner-of', options: [winner[1].trim(), winner[2].trim()] }
  }
  const bowlWinner = name.match(/^(.+ bowl) winner$/i)
  const token = bowlWinner ? bowlWinnerToken(bowlWinner[1]) : null
  if (token) return { kind: 'bowl-winner', token }
  return { kind: 'team', name }
}

export function winnerForkKey(options: [string, string]) {
  return [...options.map(teamKey)].sort().join('|')
}

export function tbaSlotKey(gameId: string, side: 'away' | 'home') {
  return `tba:${gameId}:${side}`
}

export function lookupPairLine(
  away: string,
  home: string,
  lines: BowlPairLine[],
) {
  for (const line of lines) {
    const favoriteOdds =
      typeof line.favoriteOdds === 'number' ? line.favoriteOdds : null
    if (sameBowlTeam(away, line.away) && sameBowlTeam(home, line.home)) {
      return { homeSpread: line.homeSpread, favoriteOdds }
    }
    if (sameBowlTeam(away, line.home) && sameBowlTeam(home, line.away)) {
      return { homeSpread: -line.homeSpread, favoriteOdds }
    }
  }
  return null
}

export function lookupHomeSpread(
  away: string,
  home: string,
  lines: BowlPairLine[],
) {
  return lookupPairLine(away, home, lines)?.homeSpread ?? null
}

export function pairLinesFromGames(games: BowlGame[]): BowlPairLine[] {
  const lines: BowlPairLine[] = []
  for (const game of games) {
    if (typeof game.homeSpread !== 'number') continue
    const away = parseBowlSide(game.away.name)
    const home = parseBowlSide(game.home.name)
    if (away.kind !== 'team' || home.kind !== 'team') continue
    lines.push({
      away: away.name,
      home: home.name,
      homeSpread: game.homeSpread,
      favoriteOdds: typeof game.favoriteOdds === 'number' ? game.favoriteOdds : null,
    })
  }
  return lines
}

export function winnerForksFromGames(games: BowlGame[]): WinnerFork[] {
  const forks = new Map<string, WinnerFork>()
  for (const game of games) {
    for (const spec of [parseBowlSide(game.away.name), parseBowlSide(game.home.name)]) {
      if (spec.kind !== 'winner-of') continue
      const key = winnerForkKey(spec.options)
      if (!forks.has(key)) {
        forks.set(key, {
          key,
          options: spec.options,
          label: `${spec.options[0]} / ${spec.options[1]}`,
        })
      }
    }
  }
  return [...forks.values()]
}

export function tbaSlotsFromGames(games: BowlGame[]): TbaSlot[] {
  const slots: TbaSlot[] = []
  for (const game of games) {
    if (parseBowlSide(game.away.name).kind === 'tba') {
      slots.push({
        gameId: game.id,
        bowlName: game.bowlName ?? 'Bowl game',
        side: 'away',
        key: tbaSlotKey(game.id, 'away'),
      })
    }
    if (parseBowlSide(game.home.name).kind === 'tba') {
      slots.push({
        gameId: game.id,
        bowlName: game.bowlName ?? 'Bowl game',
        side: 'home',
        key: tbaSlotKey(game.id, 'home'),
      })
    }
  }
  return slots
}

export function cfpTeamNames(games: BowlGame[]) {
  const names = new Map<string, string>()
  function add(name: string) {
    const key = teamKey(name)
    if (!key || names.has(key)) return
    names.set(key, name)
  }
  for (const game of games) {
    if (!isCfpBowlName(game.bowlName)) continue
    for (const spec of [parseBowlSide(game.away.name), parseBowlSide(game.home.name)]) {
      if (spec.kind === 'team') add(spec.name)
      if (spec.kind === 'winner-of') {
        add(spec.options[0])
        add(spec.options[1])
      }
    }
  }
  return [...names.values()].sort((left, right) => left.localeCompare(right))
}

export function isCfpBowlName(name: string | null | undefined) {
  return /cfp|playoff|cotton|orange|rose|sugar|fiesta|peach|national championship/i.test(
    name ?? '',
  )
}

function namedSide(picked: string | undefined, options: string[]) {
  if (!picked) return null
  return options.find((option) => sameBowlTeam(option, picked)) ?? null
}

function resolvedSideName(
  raw: string,
  side: 'away' | 'home',
  game: BowlGame,
  games: BowlGame[],
  names: Array<{ away: string; home: string }>,
  guesses: BowlGuesses,
) {
  const spec = parseBowlSide(raw)
  if (spec.kind === 'team') return spec.name
  if (spec.kind === 'tba') return guesses[tbaSlotKey(game.id, side)] || raw
  if (spec.kind === 'winner-of') {
    const fromFork = namedSide(guesses[winnerForkKey(spec.options)], spec.options)
    if (fromFork) return fromFork
    const feeder = games.find((candidate) => {
      const away = parseBowlSide(candidate.away.name)
      const home = parseBowlSide(candidate.home.name)
      if (away.kind !== 'team' || home.kind !== 'team') return false
      return (
        (sameBowlTeam(away.name, spec.options[0]) &&
          sameBowlTeam(home.name, spec.options[1])) ||
        (sameBowlTeam(away.name, spec.options[1]) &&
          sameBowlTeam(home.name, spec.options[0]))
      )
    })
    if (!feeder) return raw
    return (
      namedSide(guesses[advanceKey(feeder.id)], [
        feeder.away.name,
        feeder.home.name,
      ]) ?? raw
    )
  }
  const feederIndex = games.findIndex(
    (candidate) => bowlWinnerToken(candidate.bowlName) === spec.token,
  )
  const feeder = feederIndex >= 0 ? games[feederIndex] : undefined
  const feederNames = feederIndex >= 0 ? names[feederIndex] : undefined
  if (
    !feeder ||
    !feederNames ||
    !isConcreteSide(feederNames.away) ||
    !isConcreteSide(feederNames.home)
  ) {
    return raw
  }
  return (
    namedSide(guesses[advanceKey(feeder.id)], [feederNames.away, feederNames.home]) ??
    raw
  )
}

export function resolveBowlGames(
  games: BowlGame[],
  guesses: BowlGuesses,
  lines: BowlPairLine[],
): BowlGame[] {
  let names = games.map((game) => ({
    away: game.away.name,
    home: game.home.name,
  }))
  for (let pass = 0; pass < 4; pass += 1) {
    const previous = names
    names = games.map((game, index) => ({
      away: resolvedSideName(
        games[index]?.away.name ?? previous[index]?.away ?? '',
        'away',
        game,
        games,
        previous,
        guesses,
      ),
      home: resolvedSideName(
        games[index]?.home.name ?? previous[index]?.home ?? '',
        'home',
        game,
        games,
        previous,
        guesses,
      ),
    }))
  }
  return games.map((game, index) => {
    const awayName = names[index]?.away ?? game.away.name
    const homeName = names[index]?.home ?? game.home.name
    const pair =
      isConcreteSide(awayName) && isConcreteSide(homeName)
        ? lookupPairLine(awayName, homeName, lines)
        : null
    return {
      ...game,
      away: {
        ...emptyBowlSide(awayName),
        abbrev: game.away.abbrev,
        teamId: game.away.teamId,
      },
      home: {
        ...emptyBowlSide(homeName),
        abbrev: game.home.abbrev,
        teamId: game.home.teamId,
      },
      homeSpread: pair?.homeSpread ?? null,
      favoriteOdds: pair?.favoriteOdds ?? null,
    }
  })
}

export function cfpAdvanceQuestions(
  games: BowlGame[],
  resolved: BowlGame[],
): CfpAdvanceQuestion[] {
  const resolvedById = new Map(resolved.map((game) => [game.id, game]))
  return games
    .filter((game) => isCfpBowlName(game.bowlName))
    .map((game) => {
      const next = resolvedById.get(game.id) ?? game
      const ready =
        isConcreteSide(next.away.name) && isConcreteSide(next.home.name)
      return {
        key: advanceKey(game.id),
        gameId: game.id,
        bowlName: game.bowlName ?? 'CFP',
        ready,
        options: ready ? [next.away.name, next.home.name] : null,
      }
    })
}

/**
 * Pick a team, or drop it when that team is already the pick. Later
 * rounds that only existed because of this choice are removed too.
 */
export function toggleAdvanceGuess(
  games: BowlGame[],
  guesses: BowlGuesses,
  key: string,
  team: string,
): BowlGuesses {
  const next = { ...guesses }
  if (!team || sameBowlTeam(next[key] ?? '', team)) delete next[key]
  else next[key] = team
  return pruneAdvanceGuesses(games, next)
}

/** Drop later-round winners that are no longer one of the two teams. */
export function pruneAdvanceGuesses(
  games: BowlGame[],
  guesses: BowlGuesses,
): BowlGuesses {
  let current = { ...guesses }
  for (let pass = 0; pass < 6; pass += 1) {
    const questions = cfpAdvanceQuestions(
      games,
      resolveBowlGames(games, current, []),
    )
    const next: BowlGuesses = {}
    let changed = false
    for (const [key, value] of Object.entries(current)) {
      if (!key.startsWith('advance:')) {
        next[key] = value
        continue
      }
      const question = questions.find((row) => row.key === key)
      const stillThere =
        question?.ready === true &&
        question.options?.some((option) => sameBowlTeam(option, value)) === true
      if (!stillThere) {
        changed = true
        continue
      }
      next[key] = value
    }
    current = next
    if (!changed) break
  }
  return current
}

export function hasBracketQuestions(games: BowlGame[]) {
  return winnerForksFromGames(games).length > 0 || tbaSlotsFromGames(games).length > 0
}
