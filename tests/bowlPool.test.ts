import assert from 'node:assert/strict'
import test from 'node:test'
import poolData from '../src/data/bowl-pool-2026.json' with { type: 'json' }
import submissionData from '../src/data/bowl-submission-2026.json' with { type: 'json' }
import {
  bowlResultsFromSchedule,
  publicBowlFinals,
  completedBowlGames,
  todayBowlGames,
  DEFAULT_BOWL_POOL_SORT,
  rankBowlPoolDisplayOrder,
  scoreBowlPool,
  sortBowlPoolStandings,
  type BowlPoolFile,
} from '../src/bowlPool.ts'
import type { BowlSubmissionFile } from '../src/bowlSubmission.ts'

const pool = poolData as BowlPoolFile
const submission = submissionData as BowlSubmissionFile

test('Standings opens sorted by win chance, highest first', () => {
  assert.deepEqual(DEFAULT_BOWL_POOL_SORT, { column: 'win', direction: 'desc' })
})

test('Danny on the master sheet is the frozen card', () => {
  assert.equal(pool.players.length, 20)
  assert.equal(pool.games.length, 48)
  assert.equal(pool.players.includes('DANNY'), true)
  const frozenByKey = new Map(submission.rows.map((row) => [row.key, row]))
  for (const game of pool.games) {
    const frozen = frozenByKey.get(`sheet-2026-${game.sheetRow}`)
    const danny = game.picks.DANNY
    assert.ok(frozen)
    assert.equal(danny?.pick ?? null, frozen.pick ?? null)
    assert.equal(danny?.points ?? null, frozen.points ?? null)
  }
  assert.equal(pool.games[0]?.picks.DANNY?.pick, 'A')
  assert.equal(pool.games[0]?.picks.DANNY?.points, 41)
})

test('the note fills Bill, Chuck, and Jay points for the last three games', () => {
  const points = (player: string, sheetRow: number) =>
    pool.games.find((game) => game.sheetRow === sheetRow)?.picks[player]
  assert.deepEqual(points('BILL E', 46), { pick: null, points: 25 })
  assert.deepEqual(points('BILL E', 47), { pick: null, points: 11 })
  assert.deepEqual(points('BILL E', 48), { pick: null, points: 3 })
  assert.deepEqual(points('CHUCK', 46), { pick: null, points: 46 })
  assert.deepEqual(points('CHUCK', 47), { pick: null, points: 43 })
  assert.deepEqual(points('CHUCK', 48), { pick: null, points: 41 })
  assert.deepEqual(points('JAY', 46), { pick: null, points: 28 })
  assert.deepEqual(points('JAY', 47), { pick: null, points: 27 })
  assert.deepEqual(points('JAY', 48), { pick: null, points: 17 })
  assert.equal(pool.players.includes('TYLER'), false)
})

test('a final scores the matching side and drops those points from what is left', () => {
  const card: BowlPoolFile = {
    seasonYear: 2026,
    players: ['DANNY', 'ALEC'],
    games: [
      {
        sheetRow: 1,
        bowlName: 'Celebration Bowl',
        away: 'South Carolina State',
        home: 'Prairie View A&M',
        picks: {
          DANNY: { pick: 'A', points: 41 },
          ALEC: { pick: 'H', points: 10 },
        },
      },
      {
        sheetRow: 2,
        bowlName: 'Salute to Veterans Bowl',
        away: 'Kennesaw State',
        home: 'Tulsa',
        picks: {
          DANNY: { pick: 'H', points: 36 },
          ALEC: { pick: 'H', points: 20 },
        },
      },
    ],
  }
  const pending = scoreBowlPool(card, new Map())
  assert.equal(pending[0]?.player, 'DANNY')
  assert.equal(pending[0]?.earned, 0)
  assert.equal(pending[0]?.remaining, 77)
  assert.equal(pending[0]?.potential, 77)

  const played = scoreBowlPool(card, new Map([[1, { winner: 'A', awayScore: 24, homeScore: 17 }]]))
  const danny = played.find((row) => row.player === 'DANNY')
  const alec = played.find((row) => row.player === 'ALEC')
  assert.equal(danny?.earned, 41)
  assert.equal(danny?.remaining, 36)
  assert.equal(danny?.correct, 1)
  assert.equal(danny?.rank, 1)
  assert.equal(alec?.earned, 0)
  assert.equal(alec?.remaining, 20)
  assert.equal(alec?.rank, 2)
})

test('App State on the schedule scores Appalachian State on the sheet', () => {
  const card: BowlPoolFile = {
    seasonYear: 2026,
    players: ['DANNY'],
    games: [
      {
        sheetRow: 11,
        bowlName: 'Myrtle Beach Bowl',
        away: 'Appalachian State',
        home: 'Middle Tennessee',
        picks: { DANNY: { pick: 'A', points: 20 } },
      },
    ],
  }
  const results = bowlResultsFromSchedule(card.games, [
    {
      kickoff: '2026-12-21T16:00:00.000Z',
      away: 'App State',
      home: 'Middle Tennessee',
      awayScore: 45,
      homeScore: 10,
    },
  ])
  assert.equal(results.get(11)?.winner, 'A')
  assert.equal(results.get(11)?.awayScore, 45)
  assert.equal(results.get(11)?.homeScore, 10)
  assert.equal(scoreBowlPool(card, results)[0]?.earned, 20)
})

