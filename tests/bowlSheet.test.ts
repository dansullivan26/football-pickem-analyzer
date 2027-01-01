import assert from 'node:assert/strict'
import test from 'node:test'
import lastYearSheetData from '../src/data/bowl-sheet-2025.json' with { type: 'json' }
import sheet2026Data from '../src/data/bowl-sheet-2026.json' with { type: 'json' }
import bowlPickemData from '../src/data/bowl-pickem.json' with { type: 'json' }
import {
  advanceKey,
  cfpAdvanceQuestions,
  concreteBowlGames,
  pairLinesFromGames,
  resolveBowlGames,
  type BowlGuesses,
} from '../src/bowlBracket.ts'
import { rankBowlConfidence, rankBowlSheetCard } from '../src/bowlConfidence.ts'
import { emptyBowlSide, type BowlGame, type BowlPickemFile } from '../src/bowlPickem.ts'
import {
  BOWL_SHEET_HEADER,
  bowlGamesFromAdminSheet,
  duplicatePointValues,
  sheetKickoff,
  sheetKickoffInstant,
  formatBowlPicksTsv,
  formatBowlSheetTsv,
  isTbaMatchup,
  linesFromAdminSheet,
  linesFromOfficialSheet,
  linesWithEnteredPoints,
  sheetSideSpreadLabel,
  sortBowlSheetByDate,
  sortBowlSheetByWorkbook,
  spreadLabelsWithCompany,
  sortBowlSheetBySpread,
  linesFromRankedGames,
  matchupPickReady,
  type BowlSheetFile,
  type BowlSheetLine,
} from '../src/bowlSheet.ts'

const lastYearSheet = lastYearSheetData as BowlSheetFile

test('2025-26 admin sheet is 41 unique point values with A or H', () => {
  assert.equal(lastYearSheet.games.length, 41)
  assert.equal(lastYearSheet.pointMax, 41)
  const points = lastYearSheet.games.map((game) => game.submittedPoints)
  assert.deepEqual([...new Set(points)].sort((a, b) => a - b), points.slice().sort((a, b) => a - b))
  assert.deepEqual([...duplicatePointValues(points)], [])
  assert.ok(lastYearSheet.games.every((game) => game.submittedPoints >= 1 && game.submittedPoints <= 41))
  const picks = new Set(lastYearSheet.games.map((game) => game.submittedPick))
  assert.ok(picks.has('A') && picks.has('H'))
  const tba = lastYearSheet.games.filter((game) =>
    isTbaMatchup(game.away, game.home),
  )
  assert.deepEqual(
    tba.map((game) => [game.bowlName, game.submittedPick, game.submittedPoints]),
    [
      ['Fiesta Bowl', null, 2],
      ['Peach Bowl', null, 3],
      ['CFP National Championship', null, 1],
    ],
  )
})

test('DK sort breaks a shared spread by the favorite price', () => {
  const line = (
    name: string,
    spread: number | null,
    favoriteOdds: number | null,
  ) =>
    ({
      key: name,
      bowlName: name,
      spread,
      favoriteOdds,
    }) as BowlSheetLine
  const lines = [
    line('soft', -7, -105),
    line('firm', 7, -120),
    line('unpriced', -7, null),
    line('bigger', -13.5, -110),
    line('blank', null, null),
  ]
  assert.deepEqual(
    sortBowlSheetBySpread(lines, 'high').map((row) => row.bowlName),
    ['bigger', 'firm', 'soft', 'unpriced', 'blank'],
  )
  assert.deepEqual(
    sortBowlSheetBySpread(lines, 'low').map((row) => row.bowlName),
    ['unpriced', 'soft', 'firm', 'bigger', 'blank'],
  )
})

test('a spread price is company only when another game has that size', () => {
  const shared = spreadLabelsWithCompany([
    { spreadLabel: '7' },
    { spreadLabel: '7' },
    { spreadLabel: '13.5' },
    { spreadLabel: '—' },
    { spreadLabel: '—' },
  ])
  assert.deepEqual([...shared], ['7'])
})

test('picks TSV is only A/H and the point, with no header', () => {
  assert.equal(
    formatBowlPicksTsv([
      { pick: 'A', points: 48 },
      { pick: null, points: 1 },
      { pick: 'H', points: null },
    ]),
    'A\t48\n\t1\nH\t',
  )
})

