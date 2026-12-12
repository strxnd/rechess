import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { INITIAL_FEN } from 'chessops/fen'
import { decode, parseInfo, endEval, modeLimit, shouldVerify } from '../../src/lib/engine'
import { atPly, exportPgn, lineMoves, readGames } from '../../src/lib/chess'
import {
  buildReview,
  compareCandidate,
  expected,
  gameAccuracy,
  keyMoves,
  lossAt,
  moveAccuracy,
  quality,
  reviewStats,
  signed,
} from '../../src/lib/scoring'
import {
  defaults,
  evaluationSchema,
  reviewSchema,
  type Line,
  type Evaluation,
  grades,
} from '../../src/lib/model'
import { makePuzzles, attempt } from '../../src/lib/training'
const line = (cp: number, ...pv: string[]): Line => ({ cp, pv, depth: 14, nodes: 34567, nps: 12345 })
const entry = (...lines: Line[]): Evaluation => ({ name: 'Fixture', best: lines[0].pv[0], lines })
const base = readGames(
  '[Event "Test miniature"]\n[White "Alice"]\n[Black "Bob"]\n[Result "1-0"]\n\n1. e4 e5 2. Nf3 d6 3. Bc4 Bg4 4. Nc3 g6 5. Nxe5 Bxd1 6. Bxf7+ Ke7 7. Nd5# 1-0',
).games[0]
const positions = z
  .array(evaluationSchema)
  .parse([
    entry(line(25, 'e2e4')),
    entry(line(20, 'e7e5')),
    entry(line(25, 'g1f3')),
    entry(line(35, 'd7d6')),
    entry(line(40, 'f1c4')),
    entry(line(45, 'c8g4')),
    entry(line(45, 'b1c3')),
    entry(line(45, 'g8f6', 'd2d3')),
    entry(line(450, 'f3e5', 'd6e5'), line(80, 'h2h3')),
    entry(line(200, 'd6e5', 'd1g4')),
    entry({ ...line(99998, 'c4f7', 'e8e7', 'c3d5'), mate: 2 }, line(-300, 'c3d1')),
    entry({ ...line(99999, 'e8e7', 'c3d5'), mate: 1 }),
    entry({ ...line(99999, 'c3d5'), mate: 1 }),
    endEval('white'),
  ])
