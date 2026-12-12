import { describe, expect, it } from 'vitest'
import { INITIAL_FEN } from 'chessops/fen'
import {
  atPly,
  bookMoves,
  clockText,
  exportPgn,
  extendLines,
  gameLink,
  lineMoves,
  moveLabel,
  newPosition,
  normalize,
  openingFor,
  pathAt,
  playerSide,
  position,
  readGames,
  terminal,
  timeClass,
} from '../../src/lib/chess'
const game = (text: string) => readGames(text).games[0].game
const miniature =
  '[Event "Test game"]\n[White "Alice"]\n[Black "Bob"]\n[Result "1-0"]\n\n1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0'

describe('PGN and positions', () => {
  it('normalizes castling and assigns the right ply from a black-to-move FEN', () => {
    const start = 'r3k2r/8/8/8/8/8/8/R3K2R b KQkq - 0 36'
    const record = game(`[SetUp "1"]\n[FEN "${start}"]\n\n36... O-O-O 37. O-O *`)
    expect(moveLabel(record.moves[0])).toBe('36… O-O-O')
    expect(pathAt(record, 2)).toEqual(['e8c8', 'e1g1'])
    expect(normalize(position(start), 'e8a8')).toBe('e8c8')
    expect(atPly(record, 2)).toMatch(/^2kr3r\/8\/8\/8\/8\/8\/8\/R4RK1 b - - 2 37$/)
  })
  it('supports underpromotion and en passant', () => {
    const steps = lineMoves('7k/P7/8/8/8/8/8/4K3 w - - 0 1', ['a7a8n'])
    expect(steps[0].san).toBe('a8=N')
    const ep = game('1.e4 a6 2.e5 d5 3.exd6 *')
    expect(ep.moves[4]).toMatchObject({ san: 'exd6', uci: 'e5d6' })
    expect(ep.moves[4].fen.split('/')[3]).toBe('8')
  })
  it('rejects illegal moves, broken positions, unsupported variants and unfinished online games', () => {
    for (const text of [
      '1.e4 e5 2.Bh6 *',
      '1.e4 e5 2.Ke3 *',
      '[Variant "Atomic"]\n\n1.e4 e5 *',
      '8/8/8/8/8/8/8/8 w - - 0 1',
      'garbage',
      '',
    ]) {
      expect(readGames(text).games, text).toHaveLength(0)
      expect(readGames(text).errors.length).toBeGreaterThan(0)
    }
    expect(readGames('1.e4 e5 *', 'Lichess').errors[0]).toMatch(/completed/)
  })
  it('preserves metadata, clocks and the elapsed-time tag', () => {
    const text =
      '[White "A. Player"]\n[Black "B"]\n[BlackElo "1801"]\n[TimeControl "180+2"]\n[UTCDate "2024.08.01"]\n[UTCTime "12:34:12"]\n\n1.e4 {[%clk 0:02:59]} e5 {[%clk 0:03:00]} 2.Nf3 {[%emt 0:00:07]} *'
    const g = game(text)
    expect(g.moves.map((m) => m.spent)).toEqual([3, 2, 7])
    expect(g.black.rating).toBe(1801)
    expect(g.time).toBe(Date.UTC(2024, 7, 1, 12, 34, 12))
    expect(timeClass(g.control)).toBe('Blitz')
    expect(clockText(3637)).toBe('1:00:37')
    expect(clockText(2)).toBe('0:02')
    expect(clockText()).toBe('')
  })
  it('survives multiple games, with one illegal move reported separately', () => {
    const parsed = readGames(miniature + '\n\n[Event "Bad"]\n\n1. e5 *\n\n[Event "Short"]\n\n1. e4 e5 *')
    expect(parsed.errors).toHaveLength(1)
    expect(parsed.games.map((g) => g.game.moves.length)).toEqual([7, 2])
    expect(parsed.games[0].game.id).toBe(game(miniature).id)
  })
  it('round-trips notes, board drawings, FEN and nested variations', () => {
    const record = readGames(
      '1.e4 {My plan [%cal Ge2e4] [%csl Rd5]} e5 (1...c5 2.Nf3 (2.Nc3 {Closed}) d6) 2.Nf3 *',
    ).games[0]
    expect(record.study.lines).toHaveLength(2)
    expect(record.study.annotations.e2e4).toHaveLength(2)
    expect(record.study.notes['e2e4 c7c5 b1c3']).toBe('Closed')
    const again = readGames(exportPgn(record)).games[0]
    expect(again.study.notes).toEqual(record.study.notes)
    expect(again.study.annotations).toEqual(record.study.annotations)
    expect(again.study.lines.map((l) => l.join(' ')).sort()).toEqual(
      record.study.lines.map((l) => l.join(' ')).sort(),
    )
    const fen = newPosition('7k/8/8/8/8/8/P7/4K3 w - - 0 5')
    fen.study.lines = [['a2a4', 'h8g8']]
    expect(game(exportPgn(fen)).moves[1].san).toBe('Kg8')
    expect(extendLines([['e2e4']], ['e2e4', 'e7e5'])).toEqual([['e2e4', 'e7e5']])
  })
  it('distinguishes checkmate, stalemate, insufficient material, and repetition', () => {
    expect(terminal(game(miniature), 7)).toBe('white')
    expect(terminal(game('1.f3 e5 2.g4 Qh4# 0-1'), 4)).toBe('black')
    expect(terminal(newPosition('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1').game, 0)).toBe('draw')
    expect(terminal(newPosition('7k/8/8/8/8/8/8/K7 w - - 0 1').game, 0)).toBe('draw')
    const repeated = game('1.Nf3 Nf6 2.Ng1 Ng8 3.Nf3 Nf6 4.Ng1 Ng8 1/2-1/2')
    expect(terminal(repeated, 4)).toBeUndefined()
    expect(terminal(repeated, 8)).toBe('draw')
  })
  it('recognizes named openings and book moves locally', () => {
    const g = game('1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6 *')
    expect(openingFor(atPly(g, 10))?.[1]).toMatch(/Najdorf/)
    expect(bookMoves(INITIAL_FEN)).toContain('e2e4')
    expect(g.eco).toMatch(/^B/)
  })
})
describe('identity', () => {
  it('normalizes public links and strips optional player secrets and fragments', () => {
    expect(
      gameLink(
        'https://www.chess.com/analysis/game/live/ae441c1e-8b7f-11ed-b5e4-78ac4409ff3c?tab=review',
      )?.link,
    ).toBe('https://www.chess.com/game/live/ae441c1e-8b7f-11ed-b5e4-78ac4409ff3c')
    expect(gameLink('chess.com/game/daily/ae441c1e-8b7f-11ed-b5e4-78ac4409ff3c')?.link).toBe(
      'https://www.chess.com/game/daily/ae441c1e-8b7f-11ed-b5e4-78ac4409ff3c',
    )
    expect(gameLink('https://lichess.org/a1B2C3D4wxyz/black#45')?.link).toBe(
      'https://lichess.org/a1B2C3D4',
    )
    expect(gameLink('https://www.chess.com/game/live/1234567')).toBeUndefined()
    expect(gameLink('https://lichess.org.example.com/a1B2C3D4')).toBeUndefined()
  })
  it('matches usernames case-insensitively within the correct provider', () => {
    const g = game('[Site "https://lichess.org/a1B2C3D4"]\n[Black "Player"]\n\n1.e4 e5 1-0')
    expect(playerSide(g, [{ source: 'Lichess', name: 'player' }])).toBe('black')
    expect(playerSide(g, [{ source: 'Chess.com', name: 'player' }])).toBe('white')
    expect(g.id).toBe('https://lichess.org/a1B2C3D4')
  })
})
