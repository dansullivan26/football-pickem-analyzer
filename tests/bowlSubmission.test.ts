import assert from 'node:assert/strict'
import test from 'node:test'
import {
  bowlLineMovers,
  chooseBowlSubmission,
  formatPointShift,
  favoriteFlipTitle,
  favoriteFlipped,
  lockedLineMove,
  lockedLineTitle,
  lockedPickResult,
  parseBowlSubmission,
  submissionByKey,
  submissionFromLines,
  type BowlSubmissionFile,
} from '../src/bowlSubmission.ts'
import submissionData from '../src/data/bowl-submission-2026.json' with { type: 'json' }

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

test('a newer browser card keeps the published CFP path when it has none', () => {
  const published = file('2026-12-11T15:00:00.000Z', 10)
  published.advances = { 'advance:sheet-2026-10': 'Miami (FL)' }
  const local = file('2026-12-11T16:00:00.000Z', 20)
  const chosen = chooseBowlSubmission(published, local)
  assert.equal(chosen?.rows[0]?.points, 20)
  assert.equal(chosen?.advances?.['advance:sheet-2026-10'], 'Miami (FL)')
})

test('the published card locks the full CFP path', () => {
  const parsed = parseBowlSubmission(submissionData)
  assert.deepEqual(parsed.advances, {
    'advance:sheet-2026-7': 'Indiana',
    'advance:sheet-2026-8': 'Tennessee',
    'advance:sheet-2026-9': 'Texas',
    'advance:sheet-2026-10': 'Miami (FL)',
    'advance:sheet-2026-34': 'Miami (FL)',
    'advance:sheet-2026-39': 'Notre Dame',
    'advance:sheet-2026-40': 'Wake Forest',
    'advance:sheet-2026-41': 'Georgia',
    'advance:sheet-2026-46': 'Georgia',
    'advance:sheet-2026-47': 'Notre Dame',
    'advance:sheet-2026-48': 'Georgia',
  })
  assert.equal(
    parsed.rows.find((row) => row.key === 'sheet-2026-40')?.pick,
    'A',
  )
  assert.equal(lockedPickResult('A', 'A'), 'won')
  assert.equal(lockedPickResult('A', 'H'), 'lost')
  assert.equal(lockedPickResult('A', null), null)
  assert.equal(lockedPickResult(null, 'H'), null)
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

test('a favorite flip is the live favorite leaving the locked side', () => {
  assert.equal(favoriteFlipped('A', -3), true)
  assert.equal(favoriteFlipped('H', 3), true)
  assert.equal(favoriteFlipped('H', -3), false)
  assert.equal(favoriteFlipped('A', 3), false)
  assert.equal(favoriteFlipped('A', 0), false)
  assert.equal(favoriteFlipped(null, -3), false)
  assert.match(favoriteFlipTitle('A', -3) ?? '', /flipped to H/)
  assert.equal(favoriteFlipTitle('H', -3), undefined)
})

test('movers split games by whether you locked more points than today’s rank', () => {
  const lines = [
    game('sheet-2026-1', 'Celebration Bowl', 'South Carolina State', 'Prairie View A&M', 10, 44, 'A'),
    game('sheet-2026-2', 'Salute to Veterans Bowl', 'Kennesaw State', 'Tulsa', -1, 38, 'H'),
    game('sheet-2026-3', 'Frisco Football Classic', 'North Texas', 'Buffalo', 6, 8, 'A'),
    game('sheet-2026-4', 'Boca Raton Bowl', 'Louisville', 'Toledo', -6.5, 11, 'H'),
    game('sheet-2026-5', 'New Orleans Bowl', 'Southern Miss', 'Western Kentucky', -4, 9, 'H'),
    game('sheet-2026-6', 'Cure Bowl', 'Old Dominion', 'USF', 2.5, 12, 'A'),
  ]
  const saved = [
    { key: 'sheet-2026-1', pick: 'A' as const, spread: 7.5, points: 30 },
    { key: 'sheet-2026-2', pick: 'H' as const, spread: -7, points: 40 },
    { key: 'sheet-2026-3', pick: 'A' as const, spread: 10, points: 20 },
    { key: 'sheet-2026-4', pick: 'H' as const, spread: -3, points: 10 },
    { key: 'sheet-2026-5', pick: 'A' as const, spread: -4, points: 5 },
    { key: 'sheet-2026-6', pick: 'A' as const, spread: 2.5, points: 12 },
  ]
  const { more, fewer } = bowlLineMovers(lines, saved)
  assert.deepEqual(
    more.map((row) => [row.bowlName, row.pointShift]),
    [
      ['Frisco Football Classic', 12],
      ['Salute to Veterans Bowl', 2],
    ],
  )
  assert.deepEqual(
    fewer.map((row) => [row.bowlName, row.pointShift, row.sideFlipped]),
    [
      ['Celebration Bowl', 14, false],
      ['New Orleans Bowl', 4, true],
      ['Boca Raton Bowl', 1, false],
    ],
  )
  assert.equal(fewer[0]?.lockedLabel, '-7.5')
  assert.equal(fewer[0]?.liveLabel, '-10')
  assert.equal(fewer[1]?.livePick, 'H')
  assert.equal(bowlLineMovers(lines, saved, 1).more.length, 1)
  assert.equal(formatPointShift(1), '1 pt')
  const unpriced = bowlLineMovers(
    [
      ...lines,
      {
        key: 'sheet-2026-46',
        bowlName: 'College Football Playoff Semifinal (Orange Bowl)',
        away: 'Rose Bowl winner',
        home: 'Peach Bowl winner',
        spread: null,
        points: 3,
        pick: null,
      },
    ],
    [...saved, { key: 'sheet-2026-46', pick: null, spread: null, points: 25 }],
  )
  assert.equal(
    [...unpriced.more, ...unpriced.fewer].some((row) => row.key === 'sheet-2026-46'),
    false,
  )
})

function game(
  key: string,
  bowlName: string,
  away: string,
  home: string,
  spread: number,
  points: number,
  pick: 'A' | 'H',
) {
  return { key, bowlName, away, home, spread, points, pick }
}

test('a short or mistyped card is refused', () => {
  assert.throws(() => parseBowlSubmission({ seasonYear: 2026, savedAt: 'nope', rows: [] }))
  const saved = file('2026-12-11T16:00:00.000Z')
  saved.rows[3]!.pick = 'X' as 'A'
  assert.throws(() => parseBowlSubmission(saved))
})
