import { badGrades, type Puzzle, type RecordGame, type Skill } from './model'
import { legalCount } from './scoring'
import { atPly } from './chess'

export const lessons: Record<Skill, { name: string; goal: string }> = {
  Development: {
    name: 'Get pieces into play',
    goal: 'Bring a knight or bishop off its home rank before starting a second pawn advance on the wing.',
  },
  'King safety': {
    name: 'Find a safe home',
    goal: 'Look for the moves that clear a path to castle. Check the squares the king would cross.',
  },
  'Center control': {
    name: 'Fight for the center',
    goal: 'Count attacks and defenders on d4, e4, d5 and e5 before committing a central pawn.',
  },
  Tactics: {
    name: 'Look twice',
    goal: 'Before moving, look for checks, captures and attacks on two pieces. Calculate the strongest reply.',
  },
  Defense: {
    name: 'Meet the threat',
    goal: 'After every opponent move, name the new threat and the defender that keeps it in check.',
  },
  Strategy: {
    name: 'Improve a piece',
    goal: 'Identify your least useful piece. Find a better square and a safe route there.',
  },
  Endgames: {
    name: 'Convert an advantage',
    goal: 'Count the pawn race, then check whether a king move can change it.',
  },
  'Time management': {
    name: 'Keep a reserve',
    goal: 'Save time for critical positions. Practice a quick blunder check before playing an obvious move.',
  },
}
export function makePuzzles(record: RecordGame) {
  const { game, review } = record
  if (!review) return []
  return review.moves.flatMap((m, i) => {
    if (
      !badGrades.includes(m.grade) ||
      !review.positions[i].lines[0].pv[0] ||
      legalCount(atPly(game, i)) < 2
    )
      return []
    const ply = i + 1
    const puzzle: Puzzle = {
      id: game.id + '#' + ply,
      gameId: game.id,
      ply,
      grade: m.grade,
      theme: m.motif,
      side: game.moves[i].side,
      due: 0,
      streak: 0,
      attempts: [],
    }
    return [puzzle]
  })
}
export function attempt(
  puzzle: Puzzle,
  correct: boolean,
  hint: boolean,
  seconds: number,
  now = Date.now(),
): Puzzle {
  const streak = correct && !hint ? puzzle.streak + 1 : 0
  const delay = streak
    ? [1, 3, 7, 14, 30, 60][Math.min(streak, 6) - 1] * 86400000
    : correct
      ? 3600000
      : 600000
  return {
    ...puzzle,
    streak,
    due: now + delay,
    attempts: [...puzzle.attempts, { at: now, correct, hint, seconds: Math.round(seconds) }],
  }
}
