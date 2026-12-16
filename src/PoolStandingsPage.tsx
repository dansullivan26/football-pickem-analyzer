import { useEffect, useMemo } from 'react'
import {
  bowlResultsFromSchedule,
  publicBowlFinals,
  scoreBowlPool,
  type BowlPoolFile,
} from './bowlPool'
import poolData from './data/bowl-pool-2026.json'
import type { NcaafScheduleFile } from './ncaafSchedule'
import { poolPlayerLabel } from './poolBoard'

const pool = poolData as BowlPoolFile

function formatUpdated(iso: string | null | undefined) {
  if (!iso) return null
  const stamp = Date.parse(iso)
  if (!Number.isFinite(stamp)) return null
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(stamp))
}

export default function PoolStandingsPage({
  schedule,
}: {
  schedule: NcaafScheduleFile | null
}) {
  const games = schedule?.games ?? []
  const rows = useMemo(
    () => scoreBowlPool(pool, bowlResultsFromSchedule(pool.games, games)),
    [games],
  )
  const finals = useMemo(() => publicBowlFinals(pool.games, games), [games])
  const updated = formatUpdated(schedule?.updatedAt)

  useEffect(() => {
    const previous = document.title
    document.title = 'Bowl Pool'
    return () => {
      document.title = previous
    }
  }, [])

  return (
    <div className="pool-board">
      <header className="pool-header">
        <p className="pool-kicker">Straight-up · unique points</p>
        <h1>Bowl Pool</h1>
        <p className="pool-season">2026–27</p>
      </header>
      <p className="pool-status">
        {finals.length} of {pool.games.length} games final
        {updated ? ` · Updated ${updated}` : ''}
      </p>
      <div className="pool-scroll">
        <table className="pool-table">
          <thead>
            <tr>
              <th>Rank</th>
              <th>Player</th>
              <th>Correct</th>
              <th>Points</th>
              <th>Remaining</th>
              <th>Possible</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.player}>
                <td className="pool-num">{row.rank}</td>
                <td>{poolPlayerLabel(row.player)}</td>
                <td className="pool-num">{row.correct}</td>
                <td className="pool-num">{row.earned}</td>
                <td className="pool-num">{row.remaining}</td>
                <td className="pool-num">{row.potential}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <section className="pool-finals">
        <h2>Finals</h2>
        {finals.length === 0 ? (
          <p className="pool-empty">No finals posted yet.</p>
        ) : (
          <ol>
            {finals.map((game) => (
              <li key={game.sheetRow}>
                <strong>{game.bowlName}</strong>
                <span>
                  {game.away} {game.awayScore}, {game.home} {game.homeScore}
                </span>
                <span>{game.winnerName ? `${game.winnerName} wins` : 'Tie'}</span>
              </li>
            ))}
          </ol>
        )}
      </section>
      <p className="pool-rule">
        A correct pick keeps the points on that game. A miss or a tie scores nothing.
      </p>
    </div>
  )
}