test('a tie scores nobody and a flipped schedule home still maps to A or H', () => {
  const card: BowlPoolFile = {
    seasonYear: 2026,
    players: ['DANNY'],
    games: [
      {
        sheetRow: 1,
        bowlName: 'Celebration Bowl',
        away: 'South Carolina State',
        home: 'Prairie View A&M',
        picks: { DANNY: { pick: 'A', points: 41 } },
      },
    ],
  }
  const flipped = bowlResultsFromSchedule(card.games, [
    {
      kickoff: '2026-12-12T17:00:00.000Z',
      away: 'Prairie View A&M',
      home: 'South Carolina State',
      awayScore: 17,
      homeScore: 24,
    },
    {
      kickoff: '2026-10-03T17:00:00.000Z',
      away: 'Prairie View A&M',
      home: 'South Carolina State',
      awayScore: 40,
      homeScore: 0,
    },
  ])
  assert.equal(flipped.get(1)?.winner, 'A')
  assert.equal(flipped.get(1)?.awayScore, 24)
  assert.equal(flipped.get(1)?.homeScore, 17)
  assert.equal(scoreBowlPool(card, flipped)[0]?.earned, 41)

  const tie = bowlResultsFromSchedule(card.games, [
    {
      kickoff: '2026-12-12T17:00:00.000Z',
      away: 'South Carolina State',
      home: 'Prairie View A&M',
      awayScore: 21,
      homeScore: 21,
    },
  ])
  assert.equal(tie.get(1)?.winner, null)
  const posted = publicBowlFinals(card.games, [
    {
      kickoff: '2026-12-12T17:00:00.000Z',
      away: 'Prairie View A&M',
      home: 'South Carolina State',
      awayScore: 17,
      homeScore: 24,
    },
  ])
  assert.equal(posted[0]?.winnerName, 'South Carolina State')
  assert.equal(posted[0]?.awayScore, 24)
  assert.equal(posted[0]?.homeScore, 17)
  assert.equal(scoreBowlPool(card, tie)[0]?.earned, 0)
  assert.equal(scoreBowlPool(card, tie)[0]?.remaining, 0)
})

test('pool standings sort by a column and rank follows that order', () => {
  const card: BowlPoolFile = {
    seasonYear: 2026,
    players: ['DANNY', 'ALEC', 'NANCY'],
    games: [
      {
        sheetRow: 1,
        bowlName: 'Celebration Bowl',
        away: 'South Carolina State',
        home: 'Prairie View A&M',
        picks: {
          DANNY: { pick: 'A', points: 10 },
          ALEC: { pick: 'A', points: 30 },
          NANCY: { pick: 'H', points: 5 },
        },
      },
      {
        sheetRow: 2,
        bowlName: 'Salute to Veterans Bowl',
        away: 'Kennesaw State',
        home: 'Tulsa',
        picks: {
          DANNY: { pick: 'H', points: 40 },
          ALEC: { pick: 'A', points: 8 },
          NANCY: { pick: 'H', points: 20 },
        },
      },
    ],
  }
  const scored = scoreBowlPool(card, new Map([[2, { winner: 'H', awayScore: 17, homeScore: 24 }]]))
  const byEarned = sortBowlPoolStandings(scored, { column: 'earned', direction: 'desc' }, card.players)
  assert.deepEqual(
    byEarned.map((row) => [row.player, row.earned, row.rank]),
    [
      ['DANNY', 40, 1],
      ['NANCY', 20, 2],
      ['ALEC', 0, 3],
    ],
  )
  const byCorrect = sortBowlPoolStandings(scored, { column: 'correct', direction: 'asc' }, card.players)
  assert.deepEqual(
    byCorrect.map((row) => row.player),
    ['ALEC', 'DANNY', 'NANCY'],
  )
  assert.equal(byCorrect[0]?.rank, 3)
  assert.deepEqual(
    rankBowlPoolDisplayOrder(byCorrect).map((row) => [row.player, row.rank]),
    [
      ['ALEC', 1],
      ['DANNY', 2],
      ['NANCY', 3],
    ],
  )
  const byLeft = sortBowlPoolStandings(scored, { column: 'remaining', direction: 'desc' }, card.players)
  assert.deepEqual(
    byLeft.map((row) => [row.player, row.remaining]),
    [
      ['ALEC', 30],
      ['DANNY', 10],
      ['NANCY', 5],
    ],
  )
  const byBest = sortBowlPoolStandings(scored, { column: 'potential', direction: 'asc' }, card.players)
  assert.deepEqual(
    byBest.map((row) => [row.player, row.potential]),
    [
      ['NANCY', 25],
      ['ALEC', 30],
      ['DANNY', 50],
    ],
  )
})

