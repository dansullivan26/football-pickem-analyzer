import assert from 'node:assert/strict'
import test from 'node:test'
import {
  bowlRankMoves,
  gamesBeforeLatestPull,
} from '../src/bowlRankMoves.ts'
import { emptyBowlPickem, emptyBowlSide, type BowlGame } from '../src/bowlPickem.ts'
import type { BowlSheetFile } from '../src/bowlSheet.ts'

function sheetGame(row: number, away: string, home: string) {
  return {
    sheetRow: row,
    bowlName: `Bowl ${row}`,
    location: null,
    date: '2026-12-20',
    dateLabel: 'Sun, Dec 20',
    timeLabel: '12 p.m.',
    away,
    home,
    submittedPick: null,
    submittedPoints: null,
  }
}

const sheet: BowlSheetFile = {
  seasonYear: 2026,
  seasonLabel: 'test',
  pointMax: 3,
  source: 'test',
  games: [
    sheetGame(1, 'Dog', 'Big'),
    sheetGame(2, 'Mid', 'Lean'),
    sheetGame(3, 'Toss', 'Coin'),
  ],
}

function book(id: string, away: string, home: string, homeSpread: number, extra: Partial<BowlGame> = {}): BowlGame {
  return {
    id,
    providerEventId: id,
    bowlName: null,
    kickoff: '2026-12-20T17:00:00.000Z',
    away: emptyBowlSide(away),
    home: emptyBowlSide(home),
    homeSpread,
    spreadUpdatedAt: '2026-12-20T00:00:00.000Z',
    ...extra,
  }
}

test('a spread move that passes another favorite changes both point values', () => {
  const current = [
    book('a', 'Dog', 'Big', -10),
    book('b', 'Mid', 'Lean', -12, {
      spreadUpdatedAt: '2026-12-21T00:00:00.000Z',
      previousHomeSpread: -3,
    }),
    book('c', 'Toss', 'Coin', -1),
  ]
  const file = {
    ...emptyBowlPickem(2026),
    oddsUpdatedAt: '2026-12-21T00:00:00.000Z',
    games: current,
  }
  const previous = gamesBeforeLatestPull(file)
  const moves = bowlRankMoves(sheet, current, previous)
  assert.deepEqual(
    moves.map((move) => [move.away, move.beforePoints, move.afterPoints, move.beforeSpread, move.afterSpread]),
    [
      ['Mid', 2, 3, '3', '12'],
      ['Dog', 3, 2, '10', '10'],
    ],
  )
})

test('an older pull without a stored previous spread stays quiet', () => {
  const file = {
    ...emptyBowlPickem(2026),
    oddsUpdatedAt: '2026-12-21T00:00:00.000Z',
    games: [book('a', 'Dog', 'Big', -10, { spreadUpdatedAt: '2026-12-21T00:00:00.000Z' })],
  }
  assert.equal(gamesBeforeLatestPull(file), null)
  assert.deepEqual(bowlRankMoves(sheet, file.games, null), [])
})
