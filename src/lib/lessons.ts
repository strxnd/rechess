import { type Skill } from './model'
import { atPly, lineMoves, readGames } from './chess'

export const drills: Record<
  Skill,
  { position: string; prompt: string; solution: string; hint: string; reason: string }
> = {
  Development: {
    position: '1. e4 e5 *',
    prompt: 'Develop a knight and attack the pawn on e5 with the same move.',
    solution: 'g1f3',
    hint: 'Look at the knight next to the king.',
    reason:
      'Nf3 attacks e5, controls d4 and clears a square for castling. The knight does three useful jobs with one move.',
  },
  'King safety': {
    position: '1.e4 e5 2.Nf3 Nc6 3.Bc4 Bc5 *',
    prompt: 'Get White’s king away from the center and bring a rook toward the middle.',
    solution: 'e1g1',
    hint: 'The bishop and knight have cleared the kingside.',
    reason:
      'Castling places the king behind three pawns on the kingside and moves the rook to f1. The king can castle only when the squares it crosses are safe.',
  },
  'Center control': {
    position: '1. d4 d5 *',
    prompt: 'Challenge d5 with a queenside pawn. Keep the pawn on d4.',
    solution: 'c2c4',
    hint: 'Which pawn could capture on d5 from the c-file?',
    reason:
      'The Queen’s Gambit challenges the center from the flank. If Black takes on c4, the pawn leaves d5, making it easier for White to play e4.',
  },
  Tactics: {
    position: 'r3k3/8/8/3N4/8/8/8/4K3 w - - 0 1',
    prompt: 'Use a knight fork to attack Black’s king and rook at once.',
    solution: 'd5c7',
    hint: 'Look for a checking square two files from both targets.',
    reason:
      'Nc7+ attacks e8 and a8. Black must answer the check, leaving the rook available on the next move.',
  },
  Defense: {
    position: '1.e4 e5 2.Qh5 Nc6 3.Bc4 *',
    prompt: 'Stop the mate threat on f7 with a pawn move that attacks White’s queen.',
    solution: 'g7g6',
    hint: 'Look between h5 and f7.',
    reason:
      'The pawn on g6 blocks the queen’s diagonal and attacks h5. The bishop alone cannot deliver mate on f7.',
  },
  Strategy: {
    position: '4k3/ppp2ppp/8/8/8/8/PPP2PPP/R5K1 w - - 0 1',
    prompt: 'Move the rook to the open d-file to control the entry square d7.',
    solution: 'a1d1',
    hint: 'There are no pawns on the d-file.',
    reason:
      'From d1 the rook controls every square to d8. Check the opponent’s defenses before entering the seventh rank.',
  },
  Endgames: {
    position: '8/1P6/8/8/8/3k4/8/4K3 w - - 0 1',
    prompt: 'Turn the passed pawn into the strongest possible piece.',
    solution: 'b7b8q',
    hint: 'Move the pawn to the last rank and choose a queen.',
    reason:
      'The queen can cut off the opposing king. Use your own king to help deliver mate, leaving Black a legal move until the final check.',
  },
  'Time management': {
    position: '1.e4 e5 2.Qh5 Nc6 3.Bc4 Nf6 *',
    prompt: 'Give yourself 15 seconds. Scan checks and captures to find mate in one.',
    solution: 'h5f7',
    hint: 'Where do the white queen and bishop attack the same pawn?',
    reason:
      'Qxf7# works because the bishop on c4 guards the queen. Under time pressure, scan forcing moves and then check your opponent’s best reply.',
  },
}
export function lessonPosition(skill: Skill) {
  const drill = drills[skill]
  const { game } = readGames(drill.position).games[0]
  const start = atPly(game, game.moves.length)
  return { start, answer: lineMoves(start, [drill.solution])[0] }
}
