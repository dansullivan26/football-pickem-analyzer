import assert from 'node:assert/strict'
import test from 'node:test'
import {
  bowlLineMovers,
  chooseBowlSubmission,
  formatPointShift,
  lockedLineMove,
  lockedLineTitle,
  parseBowlSubmission,
  submissionByKey,
  submissionFromLines,
  type BowlSubmissionFile,
} from '../src/bowlSubmission.ts'

function row(index: number, pick: 'A' | 'H' | null = 'A') {
  return {
    key: `sheet-2026-${index}`,
    pick,
    points: index,
    spread: index === 1 ? null : -index,
    spreadLabel: index === 1 ? '—' : String(index),
    favoriteOdds: index % 2 === 0 ? -110 : null,
  }
}

function file(savedAt: string | null, points = 1): BowlSubmissionFile {
  return {
    seasonYear: 2026,
    savedAt,
    rows: savedAt
      ? Array.from({ length: 48 }, (_, index) => ({
          ...row(index + 1),
          points,
        }))
      : [],
  }
}

test('a sheet snapshot keeps A/H, the spread, and the points', () => {
  const saved = submissionFromLines(
    2026,
    [row(1, 'H'), ...Array.from({ length: 47 }, (_, index) => row(index + 2))],
    '2026-12-11T16:00:00.000Z',
  )
  const parsed = parseBowlSubmission(saved)
  assert.equal(parsed.rows[0]?.pick, 'H')
  assert.equal(parsed.rows[0]?.spreadLabel, '—')
  assert.equal(submissionByKey(parsed).get('sheet-2026-2')?.points, 2)
  assert.equal(submissionByKey(parsed).get('sheet-2026-2')?.favoriteOdds, -110)
})

test('a newer card in this browser wins until the site file catches up', () => {
  const published = file('2026-12-11T15:00:00.000Z', 10)
  const local = file('2026-12-11T16:00:00.000Z', 20)
  assert.equal(chooseBowlSubmission(published, local)?.rows[0]?.points, 20)
  assert.equal(chooseBowlSubmission(local, published)?.rows[0]?.points, 20)
  assert.equal(chooseBowlSubmission(file(null), null), null)
})

test('a locked number is better when that side is laying less or getting more', () => {
  assert.equal(lockedLineMove(7.5, 10, 'A'), 'better')
  assert.equal(lockedLineMove(7.5, 3, 'A'), 'worse')
  assert.equal(lockedLineMove(7.5, 10, 'H'), 'worse')
  assert.equal(lockedLineMove(7.5, 3, 'H'), 'better')
  assert.equal(lockedLineMove(-7.5, -3, 'H'), 'worse')
  assert.equal(lockedLineMove(7.5, 7.5, 'A'), null)
  assert.equal(lockedLineMove(7.5, 10, null), null)
  assert.equal(lockedLineMove(null, 10, 'A'), null)
  assert.match(lockedLineTitle('better', 7.5, 10, 'A') ?? '', /You had -7\.5; DraftKings is -10 now/)
  assert.match(lockedLineTitle('worse', 7.5, 3, 'H') ?? '', /You had \+7\.5; DraftKings is \+3 now/)
})

test('movers rank the biggest moves against the card, then the other way', () => {
  const lines = [
    game('sheet-2026-1', 'Celebration Bowl', 'South Carolina State', 'Prairie View A&M', 10),
    game('sheet-2026-2', 'Salute to Veterans Bowl', 'Kennesaw State', 'Tulsa', -1),
    game('sheet-2026-3', 'Frisco Football Classic', 'North Texas', 'Buffalo', 6),
    game('sheet-2026-4', 'Boca Raton Bowl', 'Louisville', 'Toledo', -6.5),
    game('sheet-2026-5', 'New Orleans Bowl', 'Southern Miss', 'Western Kentucky', -4),
  ]
  const saved = [
    { key: 'sheet-2026-1', pick: 'A' as const, spread: 7.5 },
    { key: 'sheet-2026-2', pick: 'H' as const, spread: -7 },
    { key: 'sheet-2026-3', pick: 'A' as const, spread: 10 },
    { key: 'sheet-2026-4', pick: 'H' as const, spread: -3 },
    { key: 'sheet-2026-5', pick: null, spread: -10 },
  ]
  const { risks, opportunities } = bowlLineMovers(lines, saved)
  assert.deepEqual(
    risks.map((row) => [row.bowlName, row.shift, row.sideName]),
    [
      ['Salute to Veterans Bowl', 6, 'Tulsa'],
      ['Frisco Football Classic', 4, 'North Texas'],
    ],
  )
  assert.deepEqual(
    opportunities.map((row) => [row.bowlName, row.shift]),
    [
      ['Boca Raton Bowl', 3.5],
      ['Celebration Bowl', 2.5],
    ],
  )
  assert.equal(opportunities[1]?.lockedLabel, '-7.5')
  assert.equal(opportunities[1]?.liveLabel, '-10')
  assert.equal(bowlLineMovers(lines, saved, 1).risks.length, 1)
  assert.equal(formatPointShift(4.5), '4.5 pts')
  assert.equal(formatPointShift(1), '1 pt')
})

function game(
  key: string,
  bowlName: string,
  away: string,
  home: string,
  spread: number,
) {
  return { key, bowlName, away, home, spread }
}

test('a short or mistyped card is refused', () => {
  assert.throws(() => parseBowlSubmission({ seasonYear: 2026, savedAt: 'nope', rows: [] }))
  const saved = file('2026-12-11T16:00:00.000Z')
  saved.rows[3]!.pick = 'X' as 'A'
  assert.throws(() => parseBowlSubmission(saved))
})