test('sheet TSV matches the admin workbook columns', () => {
  const lines = linesFromAdminSheet(lastYearSheet)
  const text = formatBowlSheetTsv(lines)
  const [header, first, ...rest] = text.split('\n')
  assert.equal(header, BOWL_SHEET_HEADER.join('\t'))
  assert.equal(rest.length, 40)
  assert.match(first ?? '', /^Fri, Dec 19\tMyrtle Beach Bowl\t.*\tKennesaw State vs Western Michigan\tH\t17$/)
  assert.equal(lines[0]?.pick, 'H')
  assert.equal(lines[lines.length - 1]?.points, 1)
  assert.equal(lines[lines.length - 1]?.pick, null)
})

test('duplicate point values are the numbers the sheet would paint red', () => {
  assert.deepEqual([...duplicatePointValues([41, 2, 41, null, 2, 3])].sort(), [2, 41])
})

test('live ranking fills A/H and unique points in schedule order', () => {
  const games: BowlGame[] = [
    {
      id: 'later',
      providerEventId: null,
      bowlName: 'Peach Bowl',
      kickoff: '2027-01-09T00:00:00.000Z',
      away: emptyBowlSide('TBA'),
      home: emptyBowlSide('TBA'),
      homeSpread: null,
      spreadUpdatedAt: null,
    },
    {
      id: 'lock',
      providerEventId: null,
      bowlName: 'Orange Bowl',
      kickoff: '2026-12-19T17:00:00.000Z',
      away: emptyBowlSide('Dog'),
      home: emptyBowlSide('Favorite'),
      homeSpread: -14.5,
      spreadUpdatedAt: null,
    },
    {
      id: 'road',
      providerEventId: null,
      bowlName: 'Cotton Bowl',
      kickoff: '2026-12-20T20:00:00.000Z',
      away: emptyBowlSide('Road Fav'),
      home: emptyBowlSide('Home Dog'),
      homeSpread: 7,
      spreadUpdatedAt: null,
    },
  ]
  const ranked = rankBowlConfidence(games)
  const sheet = linesFromRankedGames(games, ranked, 'sheet')
  assert.deepEqual(
    sheet.map((line) => [line.bowlName, line.pick, line.points]),
    [
      ['Orange Bowl', 'H', 3],
      ['Cotton Bowl', 'A', 2],
      ['Peach Bowl', null, 1],
    ],
  )
  const byPoints = linesFromRankedGames(games, ranked, 'confidence')
  assert.equal(byPoints[0]?.points, 3)
  assert.equal(byPoints[0]?.pick, 'H')
})

const sheet2026 = sheet2026Data as BowlSheetFile
const book = bowlPickemData as BowlPickemFile

test('2026-27 admin sheet is 48 blank rows in workbook order', () => {
  assert.equal(sheet2026.games.length, 48)
  assert.equal(sheet2026.pointMax, 48)
  assert.equal(sheet2026.games[0]?.bowlName, 'Celebration Bowl')
  assert.equal(sheet2026.games[0]?.date, '2026-12-12')
  assert.equal(sheet2026.games[0]?.away, 'South Carolina State')
  assert.equal(sheet2026.games[0]?.home, 'Prairie View A&M')
  assert.ok(sheet2026.games.every((game) => game.submittedPick == null))
  assert.ok(sheet2026.games.every((game) => game.submittedPoints == null))
  const fiesta = sheet2026.games.find((game) => game.bowlName.includes('Fiesta'))
  assert.equal(fiesta?.away, 'Utah')
  assert.equal(fiesta?.home, 'Miami (FL)')
  assert.equal(matchupPickReady(fiesta?.away ?? '', fiesta?.home ?? ''), true)
  assert.equal(
    sheet2026.games.find((game) => game.bowlName.includes('Cotton'))?.home,
    'Iowa',
  )
  assert.equal(
    sheet2026.games.find((game) => game.bowlName.includes('Rose'))?.home,
    'Texas',
  )
  assert.equal(
    sheet2026.games.find((game) => game.bowlName.includes('Peach'))?.home,
    'BYU',
  )
  const title = sheet2026.games.at(-1)
  assert.equal(title?.bowlName, 'College Football Playoff National Championship Game')
  assert.equal(title?.away, 'Orange Bowl winner')
  assert.equal(title?.home, 'Sugar Bowl winner')
  assert.equal(matchupPickReady(title?.away ?? '', title?.home ?? ''), false)
  assert.equal(matchupPickReady('Boise State', 'Texas'), true)
  assert.equal(sheetSideSpreadLabel(-1.5, 'H', 'BYU'), 'BYU -1.5')
  assert.equal(sheetSideSpreadLabel(-1.5, 'A', 'Indiana'), 'Indiana +1.5')
  assert.equal(sheetSideSpreadLabel(0, 'A', 'Indiana'), 'Indiana PK')
})