const review = buildReview(base.game, positions, 'Deep')
const record = { ...base, review }
describe('engine data', () => {
  it('normalizes Black CP, mate and WDL into the White perspective', () => {
    const raw =
      'info depth 17 multipv 1 score cp 87 wdl 678 256 66 nodes 12098 nps 49001 time 130 pv e7e5 g1f3'
    const black = parseInfo(raw, false)!
    expect(black).toMatchObject({
      cp: -87,
      wdl: [66, 256, 678],
      nodes: 12098,
      nps: 49001,
      depth: 17,
      pv: ['e7e5', 'g1f3'],
    })
    expect(expected(black, 'black')).toBeCloseTo(expected(parseInfo(raw, true)!))
    const mate = parseInfo(raw.replace('cp 87', 'mate 3'), false)!
    expect(signed(mate)).toBe('−M3')
    expect(expected(mate, 'black')).toBe(1)
    expect(expected(endEval('draw').lines[0])).toBe(0.5)
    expect(expected(endEval('white').lines[0], 'black')).toBe(0)
  })
  it('rejects malformed PVs and truncates invalid continuations', () => {
    const raw = {
      engine: 'Stockfish',
      lines: ['info depth 10 score cp 32 pv e2e4 e7e5 a1a8', 'info score cp -5 pv b1b5'],
    }
    expect(decode(raw, INITIAL_FEN).lines.map((l) => l.pv)).toEqual([['e2e4', 'e7e5']])
    expect(() => decode({ ...raw, lines: [] }, INITIAL_FEN)).toThrow(/legal variation/)
    expect(modeLimit({ ...defaults, limit: 'depth', value: 21 }, 'Custom')).toEqual({
      limit: 'depth',
      value: 21,
    })
  })
  it('checks every displayed continuation of a reviewed game', () => {
    for (const [index, ev] of positions.entries())
      for (const l of ev.lines)
        expect(lineMoves(atPly(base.game, index), l.pv)).toHaveLength(l.pv.length)
    expect(shouldVerify(base.game, positions, 8)).toBe(true)
    expect(() => reviewSchema.parse(review)).not.toThrow()
    expect(() => buildReview(base.game, positions.slice(1), 'Standard')).toThrow(/Incomplete/)
  })
})
describe('scoring', () => {
  it('grades both colors by loss from their own perspective', () => {
    expect(lossAt(line(0, 'g1f3'), line(-300), 'white', 'a2a4')).toBeCloseTo(
      lossAt(line(0, 'g8f6'), line(300), 'black', 'a7a5'),
    )
    expect(lossAt(line(0, 'e2e4'), line(-50), 'white', 'e2e4')).toBe(0)
    expect(moveAccuracy(0)).toBe(100)
    expect(moveAccuracy(1)).toBe(0)
    expect(gameAccuracy([])).toBeNull()
  })
  it('exercises every grade including a missed immediate win', () => {
    const g = readGames('1. f3 e5 2. g4 Nc6 *').games[0].game
    const missed = buildReview(
      { ...g, lastBook: 0 },
      [
        entry(line(0, 'e2e4')),
        entry(line(-25, 'e7e5')),
        entry(line(0, 'g2g3')),
        entry({ ...line(-99999, 'd8h4'), mate: -1 }),
        entry(line(-10, 'g1h3')),
      ],
      'Standard',
    )
    expect(missed.moves[2].motif).toBe('Mate in one')
    expect(missed.moves[3].grade).toBe('Miss')
    const found = new Set([...review.moves, ...missed.moves].map((m) => m.grade))
    for (const loss of [0.01, 0.03, 0.085, 0.15, 0.5]) found.add(quality(loss, false))
    expect([...found].sort()).toEqual([...grades].sort())
  })
  it('recognizes a real sacrifice, a forced finish, key moves, and unique skills', () => {
    expect(review.moves[8].grade).toBe('Brilliant')
    expect(review.moves[10].grade).toBe('Great')
    expect(review.moves[12].motif).toBe('Checkmate')
    expect(keyMoves(record, defaults)).toContain(9)
    expect(keyMoves(record, { ...defaults, focus: 'Opponent' }).every((i) => !(i % 2))).toBe(true)
    const stats = reviewStats(base.game, review, { ...base.study, visited: [9] })
    expect(stats.skills.length).toBeGreaterThan(0)
    expect(stats.accuracy.white).toBeGreaterThan(80)
    expect(stats.accuracy.white).toBeLessThanOrEqual(100)
    expect(readGames(exportPgn(record)).games[0].game.moves).toHaveLength(13)
  })
  it('accepts equivalent alternatives but requires a forced win when a mate is available', () => {
    const best = line(33, 'e2e4')
    expect(compareCandidate(INITIAL_FEN, best, line(25), 'd2d4').correct).toBe(true)
    expect(compareCandidate(INITIAL_FEN, best, line(-250), 'a2a3').correct).toBe(false)
    expect(
      compareCandidate(INITIAL_FEN, { ...best, cp: 99998, mate: 2 }, line(2000), 'd2d4').correct,
    ).toBe(false)
  })
})
describe('practice schedule', () => {
  it('creates exercises only from decisions with a legal answer and revisits mistakes and hints earlier', () => {
    const puzzles = makePuzzles(record)
    expect(puzzles.length).toBeGreaterThan(0)
    const p = puzzles[0],
      now = 1234
    expect(review.positions[p.ply - 1].lines[0].pv.length).toBeGreaterThan(0)
    const correct = attempt(p, true, false, 4.1, now)
    expect(correct.streak).toBe(1)
    expect(correct.due - now).toBe(86400000)
    expect(attempt(correct, true, false, 5, now).due - now).toBe(3 * 86400000)
    expect(attempt(correct, true, true, 5, now).due - now).toBe(3600000)
    expect(attempt(correct, false, false, 5, now).due - now).toBe(600000)
    expect(p.attempts).toHaveLength(0)
  })
})