test('today’s bowls stay on the day list before kickoff and after a final', () => {
  const sheet = [
    {
      sheetRow: 1,
      bowlName: 'Myrtle Beach Bowl',
      date: '2026-12-18',
      dateLabel: 'Fri, Dec 18',
      timeLabel: '11 a.m.',
      away: 'UConn',
      home: 'Florida Atlantic',
    },
    {
      sheetRow: 2,
      bowlName: 'Gasparilla Bowl',
      date: '2026-12-18',
      dateLabel: 'Fri, Dec 18',
      timeLabel: '2:30 p.m.',
      away: 'Alabama',
      home: 'Cincinnati',
    },
  ]
  const card: BowlPoolFile = {
    seasonYear: 2026,
    players: ['DANNY', 'ALEC'],
    games: [
      {
        sheetRow: 1,
        bowlName: 'Myrtle Beach Bowl',
        away: 'UConn',
        home: 'Florida Atlantic',
        picks: {
          DANNY: { pick: 'A', points: 12 },
          ALEC: { pick: 'H', points: 40 },
        },
      },
      {
        sheetRow: 2,
        bowlName: 'Gasparilla Bowl',
        away: 'Alabama',
        home: 'Cincinnati',
        picks: {
          DANNY: { pick: 'A', points: 48 },
          ALEC: { pick: null, points: null },
        },
      },
    ],
  }
  const during = Date.parse('2026-12-18T20:00:00.000Z')
  const on = todayBowlGames(sheet, card, during)
  assert.deepEqual(
    on.map((game) => game.bowlName),
    ['Myrtle Beach Bowl', 'Gasparilla Bowl'],
  )
  assert.deepEqual(
    on[1]?.picks.map((pick) => [pick.player, pick.sideName, pick.points]),
    [
      ['DANNY', 'Alabama', 48],
      ['ALEC', null, null],
    ],
  )
  const beforeKickoff = todayBowlGames(sheet, card, Date.parse('2026-12-18T16:30:00.000Z'))
  assert.deepEqual(
    beforeKickoff.map((game) => game.bowlName),
    ['Myrtle Beach Bowl', 'Gasparilla Bowl'],
  )
  const nextDay = todayBowlGames(sheet, card, Date.parse('2026-12-19T16:30:00.000Z'))
  assert.deepEqual(nextDay, [])
  const scored = todayBowlGames(sheet, card, during)
  assert.deepEqual(
    scored.map((game) => game.bowlName),
    ['Myrtle Beach Bowl', 'Gasparilla Bowl'],
  )
})

test('a scored bowl stays on today’s list and opens on the completed list', () => {
  const sheet = [
    {
      sheetRow: 1,
      bowlName: 'Myrtle Beach Bowl',
      date: '2026-12-18',
      dateLabel: 'Fri, Dec 18',
      timeLabel: '11 a.m.',
      away: 'UConn',
      home: 'Florida Atlantic',
    },
    {
      sheetRow: 2,
      bowlName: 'Gasparilla Bowl',
      date: '2026-12-18',
      dateLabel: 'Fri, Dec 18',
      timeLabel: '2:30 p.m.',
      away: 'Alabama',
      home: 'Cincinnati',
    },
  ]
  const card: BowlPoolFile = {
    seasonYear: 2026,
    players: ['DANNY', 'ALEC'],
    games: [
      {
        sheetRow: 1,
        bowlName: 'Myrtle Beach Bowl',
        away: 'UConn',
        home: 'Florida Atlantic',
        picks: {
          DANNY: { pick: 'A', points: 12 },
          ALEC: { pick: 'H', points: 40 },
        },
      },
      {
        sheetRow: 2,
        bowlName: 'Gasparilla Bowl',
        away: 'Alabama',
        home: 'Cincinnati',
        picks: {
          DANNY: { pick: 'A', points: 48 },
          ALEC: { pick: 'H', points: 9 },
        },
      },
    ],
  }
  const schedule = [
    {
      kickoff: '2026-12-18T16:00:00.000Z',
      away: 'UConn',
      home: 'Florida Atlantic',
      awayScore: 21,
      homeScore: 17,
    },
    {
      kickoff: '2026-12-18T19:30:00.000Z',
      away: 'Alabama',
      home: 'Cincinnati',
      awayScore: 37,
      homeScore: 27,
    },
  ]
  const completed = completedBowlGames(sheet, card, schedule)
  assert.deepEqual(
    completed.map((game) => game.bowlName),
    ['Gasparilla Bowl', 'Myrtle Beach Bowl'],
  )
  assert.equal(completed[0]?.winnerName, 'Alabama')
  assert.equal(completed[0]?.awayScore, 37)
  assert.deepEqual(
    completed[1]?.picks.map((pick) => [pick.player, pick.points, pick.correct]),
    [
      ['ALEC', 40, false],
      ['DANNY', 12, true],
    ],
  )
  const tied = completedBowlGames(sheet, card, [
    {
      kickoff: '2026-12-18T16:00:00.000Z',
      away: 'UConn',
      home: 'Florida Atlantic',
      awayScore: 17,
      homeScore: 17,
    },
  ])
  assert.equal(tied.length, 1)
  assert.equal(tied[0]?.winnerName, null)
  assert.equal(tied[0]?.picks.every((pick) => pick.correct === false), true)
})