test('the locked first-round path names the quarterfinal matchups', () => {
  const sheet = rankedSheet({
    'advance:sheet-2026-7': 'Indiana',
    'advance:sheet-2026-8': 'Tennessee',
    'advance:sheet-2026-9': 'Texas',
    'advance:sheet-2026-10': 'Miami (FL)',
  })
  const printed = (name: string) => {
    const line = sheet.find((row) => row.bowlName.includes(name))
    return `${line?.away} vs ${line?.home}`
  }
  const projection = (name: string) =>
    sheet.find((line) => line.bowlName.includes(name))?.projection
  assert.equal(printed('Fiesta'), 'Utah vs Miami (FL)')
  assert.equal(printed('Cotton'), 'Notre Dame vs Iowa')
  assert.equal(printed('Rose'), 'Wake Forest vs Texas')
  assert.equal(printed('Peach'), 'Georgia vs BYU')
  assert.equal(projection('Fiesta'), null)
  assert.equal(projection('Cotton'), null)
  assert.equal(projection('Rose'), null)
  assert.equal(projection('Peach'), null)
})

test('quarterfinal winners name the semifinals', () => {
  const sheet = rankedSheet({
    'advance:sheet-2026-7': 'Indiana',
    'advance:sheet-2026-8': 'Tennessee',
    'advance:sheet-2026-9': 'Texas',
    'advance:sheet-2026-10': 'Miami (FL)',
    'advance:sheet-2026-34': 'Miami (FL)',
    'advance:sheet-2026-39': 'Notre Dame',
    'advance:sheet-2026-40': 'Texas',
    'advance:sheet-2026-41': 'Georgia',
  })
  const projection = (name: string) =>
    sheet.find((line) => line.bowlName.includes(name))?.projection
  assert.equal(projection('Orange'), 'Texas vs Georgia')
  assert.equal(projection('Sugar'), 'Notre Dame vs Miami (FL)')
  assert.equal(sheet.at(-1)?.projection, null)
})

test('semifinal winners name the championship', () => {
  const sheet = rankedSheet({
    'advance:sheet-2026-7': 'Indiana',
    'advance:sheet-2026-8': 'Tennessee',
    'advance:sheet-2026-9': 'Texas',
    'advance:sheet-2026-10': 'Miami (FL)',
    'advance:sheet-2026-34': 'Miami (FL)',
    'advance:sheet-2026-39': 'Notre Dame',
    'advance:sheet-2026-40': 'Texas',
    'advance:sheet-2026-41': 'Georgia',
    'advance:sheet-2026-46': 'Georgia',
    'advance:sheet-2026-47': 'Notre Dame',
    'advance:sheet-2026-48': 'Georgia',
  })
  const title = sheet.find((line) => line.bowlName.includes('National'))
  assert.equal(title?.projection, 'Georgia vs Notre Dame')
  assert.equal(title?.openPick, true)
  assert.equal(title?.pick, null)
})

function rankedSheet(guesses: BowlGuesses) {
  const games = bowlGamesFromAdminSheet(sheet2026)
  const resolved = resolveBowlGames(games, guesses, pairLinesFromGames(book.games))
  return linesFromOfficialSheet(sheet2026, rankBowlSheetCard(resolved), 'sheet', guesses)
}

