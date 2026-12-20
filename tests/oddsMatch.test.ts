import assert from 'node:assert/strict'
import test from 'node:test'
import {
  bookStartTime,
  distinctMatchingEvents,
  matchSlateGame,
} from '../src/oddsMatch.ts'

const games = [
  { id: 'cin-car', teams: 'CIN@CAR', kickoff: '2026-12-20T18:00:00.000Z' },
  { id: 'cin-car-later', teams: 'CIN@CAR', kickoff: '2026-12-27T18:00:00.000Z' },
  { id: 'mia-gb', teams: 'MIA@GB', kickoff: '2026-12-20T18:00:00.000Z' },
]

function teamsMatch(teams: string) {
  return (game: (typeof games)[number]) => game.teams === teams
}

function kickoffClose(game: (typeof games)[number], startTime: string) {
  return (
    Math.abs(new Date(game.kickoff).getTime() - new Date(startTime).getTime()) <=
    6 * 60 * 60 * 1000
  )
}

test('a present start time still has to fall inside the kickoff window', () => {
  assert.equal(bookStartTime('2026-12-20T18:00:00.000Z'), '2026-12-20T18:00:00.000Z')
  assert.equal(
    matchSlateGame(
      games,
      '2026-12-20T18:00:00.000Z',
      teamsMatch('CIN@CAR'),
      kickoffClose,
    )?.id,
    'cin-car',
  )
  assert.equal(
    matchSlateGame(
      games,
      '2026-12-27T18:00:00.000Z',
      teamsMatch('CIN@CAR'),
      kickoffClose,
    )?.id,
    'cin-car-later',
  )
})

test('a missing start time matches only when one slate game has those teams', () => {
  assert.equal(bookStartTime(undefined), null)
  assert.equal(bookStartTime(''), null)
  assert.equal(bookStartTime('not a time'), null)
  assert.equal(
    matchSlateGame(games, null, teamsMatch('MIA@GB'), kickoffClose, 1)?.id,
    'mia-gb',
  )
  assert.equal(
    matchSlateGame(games, null, teamsMatch('CIN@CAR'), kickoffClose, 1),
    undefined,
  )
  assert.equal(
    matchSlateGame(games, null, teamsMatch('MIA@GB'), kickoffClose, 2),
    undefined,
  )
})

test('a rematch counts even when the book uses another accepted team spelling', () => {
  const rows = [
    { event_id: 'this-week', label: 'Miami' },
    { event_id: 'later', label: 'Miami Hurricanes' },
  ]
  const aliases = new Set(['miami', 'miamihurricanes'])
  assert.equal(
    distinctMatchingEvents(
      rows,
      (row) => aliases.has(row.label.toLowerCase().replace(/[^a-z]/g, '')),
      (row) => row.event_id,
    ),
    2,
  )
})
