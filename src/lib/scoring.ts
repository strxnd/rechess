import { makeSquare, opposite } from 'chessops/util'
import { chessgroundDests } from 'chessops/compat'
import type { Color } from 'chessops/types'
import { atPly, material, moveFor, position, winningSide } from './chess'
import { explain, isOffer } from './coach'
import {
  badGrades,
  grades,
  phaseNames,
  sides,
  type Game,
  type Grade,
  type Line,
  type Evaluation,
  type Mark,
  type Mode,
  type Review,
  type Study,
  type Summary,
  type RecordGame,
  type Settings,
} from './model'

export const algorithm = 2
export const mean = (list: number[]) =>
  list.length ? list.reduce((sum, n) => sum + n, 0) / list.length : 0
export const round = (n: number) => Math.round(n * 10) / 10
export function expected(line: Line, side: Color = 'white') {
  // Blend the engine's self-play model with a gentler human win curve.
  const human = 1 / (1 + Math.exp(-0.00368208 * line.cp))
  const sf = line.wdl ? (line.wdl[0] + 0.5 * line.wdl[1]) / 1000 : human
  const white = line.mate !== undefined ? (line.cp > 0 ? 1 : 0) : 0.65 * human + 0.35 * sf
  return side === 'white' ? white : 1 - white
}
export function moveAccuracy(loss: number) {
  return round(Math.max(0, 103.1668 * Math.exp(-4.354 * loss) - 3.1668))
}
export function quality(loss: number, top: boolean): Grade {
  if (top) return 'Best'
  if (loss < 0.02) return 'Excellent'
  if (loss < 0.05) return 'Good'
  if (loss < 0.1) return 'Inaccuracy'
  if (loss < 0.2) return 'Mistake'
  return 'Blunder'
}
export function signed(line: Line, side: Color = 'white') {
  const sign = side === 'white' ? 1 : -1
  if (line.mate === 0) return 'Mate'
  if (line.mate !== undefined) return (sign * line.cp < 0 ? '−' : '') + 'M' + Math.abs(line.mate)
  return (line.cp * sign > 0 ? '+' : '') + ((sign * line.cp) / 100).toFixed(2).replace('-', '−')
}
export function lossAt(best: Line, after: Line, side: Color, uci: string) {
  if (best.pv[0] === uci) return 0
  return Math.max(0, expected(best, side) - expected(after, side))
}
export function gradeMove(game: Game, index: number, positions: Evaluation[], prior?: Mark) {
  const step = game.moves[index]
  const before = position(atPly(game, index)),
    after = position(step.fen)
  const move = moveFor(before, step.uci)!
  const [best, next] = positions[index].lines
  const response = positions[index + 1].lines[0]
  const side = step.side
  const top = best.pv[0] === step.uci
  const loss = lossAt(best, response, side, step.uci)
  const difference = next ? expected(best, side) - expected(next, side) : 0
  const bestScore = expected(best, side)
  const board = after.board
  const endgame =
    board.occupied.size() <= 8 ||
    (board.queen.size() === 0 && board.rook.size() * 2 + board.knight.size() + board.bishop.size() <= 6)
  const phase: Mark['phase'] =
    endgame || prior?.phase === 'Endgame'
      ? 'Endgame'
      : index < Math.max(game.lastBook, 16) && after.fullmoves <= 25
        ? 'Opening'
        : 'Middlegame'
  let grade = quality(loss, top)
  const book = index < game.lastBook
  const missed =
    prior && prior.loss >= 0.1 && loss >= 0.1 && bestScore > 0.68 && expected(response, side) < 0.61
  if (book && loss < 0.1 && !after.isCheckmate()) grade = 'Book'
  else if (missed) grade = 'Miss'
  else if (
    loss < 0.02 &&
    bestScore >= 0.45 &&
    (material(before, side) < 4 || best.mate !== undefined) &&
    isOffer(before, move, after) &&
    !after.isCheckmate()
  )
    grade = 'Brilliant'
  else if (
    top &&
    difference >= 0.105 &&
    bestScore >= 0.34 &&
    !after.isCheckmate() &&
    material(before, side) < 7
  )
    grade = 'Great'
  const capture = game.moves[index + 1]?.uci
  const follow = positions[index + 2]?.lines[0].pv[0]
  const target = makeSquare(move.to)
  const accepted =
    capture?.slice(2, 4) === target && follow ? [capture, follow] : response.pv.slice(0, 2)
  const info = explain(before, step, grade, phase, best, response, game.opening, accepted)
  if (
    !info.skill &&
    step.spent !== undefined &&
    step.spent <= 3 &&
    step.clock !== undefined &&
    step.clock < 15 &&
    top
  )
    info.skill = 'Time management'
  const key =
    badGrades.includes(grade) ||
    grade === 'Great' ||
    grade === 'Brilliant' ||
    index === game.lastBook - 1 ||
    index === game.moves.length - 1 ||
    (!!prior && prior.phase !== phase)
  return { grade, phase, loss, accuracy: moveAccuracy(loss), key, ...info } satisfies Mark
}
export function buildReview(game: Game, positions: Evaluation[], mode: Mode) {
  if (!game.moves.length || positions.length !== game.moves.length + 1)
    throw new Error('Incomplete position analysis.')
  const marks: Mark[] = []
  for (let i = 0; i < game.moves.length; i++) marks.push(gradeMove(game, i, positions, marks[i - 1]))
  return {
    engine: positions[0].name,
    mode,
    version: algorithm,
    created: Date.now(),
    positions,
    moves: marks,
  } satisfies Review
}
export function gameAccuracy(marks: Mark[]) {
  if (!marks.length) return null
  const scores = marks.map((m) => m.accuracy)
  // A soft harmonic component gives substantial errors more influence than routine moves.
  const harmonic = scores.length / scores.reduce((s, a) => s + 1 / (a + 10), 0) - 10
  return round((harmonic + mean(scores)) / 2)
}
export function performance(game: Game, review: Review, side: Color) {
  const decisions = review.moves.filter((m, i) => game.moves[i].side === side && m.grade !== 'Book')
  if (decisions.length < 8 || !game[side].rating) return
  const quality = gameAccuracy(decisions) ?? 0
  const baseline = 60 + Math.min(32, game[side].rating / 75)
  const center = Math.max(100, Math.round((game[side].rating + (quality - baseline) * 14) / 50) * 50)
  const spread = 50 * Math.ceil(Math.max(150, 900 / Math.sqrt(decisions.length)) / 50)
  return Math.max(100, center - spread) + '–' + (center + spread)
}
export function reviewStats(game: Game, review: Review, study: Study) {
  const color = study.color ?? 'white'
  const by = (c: Color) => review.moves.filter((_, i) => game.moves[i].side === c)
  const count = (c: Color) =>
    Object.fromEntries(grades.map((g) => [g, by(c).filter((x) => x.grade === g).length]))
  const phases = (c: Color) =>
    Object.fromEntries(
      phaseNames.map((p) => [p, gameAccuracy(by(c).filter((m) => m.phase === p)) ?? undefined]),
    )
  const scores = review.positions.map((p) => expected(p.lines[0], color))
  const won = winningSide(game.result) === color
  const hadLead = Math.max(...scores.slice(0, -1)) > 0.8
  const behind = Math.min(...scores.slice(0, -1)) < 0.2
  const skills = [...new Set(study.visited)].flatMap((i) => {
    const m = review.moves[i - 1]
    return m?.skill && game.moves[i - 1]?.side === color ? [m.skill] : []
  })
  const losses = review.moves.flatMap((m, i) =>
    game.moves[i].side === color
      ? [
          m.loss
            ? Math.min(
                1000,
                Math.abs(review.positions[i].lines[0].cp - review.positions[i + 1].lines[0].cp),
              )
            : 0,
        ]
      : [],
  )
  return {
    accuracy: { white: gameAccuracy(by('white')), black: gameAccuracy(by('black')) },
    counts: { white: count('white'), black: count('black') },
    phases: { white: phases('white'), black: phases('black') },
    mode: review.mode,
    created: review.created,
    skills,
    hadLead,
    behind,
    converted: won && hadLead,
    recovered: behind && (won || game.result === '1/2-1/2'),
    timeTrouble: review.moves.filter(
      (m, i) =>
        game.moves[i].side === color &&
        badGrades.includes(m.grade) &&
        (game.moves[i].clock ?? 1000) <= 15,
    ).length,
    cpLoss: round(mean(losses)),
  }
}
export function summarize({ game, study, review }: RecordGame, added: number): Summary {
  const {
    id,
    source,
    link,
    archiveUrl,
    white,
    black,
    date,
    event,
    result,
    control,
    opening,
    eco,
    time,
  } = game
  return {
    id,
    source,
    link,
    archiveUrl,
    white,
    black,
    date,
    event,
    result,
    control,
    opening,
    eco,
    time,
    added,
    finalFen: atPly(game, game.moves.length),
    length: game.moves.length,
    favorite: study.favorite,
    collections: study.collections,
    color: study.color ?? 'white',
    finished: study.finished,
    ply: study.ply,
    stats: review ? reviewStats(game, review, study) : undefined,
  }
}
export function keyMoves(record: RecordGame, settings: Settings) {
  const { review, game, study } = record
  if (!review) return []
  const side = study.color ?? 'white'
  return review.moves.flatMap((m, i) => {
    const mine = game.moves[i].side === side
    if (settings.focus !== 'Both' && mine !== (settings.focus === 'My moves')) return []
    return settings.pause.includes(m.grade) ||
      i === game.lastBook - 1 ||
      i === game.moves.length - 1 ||
      m.phase !== review.moves[i + 1]?.phase
      ? [i + 1]
      : []
  })
}
export function feedback(game: Game, review: Review) {
  const winner = winningSide(game.result)
  const peak = review.moves.reduce((p, m, i) => (m.loss > review.moves[p].loss ? i : p), 0)
  const m = game.moves[peak]
  const lead = winner
    ? game[winner].name + ' won'
    : game.result === '1/2-1/2'
      ? 'The game ended in a draw'
      : 'The game is unfinished'
  if (review.moves[peak].loss < 0.05)
    return lead + '. Both players kept the position under control with no major swings.'
  return (
    lead +
    '. ' +
    game[m.side].name +
    '’s ' +
    m.num +
    (m.side === 'white' ? '. ' : '… ') +
    m.san +
    ' was the biggest swing, costing ' +
    Math.round(review.moves[peak].loss * 100) +
    ' percentage points of expected score.'
  )
}
export function bestHint(fen: string, uci: string, level: number) {
  const pos = position(fen),
    move = moveFor(pos, uci)
  if (!move) return 'Look for forcing moves.'
  const role = pos.board.getRole(move.from)
  return level === 1
    ? 'Look for a move with the ' + role + '.'
    : level === 2
      ? 'Look at the ' + role + ' on ' + makeSquare(move.from) + '.'
      : 'Play from ' + makeSquare(move.from) + ' to ' + makeSquare(move.to) + '.'
}
export function compareCandidate(fen: string, expectedBefore: Line, candidate: Line, uci: string) {
  const pos = position(fen)
  const loss = lossAt(expectedBefore, candidate, pos.turn, uci)
  const mate = expectedBefore.mate !== undefined && expected(expectedBefore, pos.turn) === 1
  return {
    loss,
    correct:
      expectedBefore.pv[0] === uci ||
      (loss < 0.025 && (!mate || (candidate.mate !== undefined && expected(candidate, pos.turn) === 1))),
  }
}
export function legalCount(fen: string) {
  const dests = chessgroundDests(position(fen))
  return [...dests.values()].reduce((n, d) => n + d.length, 0)
}
export function perspective(game: Game, side: Color) {
  return { player: game[side], opponent: game[opposite(side)], players: sides }
}
