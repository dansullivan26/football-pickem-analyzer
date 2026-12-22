import assert from 'node:assert/strict'
import test from 'node:test'
import lastYearSheetData from '../src/data/bowl-sheet-2025.json' with { type: 'json' }
import sheet2026Data from '../src/data/bowl-sheet-2026.json' with { type: 'json' }
import sandboxData from '../src/data/bowl-cfp-sandbox-2025.json' with { type: 'json' }
import {
  cfpAdvanceQuestions,
  lookupHomeSpread,
  parseBowlSide,
  resolveBowlGames,
  sameBowlTeam,
  toggleAdvanceGuess,
  winnerForkKey,
  winnerForksFromGames,
  type BowlPairLine,
} from '../src/bowlBracket.ts'
import { rankBowlConfidence } from '../src/bowlConfidence.ts'
import {
  bowlGamesFromAdminSheet,
  type BowlSheetFile,
} from '../src/bowlSheet.ts'

const lastYearSheet = lastYearSheetData as BowlSheetFile
const sheet2026 = sheet2026Data as BowlSheetFile
const sandboxLines = sandboxData.lines as BowlPairLine[]

test('parses winner-of and TBA sides from the admin sheet wording', () => {
  assert.deepEqual(parseBowlSide('Winner of Texas Tech/Miami'), {
    kind: 'winner-of',
    options: ['Texas Tech', 'Miami'],
  })
  assert.deepEqual(parseBowlSide('Winner of Miami / Texas AM'), {
    kind: 'winner-of',
    options: ['Miami', 'Texas AM'],
  })
  assert.deepEqual(parseBowlSide('Winner of JMU / Oregon'), {
    kind: 'winner-of',
    options: ['JMU', 'Oregon'],
  })
  assert.equal(parseBowlSide('TBA').kind, 'tba')
  assert.deepEqual(parseBowlSide('Ohio St'), { kind: 'team', name: 'Ohio St' })
  assert.equal(sameBowlTeam('JMU', 'James Madison'), true)
  assert.equal(sameBowlTeam('OU', 'Oklahoma'), true)
  assert.equal(sameBowlTeam('App State', 'Appalachian State'), true)
  assert.equal(sameBowlTeam('Prairie View', 'Prairie View A&M'), true)
  assert.equal(
    lookupHomeSpread('South Carolina State', 'Prairie View A&M', [
      { away: 'Prairie View', home: 'South Carolina State', homeSpread: -10 },
    ]),
    10,
  )
})

test('last year CFP quarters share four first-round forks', () => {
  const games = bowlGamesFromAdminSheet(lastYearSheet)
  const forks = winnerForksFromGames(games)
  assert.equal(forks.length, 4)
  assert.ok(forks.some((fork) => fork.label.includes('Miami')))
})

test('guessing Miami vs Texas AM retags Cotton and moves its spread', () => {
  const games = bowlGamesFromAdminSheet(lastYearSheet)
  const miamiKey = winnerForkKey(['Miami', 'Texas AM'])
  const withMiami = resolveBowlGames(
    games,
    { [miamiKey]: 'Miami' },
    sandboxLines,
  )
  const withAandM = resolveBowlGames(
    games,
    { [miamiKey]: 'Texas AM' },
    sandboxLines,
  )
  const cottonMiami = withMiami.find((game) => game.bowlName === 'Cotton Bowl')
  const cottonAandM = withAandM.find((game) => game.bowlName === 'Cotton Bowl')
  assert.equal(cottonMiami?.home.name, 'Miami')
  assert.equal(cottonMiami?.homeSpread, 18.5)
  assert.equal(cottonAandM?.home.name, 'Texas AM')
  assert.equal(cottonAandM?.homeSpread, 6)

  const miamiRank = rankBowlConfidence(withMiami).find(
    (row) => row.game.bowlName === 'Cotton Bowl',
  )
  const aandmRank = rankBowlConfidence(withAandM).find(
    (row) => row.game.bowlName === 'Cotton Bowl',
  )
  assert.ok((miamiRank?.confidence ?? 0) > (aandmRank?.confidence ?? 0))
})

test('clicking the same team again removes it from the later games', () => {
  const games = bowlGamesFromAdminSheet(sheet2026)
  const first = cfpAdvanceQuestions(games, resolveBowlGames(games, {}, [])).find(
    (question) => question.options?.[0] === 'Indiana',
  )
  assert.ok(first?.key)
  const picked = toggleAdvanceGuess(games, {}, first.key, 'Indiana')
  const peach = cfpAdvanceQuestions(games, resolveBowlGames(games, picked, [])).find(
    (question) => question.bowlName.includes('Peach'),
  )
  assert.deepEqual(peach?.options, ['Georgia', 'Indiana'])
  assert.ok(peach?.key)
  const advanced = toggleAdvanceGuess(games, picked, peach.key, 'Indiana')
  const orange = resolveBowlGames(games, advanced, []).find((game) =>
    game.bowlName?.includes('Orange'),
  )
  assert.equal(orange?.home.name, 'Indiana')

  const cleared = toggleAdvanceGuess(games, advanced, first.key, 'Indiana')
  const after = resolveBowlGames(games, cleared, [])
  assert.equal(
    after.find((game) => game.bowlName?.includes('Peach'))?.home.name,
    'Winner of Indiana/BYU',
  )
  assert.equal(
    after.find((game) => game.bowlName?.includes('Orange'))?.home.name,
    'Peach Bowl winner',
  )
  assert.equal(cleared[first.key], undefined)
  assert.equal(cleared[peach.key], undefined)
})

test('looks up a swapped pair as the flipped home spread', () => {
  assert.equal(
    lookupHomeSpread('Miami', 'Ohio St', [
      { away: 'Ohio St', home: 'Miami', homeSpread: 18.5 },
    ]),
    -18.5,
  )
})
