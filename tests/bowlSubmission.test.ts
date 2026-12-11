import assert from 'node:assert/strict'
import test from 'node:test'
import {
  chooseBowlSubmission,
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

test('a short or mistyped card is refused', () => {
  assert.throws(() => parseBowlSubmission({ seasonYear: 2026, savedAt: 'nope', rows: [] }))
  const saved = file('2026-12-11T16:00:00.000Z')
  saved.rows[3]!.pick = 'X' as 'A'
  assert.throws(() => parseBowlSubmission(saved))
})
