import assert from 'node:assert/strict'
import test from 'node:test'
import {
  EXAMPLE_BOWL_GAMES,
  bowlConfidencePoints,
  compareBowlRank,
  favoriteLineLabel,
  rankBowlConfidence,
  applyConfidenceOverrides,
  completeSandboxPoints,
  rankBowlSheetCard,
  straightUpPick,
} from '../src/bowlConfidence.ts'
import { emptyBowlSide, type BowlGame } from '../src/bowlPickem.ts'

function game(extras: Partial<BowlGame> & Pick<BowlGame, 'id'>): BowlGame {
  return {
    providerEventId: null,
    bowlName: null,
    kickoff: null,
    away: emptyBowlSide('Away'),
    home: emptyBowlSide('Home'),
    homeSpread: null,
    spreadUpdatedAt: null,
    ...extras,
  }
}

test('ranks by absolute spread, biggest favorite first', () => {
  const rows = rankBowlConfidence([
    game({
      id: 'coin',
      away: emptyBowlSide('Toss-up'),
      home: emptyBowlSide('Even'),
      homeSpread: 0,
    }),
    game({
      id: 'lock',
      away: emptyBowlSide('Dog'),
      home: emptyBowlSide('Lock U'),
      homeSpread: -14.5,
    }),
    game({
      id: 'lean',
      away: emptyBowlSide('Visitor'),
      home: emptyBowlSide('Lean State'),
      homeSpread: 3,
    }),
  ])

  assert.deepEqual(
    rows.map((row) => [row.game.id, row.confidence, row.pickName, row.pickCode]),
    [
      ['lock', 3, 'Lock U', 'H'],
      ['lean', 2, 'Visitor', 'A'],
      ['coin', 1, null, null],
    ],
  )
  assert.equal(bowlConfidencePoints(3), 6)
})

test('unpriced games keep a slot under every priced game', () => {
  const rows = rankBowlConfidence([
    game({
      id: 'tba',
      away: emptyBowlSide('Later'),
      home: emptyBowlSide('Pending'),
      homeSpread: null,
    }),
    game({
      id: 'priced',
      away: emptyBowlSide('Road'),
      home: emptyBowlSide('Fav'),
      homeSpread: -2.5,
    }),
  ])
  assert.equal(rows[0]?.game.id, 'priced')
  assert.equal(rows[0]?.confidence, 2)
  assert.equal(rows[1]?.game.id, 'tba')
  assert.equal(rows[1]?.confidence, 1)
  assert.equal(rows[1]?.priced, false)
})

test('tied spreads break toward the earlier kickoff', () => {
  const later = game({
    id: 'later',
    away: emptyBowlSide('B'),
    home: emptyBowlSide('A'),
    homeSpread: -7,
    kickoff: '2026-12-28T20:00:00.000Z',
  })
  const earlier = game({
    id: 'earlier',
    away: emptyBowlSide('D'),
    home: emptyBowlSide('C'),
    homeSpread: -7,
    kickoff: '2026-12-26T17:00:00.000Z',
  })
  assert.ok(compareBowlRank(earlier, later) < 0)
  assert.equal(rankBowlConfidence([later, earlier])[0]?.game.id, 'earlier')
})

test('tied spreads break toward the more expensive favorite, then kickoff', () => {
  const cheapEarly = game({
    id: 'cheap',
    away: emptyBowlSide('Dog'),
    home: emptyBowlSide('Soft'),
    homeSpread: -7,
    favoriteOdds: -105,
    kickoff: '2026-12-20T16:00:00.000Z',
  })
  const priceyLate = game({
    id: 'pricey',
    away: emptyBowlSide('Dog'),
    home: emptyBowlSide('Firm'),
    homeSpread: -7,
    favoriteOdds: -120,
    kickoff: '2026-12-30T20:00:00.000Z',
  })
  const samePriceEarlier = game({
    id: 'same-early',
    away: emptyBowlSide('Dog'),
    home: emptyBowlSide('Firm'),
    homeSpread: -7,
    favoriteOdds: -120,
    kickoff: '2026-12-21T16:00:00.000Z',
  })
  const rows = rankBowlConfidence([cheapEarly, priceyLate, samePriceEarlier])
  assert.deepEqual(
    rows.map((row) => row.game.id),
    ['same-early', 'pricey', 'cheap'],
  )
})

test('straight-up pick is the favorite, not the home side', () => {
  assert.deepEqual(
    straightUpPick(
      game({
        id: 'road-fav',
        away: emptyBowlSide('Road Fav'),
        home: emptyBowlSide('Home Dog'),
        homeSpread: 10,
      }),
    ),
    { pickSide: 'away', pickName: 'Road Fav' },
  )
  assert.equal(
    favoriteLineLabel(
      rankBowlConfidence([
        game({
          id: 'road-fav',
          away: emptyBowlSide('Road Fav'),
          home: emptyBowlSide('Home Dog'),
          homeSpread: 10,
        }),
      ])[0]!,
    ),
    'Road Fav -10',
  )
})

test('example card is a 4-down-to-1 walkthrough', () => {
  const rows = rankBowlConfidence(EXAMPLE_BOWL_GAMES)
  assert.deepEqual(
    rows.map((row) => [row.confidence, row.game.bowlName, row.pickName]),
    [
      [4, 'Example Bowl', 'Example University'],
      [3, 'Demo Bowl', 'Demo Tech'],
      [2, 'Fixture Bowl', 'Mock State'],
      [1, 'Coin Flip Classic', null],
    ],
  )
})