test('2026 sheet joins DraftKings onto Dave’s left/right sides and leaves open CFP picks blank', () => {
  const sheet = rankedSheet({})
  assert.equal(sheet.length, 48)
  const points = sheet.map((line) => line.points)
  assert.deepEqual(
    [...points].sort((left, right) => (left ?? 0) - (right ?? 0)),
    Array.from({ length: 48 }, (_, index) => index + 1),
  )
  assert.deepEqual([...duplicatePointValues(points)], [])
  assert.equal(sheet.find((line) => line.bowlName.includes('National'))?.points, 1)
  assert.equal(sheet.find((line) => line.bowlName.includes('Sugar'))?.points, 2)
  assert.equal(sheet.find((line) => line.bowlName.includes('Orange'))?.points, 3)
  assert.deepEqual(
    sheet
      .filter((line) => line.bowlName.includes('Quarterfinal'))
      .map((line) => line.points)
      .sort((left, right) => (left ?? 0) - (right ?? 0)),
    [4, 16, 40, 47],
  )
  const lockedPoints = sheet
    .filter((line) => !/Quarterfinal|Semifinal|National/.test(line.bowlName))
    .map((line) => line.points ?? 0)
  assert.equal(Math.min(...lockedPoints), 5)
  assert.equal(Math.max(...lockedPoints), 48)

  const celebration = sheet.find((line) => line.bowlName === 'Celebration Bowl')
  assert.equal(celebration?.spreadLabel, '7')
  assert.equal(celebration?.pick, 'A')
  const workbookOrder = sortBowlSheetByWorkbook(sheet)
  const picks = formatBowlPicksTsv(workbookOrder).split('\n')
  assert.equal(picks.length, 48)
  assert.equal(picks[0], `A\t${celebration?.points}`)
  assert.equal(picks.at(-1), `\t${sheet.at(-1)?.points}`)
  const salute = sheet.find((line) => line.bowlName === 'Salute to Veterans Bowl')
  assert.equal(salute?.spreadLabel, '3.5')

  const gasparilla = sheet.find((line) => line.bowlName === 'Gasparilla Bowl')
  assert.equal(gasparilla?.away, 'Alabama')
  assert.equal(gasparilla?.home, 'Cincinnati')
  assert.equal(gasparilla?.pick, 'A')
  assert.equal(gasparilla?.spreadLabel, '14')
  assert.ok(
    sheet
      .filter((line) => line.spread != null)
      .every((line) => line.spreadLabel === 'PK' || /^\d+(\.\d)?$/.test(line.spreadLabel)),
  )

  const firstRound = sheet.find(
    (line) => line.away === 'Texas Tech' && line.home === 'Miami (FL)',
  )
  assert.equal(firstRound?.pick, 'H')
  assert.equal(firstRound?.openPick, false)

  const indiana = sheet.find((line) => line.away === 'Indiana' && line.home === 'BYU')
  assert.equal(indiana?.pick, 'H')
  const indianaQuestion = cfpAdvanceQuestions(
    bowlGamesFromAdminSheet(sheet2026),
    resolveBowlGames(bowlGamesFromAdminSheet(sheet2026), {}, []),
  ).find((question) => question.options?.[0] === 'Indiana')
  assert.ok(indianaQuestion)
  const indianaPicked = rankedSheet({ [indianaQuestion!.key]: 'Indiana' })
  const byuPicked = rankedSheet({ [indianaQuestion!.key]: 'BYU' })
  const indianaRow = (rows: ReturnType<typeof rankedSheet>) =>
    rows.find((line) => line.away === 'Indiana' && line.home === 'BYU')
  assert.equal(indianaRow(indianaPicked)?.pick, 'A')
  assert.equal(indianaRow(byuPicked)?.pick, 'H')
  assert.equal(indianaRow(indianaPicked)?.spreadLabel, indiana?.spreadLabel)
  assert.equal(indianaRow(byuPicked)?.spreadLabel, indiana?.spreadLabel)

  const fiesta = sheet.find((line) => line.bowlName.includes('Fiesta'))
  assert.equal(fiesta?.away, 'Utah')
  assert.equal(fiesta?.home, 'Miami (FL)')
  assert.equal(fiesta?.pick, 'A')
  assert.equal(fiesta?.openPick, false)
  assert.equal(fiesta?.spreadLabel, '1.5')
  const title = sheet.at(-1)
  assert.equal(title?.openPick, true)
  assert.equal(title?.pick, null)
  assert.equal(title?.points, 1)
  assert.equal(sheet.filter((line) => line.openPick).length, 3)

  const copied = formatBowlSheetTsv(sheet)
  const fiestaLine = copied.split('\n').find((row) => row.includes('Miami (FL)') && row.includes('Fiesta'))
  assert.match(fiestaLine ?? '', /Miami \(FL\)\tA\t4$/)
  assert.equal(copied.split('\n')[0], BOWL_SHEET_HEADER.join('\t'))

  const byHigh = sortBowlSheetBySpread(sheet, 'high')
  const byLow = sortBowlSheetBySpread(sheet, 'low')
  const sizes = sheet
    .map((line) => line.spread)
    .filter((spread): spread is number => spread != null)
    .map((spread) => Math.abs(spread))
  assert.equal(byHigh[0]?.away, 'Boise State')
  assert.equal(byHigh[0]?.home, 'Texas')
  assert.equal(byHigh[0]?.spreadLabel, '18.5')
  assert.equal(byHigh[0]?.pick, 'H')
  assert.equal(byHigh[0]?.points, 48)
  assert.equal(Math.abs(byLow[0]?.spread ?? NaN), Math.min(...sizes))
  assert.equal(byHigh.at(-1)?.spread, null)
  assert.ok((byLow[0]?.points ?? 0) < (byHigh[0]?.points ?? 0))
})

