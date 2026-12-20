/** Book start time when SharpAPI sent a parseable one. Missing otherwise. */
export function bookStartTime(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed || Number.isNaN(new Date(trimmed).getTime())) return null
  return trimmed
}

/**
 * Prefer the kickoff window when the book sent a start time. If it did not,
 * accept the slate game only when exactly one slate game and exactly one
 * book event have those teams. A later rematch in the same feed stays unmatched.
 */
export function matchSlateGame<T>(
  games: readonly T[],
  startTime: string | null,
  teamsMatch: (game: T) => boolean,
  kickoffClose: (game: T, startTime: string) => boolean,
  bookEventCount = 1,
): T | undefined {
  if (startTime) {
    return games.find(
      (game) => kickoffClose(game, startTime) && teamsMatch(game),
    )
  }
  if (bookEventCount !== 1) return undefined
  const named = games.filter(teamsMatch)
  return named.length === 1 ? named[0] : undefined
}

/** Count distinct book events. A matching row with no event id makes the count unsafe. */
export function distinctMatchingEvents<T>(
  rows: readonly T[],
  matches: (row: T) => boolean,
  eventKey: (row: T) => string | null,
): number {
  const ids = new Set<string>()
  for (const row of rows) {
    if (!matches(row)) continue
    const id = eventKey(row)
    if (!id) return 2
    ids.add(id)
  }
  return ids.size
}