test('open CFP rounds take the bottom of the card until that path has a line', () => {
  const rows = rankBowlSheetCard([
    game({
      id: 'title',
      bowlName: 'College Football Playoff National Championship Game',
      kickoff: '2027-01-25T23:30:00.000Z',
      homeSpread: null,
    }),
    game({
      id: 'semi-late',
      bowlName: 'College Football Playoff Semifinal (Sugar Bowl)',
      kickoff: '2027-01-15T23:30:00.000Z',
      homeSpread: null,
    }),
    game({
      id: 'semi-early',
      bowlName: 'College Football Playoff Semifinal (Orange Bowl)',
      kickoff: '2027-01-14T23:30:00.000Z',
      homeSpread: null,
    }),
    game({
      id: 'quarter',
      bowlName: 'College Football Playoff Quarterfinal (Fiesta Bowl)',
      kickoff: '2026-12-31T00:30:00.000Z',
      away: emptyBowlSide('Winner of Utah/Miami'),
      home: emptyBowlSide('Texas'),
      homeSpread: -17,
    }),
    game({
      id: 'first',
      bowlName: 'College Football Playoff First Round Game',
      kickoff: '2026-12-19T20:30:00.000Z',
      homeSpread: -20.5,
    }),
    game({
      id: 'toss',
      bowlName: 'Boca Raton Bowl',
      kickoff: '2026-12-18T16:00:00.000Z',
      homeSpread: -1,
    }),
  ])
  const points = new Map(rows.map((row) => [row.game.id, row.confidence]))
  assert.equal(points.get('title'), 1)
  assert.equal(points.get('semi-late'), 2)
  assert.equal(points.get('semi-early'), 3)
  assert.equal(points.get('quarter'), 4)
  assert.equal(points.get('first'), 6)
  assert.equal(points.get('toss'), 5)
})

test('a priced CFP path joins the spread ranking and shifts the other games', () => {
  const rows = rankBowlSheetCard([
    game({
      id: 'title',
      bowlName: 'College Football Playoff National Championship Game',
      kickoff: '2027-01-25T23:30:00.000Z',
      homeSpread: null,
    }),
    game({
      id: 'quarter',
      bowlName: 'College Football Playoff Quarterfinal (Fiesta Bowl)',
      kickoff: '2026-12-31T00:30:00.000Z',
      away: emptyBowlSide('Utah'),
      home: emptyBowlSide('Miami'),
      homeSpread: -10,
    }),
    game({
      id: 'bowl',
      bowlName: 'Boca Raton Bowl',
      kickoff: '2026-12-18T16:00:00.000Z',
      homeSpread: -3,
    }),
    game({
      id: 'big',
      bowlName: 'Rose Bowl',
      kickoff: '2027-01-01T17:00:00.000Z',
      homeSpread: -14,
    }),
  ])
  const points = new Map(rows.map((row) => [row.game.id, row.confidence]))
  assert.equal(points.get('big'), 4)
  assert.equal(points.get('quarter'), 3)
  assert.equal(points.get('bowl'), 2)
  assert.equal(points.get('title'), 1)
})

test('a custom point slides the other games into the remaining slots', () => {
  const rows = rankBowlConfidence([
    game({ id: 'a', homeSpread: -10 }),
    game({ id: 'b', homeSpread: -7 }),
    game({ id: 'c', homeSpread: -4 }),
    game({ id: 'd', homeSpread: -1 }),
  ])
  const moved = applyConfidenceOverrides(rows, { c: 4 })
  const points = new Map(moved.map((row) => [row.game.id, row.confidence]))
  assert.deepEqual(
    [...points.entries()].sort((left, right) => right[1] - left[1]),
    [
      ['c', 4],
      ['a', 3],
      ['b', 2],
      ['d', 1],
    ],
  )

  const two = applyConfidenceOverrides(rows, { c: 4, a: 2 })
  const both = new Map(two.map((row) => [row.game.id, row.confidence]))
  assert.equal(both.get('c'), 4)
  assert.equal(both.get('a'), 2)
  assert.equal(both.get('b'), 3)
  assert.equal(both.get('d'), 1)
  assert.deepEqual([...both.values()].sort((left, right) => left - right), [1, 2, 3, 4])
})

test('complete sheet keeps typed points and fills the open cells by spread', () => {
  const rows = rankBowlConfidence([
    game({ id: 'a', homeSpread: -10 }),
    game({ id: 'b', homeSpread: -7 }),
    game({ id: 'c', homeSpread: -4 }),
    game({ id: 'd', homeSpread: -1 }),
  ])
  const filled = completeSandboxPoints(rows, { c: 4 })
  assert.equal(filled.c, 4)
  assert.equal(filled.a, 3)
  assert.equal(filled.b, 2)
  assert.equal(filled.d, 1)

  const blank = completeSandboxPoints(rows, {})
  assert.equal(blank.a, 4)
  assert.equal(blank.b, 3)
  assert.equal(blank.c, 2)
  assert.equal(blank.d, 1)
})

test('an empty sandbox complete leaves the title at 1', () => {
  const rows = rankBowlSheetCard([
    game({
      id: 'title',
      bowlName: 'College Football Playoff National Championship',
      kickoff: '2027-01-20T00:00:00.000Z',
      homeSpread: null,
    }),
    game({
      id: 'bowl',
      bowlName: 'Rose Bowl',
      kickoff: '2026-12-31T17:00:00.000Z',
      homeSpread: -3,
    }),
  ])
  const filled = completeSandboxPoints(rows, {})
  assert.equal(filled.title, 1)
  assert.equal(filled.bowl, 2)

  const claimed = completeSandboxPoints(rows, { bowl: 1 })
  assert.equal(claimed.bowl, 1)
  assert.equal(claimed.title, 2)
})