test('CFP rows join the ranking only after that path is picked', () => {
  const games = bowlGamesFromAdminSheet(sheet2026)
  const blank = resolveBowlGames(games, {}, pairLinesFromGames(book.games))
  const initial = cfpAdvanceQuestions(games, blank)
  assert.equal(initial.length, 11)
  assert.equal(initial.filter((question) => question.ready).length, 8)
  assert.ok(
    initial
      .filter((question) => question.bowlName.includes('Quarterfinal'))
      .every((question) => {
        const game = blank.find((row) => row.id === question.gameId)
        return typeof game?.homeSpread === 'number'
      }),
  )
  assert.equal(concreteBowlGames(blank).length, 45)
  const fiesta = blank.find((game) => game.bowlName?.includes('Fiesta'))
  assert.equal(fiesta?.home.name, 'Miami (FL)')

  const throughQuarters: BowlGuesses = {}
  for (const question of initial) {
    if (!question.ready || !question.options) continue
    throughQuarters[question.key] = question.options[0]
  }
  const afterQuarters = resolveBowlGames(games, throughQuarters, [])
  const semis = cfpAdvanceQuestions(games, afterQuarters)
  assert.equal(semis.filter((question) => question.ready).length, 10)
  const orange = afterQuarters.find((game) => game.bowlName?.includes('Orange'))
  assert.equal(orange?.away.name.includes('winner'), false)
  assert.equal(orange?.home.name.includes('winner'), false)
  assert.equal(
    afterQuarters.find((game) => game.bowlName?.includes('National'))?.away.name,
    'Orange Bowl winner',
  )

  const throughSemis = { ...throughQuarters }
  for (const question of semis) {
    if (!question.ready || !question.options || throughSemis[question.key]) continue
    throughSemis[advanceKey(question.gameId)] = question.options[0]
  }
  const afterSemis = resolveBowlGames(games, throughSemis, [])
  const titleQuestion = cfpAdvanceQuestions(games, afterSemis).find((question) =>
    question.bowlName.includes('National'),
  )
  assert.equal(titleQuestion?.ready, true)
  assert.equal(concreteBowlGames(afterSemis).length, 48)
})

test('2026 first-round sites are the host school home fields', () => {
  const lines = linesFromAdminSheet(sheet2026).filter((line) =>
    line.bowlName.includes('First Round'),
  )
  assert.deepEqual(
    lines.map((line) => [line.home, line.location]),
    [
      ['BYU', 'LaVell Edwards Stadium in Provo, Utah'],
      ['Tennessee', 'Neyland Stadium in Knoxville, Tenn.'],
      ['Texas', 'Darrell K Royal-Texas Memorial Stadium in Austin, Texas'],
      ['Miami (FL)', 'Hard Rock Stadium in Miami Gardens, Fla.'],
    ],
  )
})

test('entered points replace the card and leave the other games blank', () => {
  const lines = linesFromAdminSheet(sheet2026)
  const first = lines[0]
  const second = lines[1]
  assert.ok(first && second)
  const entered = linesWithEnteredPoints(lines, { [first.key]: 12 })
  assert.equal(entered[0]?.points, 12)
  assert.equal(entered[1]?.points, null)
  const duplicated = linesWithEnteredPoints(lines, {
    [first.key]: 12,
    [second.key]: 12,
  })
  assert.equal(duplicated[0]?.duplicate, true)
  assert.equal(duplicated[1]?.duplicate, true)
})

test('date sort is chronological, earliest kickoff first', () => {
  const lines = linesFromAdminSheet(sheet2026)
  const early = sortBowlSheetByDate(lines, 'early')
  const late = sortBowlSheetByDate(lines, 'late')
  assert.equal(early[0]?.bowlName, 'Celebration Bowl')
  assert.equal(late[0]?.bowlName, 'College Football Playoff National Championship Game')
  const fenway = early.findIndex((line) => line.bowlName === 'Fenway Bowl')
  const ventures = early.findIndex((line) => line.bowlName === '68 Ventures Bowl')
  assert.ok(fenway >= 0 && ventures > fenway)
})

