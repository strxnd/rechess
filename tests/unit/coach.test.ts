import { describe, it, expect } from 'vitest'
import { INITIAL_FEN } from 'chessops/fen'
import {
  atPly,
  lineMoves,
  moveFor,
  readGames,
  position,
  threatPosition,
  lineStatus,
  variationGame,
} from '../../src/lib/chess'
import { explain, isOffer } from '../../src/lib/coach'
import { lessonPosition } from '../../src/lib/lessons'
import { skills } from '../../src/lib/model'
import { forSpeech } from '../../src/lib/notation'
import { opera } from '../../src/lib/example'

describe('coach', () => {
  it('every lesson has a legal answer and a playable starting position', () => {
    const answers = skills.map((skill) => {
      const { start, answer } = lessonPosition(skill)
      expect(position(start).isEnd()).toBe(false)
      expect(answer).toBeDefined()
      return answer.san
    })
    expect(answers).toEqual(['Nf3', 'O-O', 'c4', 'Nc7+', 'g6', 'Rd1', 'b8=Q', 'Qxf7#'])
  })
  it('explains concrete attacks, checkmate and development', () => {
    const cases = [
      ['r3k3/8/8/3N4/8/8/8/4K3 w - - 0 1', 'd5c7', 'Fork'],
      ['4k3/4n3/8/8/8/8/8/R5K1 w - - 0 1', 'a1e1', 'Pin'],
      ['4r3/4k3/8/8/8/8/8/R5K1 w - - 0 1', 'a1e1', 'Skewer'],
      ['4k3/8/8/8/8/8/4B3/4R1K1 w - - 0 1', 'e2c4', 'Discovered attack'],
      [INITIAL_FEN, 'g1f3', 'Development'],
      [lessonPosition('Time management').start, 'h5f7', 'Checkmate'],
      [lessonPosition('King safety').start, 'e1g1', 'Castling'],
      ['7k/8/8/3pP3/8/8/8/4K3 w - d6 0 25', 'e5d6', 'En passant'],
    ]
    for (const [start, uci, motif] of cases) {
      const before = position(start)
      const played = lineMoves(start, [uci])[0]
      const line = { cp: 45, nps: 0, depth: 1, nodes: 5, pv: [uci] }
      const mark = explain(before, played, 'Best', 'Opening', line, { ...line, pv: [] }, '')
      expect(mark.motif, uci).toEqual(motif)
    }
  })
  it('does not mistake an equal exchange for a material offer', () => {
    const before = position('4k3/8/2p5/3n4/8/2N5/8/6K1 w - - 0 1')
    const move = moveFor(before, 'c3d5')!
    const after = before.clone()
    after.play(move)
    expect(isOffer(before, move, after)).toBe(false)
  })
  it('does not offer a hypothetical pass in check and clears en passant', () => {
    expect(threatPosition('4k3/8/8/8/8/8/4r3/4K3 w - - 0 1')).toBeUndefined()
    expect(threatPosition('7k/8/8/3pP3/8/8/8/4K3 w - d6 0 25')).toBe('7k/8/8/3pP3/8/8/8/4K3 b - - 1 25')
  })
  it('turns chess notation into speech without changing the display', () => {
    expect(forSpeech('Try Nxb5, then Bxb5+.')).toBe('Try knight takes B 5, then bishop takes B 5 check.')
    expect(forSpeech('O-O-O and Qh4#')).toBe('castles queenside and queen to H 4 checkmate')
  })
})

describe('reviewing a variation', () => {
  it('keeps the source separate and records mate or a claimable draw', () => {
    const source = readGames(opera).games[0]
    const branch = variationGame(source, ['f2f3', 'e7e5', 'g2g4', 'd8h4'])
    expect(branch.game.result).toBe('0-1')
    expect(branch.game.id).not.toBe(source.game.id)
    expect(source.game.moves).toHaveLength(33)
    const path = ['g1f3', 'g8f6', 'f3g1', 'f6g8']
    const repeat = variationGame(source, [...path, ...path])
    expect(repeat.game.result).toBe('1/2-1/2')
    expect(lineStatus(repeat.game.initial, repeat.game.moves)?.reason).toBe('threefold repetition')
    expect(lineStatus('7k/8/8/8/8/8/8/R4K2 w - - 100 59', [])?.reason).toBe('fifty-move rule')
  })
  it('preserves exact original game text and accepts both modern and legacy provider IDs', () => {
    const raw =
      '[Event "Test with notes"]\n[Site "https://lichess.org/game/1a2B3CdE"]\n\n1. e4    {my notes\n\ncontinue} e5  1-0'
    const first = readGames(raw, 'Lichess').games[0]
    expect(first.game.pgn).toBe(raw)
    expect(first.game.id).toBe('https://lichess.org/1a2B3CdE')
    const chess = readGames(
      '[Link "https://www.chess.com/game/live/ae441c1e-8b7f-11ed-b5e4-78ac4409ff3c"]\n\n1. e4 e5 1-0',
      'Chess.com',
      'https://www.chess.com/game/live/12345',
    ).games[0]
    expect(chess.game.id).toContain('ae441c1e-')
    expect(chess.game.archiveUrl).toContain('12345')
    expect(atPly(chess.game, 1)).toBe(atPly(first.game, 1))
  })
  it('reports truncated scores and ignores move-like text in comments', () => {
    for (const raw of [
      '1. e4 unknown *',
      '1. e4 {unfinished',
      '1. e4 (1. d4 d5 *',
      '1. e4 (1. e5) e5 *',
    ]) {
      expect(readGames(raw).games, raw).toHaveLength(0)
    }
    expect(readGames('1.e4 {1. d4?} c5 $1 ; d5!\n2.Nf3 *').games[0].game.moves).toHaveLength(3)
  })
})
