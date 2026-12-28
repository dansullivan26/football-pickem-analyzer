import assert from 'node:assert/strict'
import test from 'node:test'
import poolData from '../src/data/bowl-pool-2026.json' with { type: 'json' }
import sheetData from '../src/data/bowl-sheet-2026.json' with { type: 'json' }
import bookData from '../src/data/bowl-pickem.json' with { type: 'json' }
import scheduleData from '../src/data/ncaaf-schedule.json' with { type: 'json' }
import submissionData from '../src/data/bowl-submission-2026.json' with { type: 'json' }
import type { BowlPoolFile } from '../src/bowlPool.ts'
import type { BowlSheetFile } from '../src/bowlSheet.ts'
import type { BowlPickemFile } from '../src/bowlPickem.ts'
import type { NcaafScheduleFile } from '../src/ncaafSchedule.ts'
import type { BowlSubmissionFile } from '../src/bowlSubmission.ts'
import {
  bowlDayOutlook,
  bowlDayWriteup,
  formatWinPercent,
  simulateBowlWinChances,
} from '../src/bowlWinChance.ts'

const pool = poolData as BowlPoolFile
const sheet = sheetData as BowlSheetFile
const book = bookData as BowlPickemFile
const schedule = scheduleData as NcaafScheduleFile
const submission = submissionData as BowlSubmissionFile
const advances = submission.advances ?? {}

test('a heavy favorite gives the player who picked that side the higher win chance', () => {
  const card: BowlPoolFile = {
    seasonYear: 2026,
    players: ['DANNY', 'ALEC'],
    games: [
      {
        sheetRow: 1,
        bowlName: 'Test Bowl',
        away: 'Alpha',
        home: 'Beta',
        picks: {
          DANNY: { pick: 'H', points: 2 },
          ALEC: { pick: 'A', points: 2 },
        },
      },
    ],
  }
  const chances = simulateBowlWinChances({
    pool: card,
    bookGames: [
      {
        id: 'test',
        providerEventId: null,
        bowlName: 'Test Bowl',
        kickoff: '2026-12-28T19:00Z',
        away: { name: 'Alpha', abbrev: null, teamId: null },
        home: { name: 'Beta', abbrev: null, teamId: null },
        homeSpread: -21,
        spreadUpdatedAt: null,
      },
    ],
    schedule: [],
    advances: {},
    trials: 4_000,
    seed: 7,
  })
  const danny = chances.find((row) => row.player === 'DANNY')
  const alec = chances.find((row) => row.player === 'ALEC')
  assert.ok(danny && alec)
  assert.equal(danny.percent > 80, true)
  assert.equal(alec.percent < 20, true)
  assert.equal(danny.percent + alec.percent, 100)
})

test('a blank playoff row scores the team saved on the locked card', () => {
  const card: BowlPoolFile = {
    seasonYear: 2026,
    players: ['DANNY', 'ALEC'],
    games: [
      {
        sheetRow: 48,
        bowlName: 'CFP National Championship Game',
        away: 'Orange Bowl winner',
        home: 'Sugar Bowl winner',
        picks: {
          DANNY: { pick: null, points: 5 },
          ALEC: { pick: 'A', points: 5 },
        },
      },
      {
        sheetRow: 46,
        bowlName: 'CFP Semifinal (Orange Bowl)',
        away: 'Rose',
        home: 'Peach',
        picks: {
          DANNY: { pick: 'A', points: 1 },
          ALEC: { pick: 'A', points: 1 },
        },
      },
      {
        sheetRow: 47,
        bowlName: 'CFP Semifinal (Sugar Bowl)',
        away: 'Cotton',
        home: 'Fiesta',
        picks: {
          DANNY: { pick: 'H', points: 1 },
          ALEC: { pick: 'A', points: 1 },
        },
      },
    ],
  }
  const chances = simulateBowlWinChances({
    pool: card,
    bookGames: [],
    schedule: [
      {
        kickoff: '2027-01-14T00:30:00.000Z',
        away: 'Rose',
        home: 'Peach',
        awayScore: 24,
        homeScore: 17,
      },
      {
        kickoff: '2027-01-15T00:30:00.000Z',
        away: 'Cotton',
        home: 'Fiesta',
        awayScore: 10,
        homeScore: 20,
      },
    ],
    advances: { 'advance:sheet-2026-48': 'Fiesta' },
    trials: 3_000,
    seed: 11,
  })
  const danny = chances.find((row) => row.player === 'DANNY')
  assert.ok(danny)
  // Orange and Sugar are already final, so the title is Rose vs Fiesta.
  // Danny's saved team is Fiesta. A coin-flip title should leave him near even,
  // and well above zero, because the blank row is scored from that saved team.
  assert.equal(danny.percent > 30, true)
})

test('win percents format to one decimal, and a tiny chance stays visible', () => {
  assert.equal(formatWinPercent(6.84), '6.8%')
  assert.equal(formatWinPercent(0.04), '<0.1%')
  assert.equal(formatWinPercent(0), '0.0%')
})

test('December 28 prefers Army and Duke, and the write-up says so', () => {
  const outlook = bowlDayOutlook({
    pool,
    sheet,
    bookGames: book.games,
    schedule: schedule.games,
    advances,
    nowMs: Date.parse('2026-12-28T18:00:00.000Z'),
    trials: 6_000,
  })
  assert.deepEqual(
    outlook.games.map((game) => game.bowlName),
    ['Military Bowl', 'Holiday Bowl'],
  )
  assert.equal(outlook.searchedAll, true)
  assert.equal(outlook.best?.label, 'Army and Duke')
  assert.equal(outlook.yourPicksWin?.label, 'Virginia Tech and Arizona')
  assert.equal((outlook.best?.winPercent ?? 0) > (outlook.yourPicksWin?.winPercent ?? 0), true)
  assert.deepEqual(outlook.best?.jumpedBy, [])
  const writeup = bowlDayWriteup(outlook, { earned: 529, rank: 3 }).join(' ')
  assert.match(writeup, /Army and Duke/)
  assert.match(writeup, /Virginia Tech for 24/)
  assert.match(writeup, /Nobody behind you/)
  assert.match(writeup, /None of the other results checked today/)
})

test('a day with no open bowl does not invent an outcome', () => {
  const outlook = bowlDayOutlook({
    pool,
    sheet,
    bookGames: book.games,
    schedule: schedule.games,
    advances,
    nowMs: Date.parse('2026-12-14T18:00:00.000Z'),
    trials: 200,
  })
  assert.equal(outlook.games.length, 0)
  assert.equal(outlook.best, null)
  assert.deepEqual(bowlDayWriteup(outlook, { earned: 0, rank: 1 }), [])
})