test('shared spreads rank the more expensive favorite, then the earlier kickoff', () => {
  assert.equal(sheetKickoff('2026-12-26', '2 p.m.'), '2026-12-26T14:00:00.000Z')
  assert.equal(sheetKickoff('2026-12-26', '5:30 p.m.'), '2026-12-26T17:30:00.000Z')
  assert.equal(sheetKickoff('2025-12-20', '12pm'), '2025-12-20T12:00:00.000Z')
  assert.equal(sheetKickoff('2025-12-19', '11 a.m. ESPN'), '2025-12-19T11:00:00.000Z')
  assert.equal(sheetKickoff('2026-12-26', 'TBA'), '2026-12-26T23:59:00.000Z')
  assert.equal(sheetKickoffInstant('2026-12-18', '2:30 p.m.'), '2026-12-18T19:30:00.000Z')
  assert.equal(sheetKickoffInstant('2026-12-18', '11 a.m.'), '2026-12-18T16:00:00.000Z')
  assert.equal(sheetKickoffInstant('2026-12-18', '8 p.m.'), '2026-12-19T01:00:00.000Z')
  assert.equal(sheetKickoffInstant('2026-12-18', 'TBA'), null)

  const games = bowlGamesFromAdminSheet(sheet2026)
  const lines = pairLinesFromGames(book.games)
  const ranked = rankBowlConfidence(resolveBowlGames(games, {}, lines))
  const sheet = linesFromOfficialSheet(sheet2026, ranked, 'confidence')
  const groups = new Map<string, typeof sheet>()
  for (const line of sheet) {
    if (line.spreadLabel === '—') continue
    const group = groups.get(line.spreadLabel) ?? []
    group.push(line)
    groups.set(line.spreadLabel, group)
  }
  const tied = [...groups.values()].filter((group) => group.length >= 2)
  assert.ok(tied.length > 0)
  for (const group of tied) {
    const ordered = [...group].sort((left, right) => (right.points ?? 0) - (left.points ?? 0))
    for (let index = 1; index < ordered.length; index += 1) {
      const higher = ordered[index - 1]!
      const lower = ordered[index]!
      if (
        typeof higher.favoriteOdds === 'number' &&
        typeof lower.favoriteOdds === 'number' &&
        higher.favoriteOdds !== lower.favoriteOdds
      ) {
        assert.ok(higher.favoriteOdds < lower.favoriteOdds)
        continue
      }
      if (higher.favoriteOdds == null) assert.equal(lower.favoriteOdds, null)
      if (higher.kickoff && lower.kickoff && higher.kickoff !== lower.kickoff) {
        assert.ok(higher.kickoff < lower.kickoff)
      }
    }
  }
})

test('the postponed Rose Bowl is printed on Saturday afternoon', () => {
  const rose = sheet2026.games.find((game) => game.sheetRow === 40)
  assert.equal(rose?.date, '2027-01-02')
  assert.equal(rose?.dateLabel, 'Sat, Jan 2')
  assert.equal(rose?.timeLabel, '4 p.m.')
  const bookGame = book.games.find(
    (game) => game.away.name === 'Texas' && game.home.name === 'Wake Forest',
  )
  assert.equal(bookGame?.kickoff, '2027-01-02T21:00Z')

  const ranked = rankBowlSheetCard(
    resolveBowlGames(
      bowlGamesFromAdminSheet(sheet2026),
      {},
      pairLinesFromGames(book.games),
    ),
  )
  const lines = linesFromOfficialSheet(sheet2026, ranked, 'sheet')
  const dateNames = sortBowlSheetByDate(lines, 'early').map((line) => line.bowlName)
  const roseIndex = dateNames.findIndex((name) => name.includes('Rose Bowl'))
  assert.equal(dateNames[roseIndex - 1], 'First Responder Bowl')
  assert.equal(dateNames[roseIndex + 1], 'Arizona Bowl')

  const workbookOrder = sortBowlSheetByWorkbook(lines)
  assert.equal(workbookOrder[39]?.bowlName.includes('Rose Bowl'), true)
  assert.equal(workbookOrder[40]?.bowlName.includes('Peach'), true)
  const pasted = formatBowlPicksTsv(workbookOrder).split('\n')
  assert.equal(pasted[39], `${workbookOrder[39]?.pick}\t${workbookOrder[39]?.points}`)
  assert.notEqual(
    formatBowlPicksTsv(sortBowlSheetByDate(lines, 'early')).split('\n')[39],
    pasted[39],
  )
})
