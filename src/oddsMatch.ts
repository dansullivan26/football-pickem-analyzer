/** Book start time when SharpAPI sent a parseable one. Missing otherwise. */
export function bookStartTime(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed || Number.isNaN(new Date(trimmed).getTime())) return null
  return trimmed
}

/**
 * Prefer the kickoff window when the book sent a start time. If it did not,
 * accept the slate game only when exactly one game has those teams.
 */
export function matchSlateGame<T>(
  games: readonly T[],
  startTime: string | null,
  teamsMatch: (game: T) => boolean,
  kickoffClose: (game: T, startTime: string) => boolean,
): T | undefined {
  if (startTime) {
    return games.find(
      (game) => kickoffClose(game, startTime) && teamsMatch(game),
    )
  }
  const named = games.filter(teamsMatch)
  return named.length === 1 ? named[0] : undefined
}
