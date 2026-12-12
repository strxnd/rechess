import { attacks, between, kingAttacks } from 'chessops/attacks'
import { makeSquare, opposite, squareFile, squareRank } from 'chessops/util'
import { castlingSide, type Position } from 'chessops/chess'
import { makeSan } from 'chessops/san'
import type { Color, NormalMove, Piece, Square } from 'chessops/types'
import { lineMoves, material, moveFor, position, scoreValue, fenOf } from './chess'
import {
  badGrades,
  sideName,
  type HalfMove,
  type Line,
  type Mark,
  type Settings,
  type Skill,
} from './model'

function idea(motif: string, text: string, targets: Square[] = [], skill?: Skill) {
  return { motif, text, targets, skill }
}
function worth(piece: Piece) {
  return piece.role === 'king' ? 100 : scoreValue[piece.role]
}
function attacked(pos: Position, square: Square, by: Color) {
  return pos.kingAttackers(square, by, pos.board.occupied)
}
const sq = makeSquare
export function isOffer(before: Position, move: NormalMove, after: Position) {
  const piece = after.board.get(move.to)
  if (
    !piece ||
    worth(piece) < 3 ||
    piece.role === 'king' ||
    move.promotion ||
    castlingSide(before, move)
  )
    return false
  const captured = before.board.get(move.to)
  const gift = worth(piece) - (captured ? worth(captured) : 0)
  if (gift < 2) return false
  for (const attacker of attacked(after, move.to, after.turn)) {
    if (!after.isLegal({ from: attacker, to: move.to })) continue
    const reply = after.clone()
    reply.play({ from: attacker, to: move.to })
    const canRecapture = Array.from(attacked(reply, move.to, reply.turn)).some((from) =>
      reply.isLegal({ from, to: move.to }),
    )
    if (!canRecapture || gift - worth(after.board.get(attacker)!) >= 1) return true
  }
  return false
}
function lineTactic(after: Position, move: NormalMove, piece: Piece) {
  const b = after.board,
    side = piece.color,
    enemy = opposite(side)
  const hit = attacks(piece, move.to, b.occupied).intersect(b[enemy])
  const important = [...hit]
    .filter((t) => worth(b.get(t)!) >= 3)
    .sort((a, b2) => worth(b.get(b2)!) - worth(b.get(a)!))
  if (important.length > 1) {
    const [a, c] = important
    return idea(
      'Fork',
      `The ${piece.role} on ${sq(move.to)} attacks the ${b.getRole(a)} on ${sq(a)} and the ${b.getRole(c)} on ${sq(c)} at the same time.`,
      [a, c],
      'Tactics',
    )
  }
  if (['queen', 'bishop', 'rook'].includes(piece.role)) {
    for (const front of hit) {
      for (const back of attacks(piece, move.to, b.occupied.without(front))
        .intersect(b[enemy])
        .diff(hit)) {
        if (!between(move.to, back).has(front)) continue
        const a = b.get(front)!,
          z = b.get(back)!
        if (z.role === 'king' || worth(z) > worth(a)) {
          return idea(
            'Pin',
            `The ${piece.role} pins the ${a.role} on ${sq(front)} against the ${z.role} on ${sq(back)}. Moving off that line ${z.role === 'king' ? 'would expose the king to check' : 'would expose the more valuable piece'}.`,
            [front, back],
            'Tactics',
          )
        }
        if (worth(a) > worth(z) && worth(z) >= 3)
          return idea(
            'Skewer',
            `The ${piece.role} lines up the ${a.role} on ${sq(front)} with the ${z.role} behind it on ${sq(back)}. If the first piece moves, check the capture behind it.`,
            [front, back],
            'Tactics',
          )
      }
    }
  }
}
function discovered(before: Position, after: Position, move: NormalMove) {
  const enemy = after.turn
  for (const to of after.board[enemy]) {
    if (worth(after.board.get(to)!) < 3) continue
    const extra = attacked(after, to, before.turn)
      .diff(attacked(before, to, before.turn))
      .without(move.to)
    for (const from of extra)
      if (between(from, to).has(move.from)) {
        return idea(
          'Discovered attack',
          `Vacating ${sq(move.from)} opens a line from the ${after.board.getRole(from)} on ${sq(from)} to the ${after.board.getRole(to)} on ${sq(to)}.`,
          [from, to],
          'Tactics',
        )
      }
  }
}
function matingPattern(pos: Position) {
  const king = pos.board.kingOf(pos.turn)!
  const checkers = [...pos.ctx().checkers]
  const checker = pos.board.getRole(checkers[0])
  const rank = squareRank(king)
  const escape = kingAttacks(king)
  if (checker === 'knight' && escape.diff(pos.board[pos.turn]).isEmpty())
    return 'The knight gives smothered mate. The king is boxed in by its own pieces.'
  if (
    (checker === 'rook' || checker === 'queen') &&
    [0, 7].includes(rank) &&
    squareRank(checkers[0]) === rank
  ) {
    const next = [...escape].filter((s) => squareRank(s) !== rank)
    if (next.every((s) => pos.board[pos.turn].has(s)))
      return (
        'The ' +
        checker +
        ' controls the back rank and the king’s own pieces block every escape off that rank.'
      )
    return (
      'The ' +
      checker +
      ' covers the king’s rank. There is no safe square to run to and no way to block or capture it.'
    )
  }
  if (checker === 'queen' && escape.has(checkers[0])) {
    const guard = attacked(pos, checkers[0], opposite(pos.turn)).first()
    if (guard !== undefined)
      return (
        'The ' +
        pos.board.getRole(guard) +
        ' on ' +
        sq(guard) +
        ' protects the queen, so the king cannot take it or escape the check.'
      )
  }
  if (checkers.length > 1)
    return 'Two pieces give check at once. Only a king move could escape both attacks, and none is legal.'
  return 'The king is in check, and there is no legal way to escape, block or capture the checking piece.'
}
function sacrifice(step: HalfMove, after: Position, move: NormalMove, pv: string[]) {
  const role = after.board.getRole(move.to)
  const [take, answer] = lineMoves(step.fen, pv)
  if (take?.uci.slice(2, 4) !== sq(move.to) || !answer) return
  const first = 'If ' + sideName(after.turn) + ' takes the ' + role + ' with ' + take.san + ', '
  const end = position(answer.fen)
  const target = end.board.kingOf(after.turn)!
  const destination = answer.uci.slice(2, 4)
  const follow = moveFor(position(take.fen), answer.uci)!
  const attacking = end.board.getRole(follow.to)
  const opens =
    end.ctx().checkers.has(follow.to) && ['bishop', 'rook', 'queen'].includes(attacking ?? '')
  const phrase = opens ? ' checks along ' + destination + '–' + sq(target) : ' gives check'
  if (end.isCheckmate())
    return idea(
      'Sound sacrifice',
      first + answer.san + ' is checkmate. ' + matingPattern(end),
      [move.to, target],
      'Tactics',
    )
  if (end.isCheck())
    return idea(
      'Sound sacrifice',
      first +
        answer.san +
        phrase +
        '. The sacrifice gains time because ' +
        sideName(after.turn) +
        ' has to answer the check.',
      [move.to, target],
      'Tactics',
    )
  return idea(
    'Sound sacrifice',
    first +
      sideName(step.side) +
      ' can reply with ' +
      answer.san +
      '. The engine still favors this way of giving up material.',
    [move.to],
    'Tactics',
  )
}
function positional(
  before: Position,
  after: Position,
  move: NormalMove,
  step: HalfMove,
  phase: Mark['phase'],
) {
  const piece = after.board.get(move.to)!
  const to = sq(move.to),
    file = squareFile(move.to),
    rank = squareRank(move.to)
  const side = before.turn,
    enemy = after.turn
  const target = before.board.get(move.to)
  if (step.san.endsWith('#'))
    return idea(
      'Checkmate',
      step.san + ' ends the game. ' + matingPattern(after),
      [after.board.kingOf(enemy)!],
      'Tactics',
    )
  if (after.isStalemate())
    return idea(
      'Stalemate',
      `${sideName(enemy)} has no legal moves and is not in check. That makes the position a draw.`,
    )
  if (after.isInsufficientMaterial())
    return idea('Insufficient material', 'Neither side has enough material left to deliver checkmate.')
  if (castlingSide(before, move))
    return idea(
      'Castling',
      `Castling moves the king off the central files and brings the rook closer to the center in a single turn.`,
      [],
      'King safety',
    )
  if (move.promotion)
    return idea(
      'Promotion',
      `The pawn reaches ${to} and becomes a ${move.promotion}. Check which squares the new piece controls.`,
      [move.to],
      'Endgames',
    )
  const tactic = discovered(before, after, move) ?? lineTactic(after, move, piece)
  if (tactic) return tactic
  if (after.isCheck())
    return idea(
      'Check',
      `The ${piece.role} on ${to} checks the king. ${sideName(enemy)} has to answer the check before carrying out another plan.`,
      [after.board.kingOf(enemy)!],
      'Tactics',
    )
  if (before.isCheck())
    return idea(
      'Escaping check',
      `${step.san} gets the king out of check. Look at the attacking pieces again before continuing your plan.`,
      [],
      'Defense',
    )
  if (target) {
    const defended = attacked(after, move.to, enemy).nonEmpty()
    return idea(
      defended ? 'Capture' : 'Loose piece',
      `The ${piece.role} takes the ${target.role} on ${to}. ${defended ? 'The square is still attacked, so calculate the next exchange.' : 'No opposing piece attacks the capture square now.'}`,
      [move.to],
      defended ? undefined : 'Tactics',
    )
  }
  if (before.epSquare === move.to && piece.role === 'pawn')
    return idea(
      'En passant',
      'This special capture removes the pawn that just advanced two squares. The chance lasts only one turn.',
      [],
      'Tactics',
    )
  if (piece.role === 'pawn') {
    const own = [...after.board.pieces(side, 'pawn')]
    if (own.filter((p) => squareFile(p) === file).length > 1)
      return idea(
        'Doubled pawns',
        `There are now two pawns on the ${to[0]}-file. They cannot protect one another, so look for support from another file.`,
      )
    const passed = ![...after.board.pieces(enemy, 'pawn')].some(
      (p) =>
        Math.abs(squareFile(p) - file) <= 1 &&
        (side === 'white' ? squareRank(p) > rank : squareRank(p) < rank),
    )
    if (passed)
      return idea(
        'Passed pawn',
        `No enemy pawn on the same or neighboring files is ahead of the pawn on ${to}. Keep its promotion square in mind.`,
        [move.to],
        'Endgames',
      )
    if (!own.some((p) => Math.abs(file - squareFile(p)) === 1))
      return idea(
        'Isolated pawn',
        `The pawn on ${to} has no friendly pawns on neighboring files. A piece may need to defend it.`,
      )
    if (['d4', 'e4', 'd5', 'e5'].includes(to))
      return idea(
        'Center control',
        `The pawn occupies ${to} and controls ${[...attacks(piece, move.to, after.board.occupied)].map(sq).join(' and ')}. That shapes where the opposing pieces can go.`,
        [],
        'Center control',
      )
  }
  if (piece.role === 'rook' && rank === (side === 'white' ? 6 : 1))
    return idea(
      'Seventh rank',
      `The rook reaches ${to}, where it can attack pawns from the side and restrict the enemy king on the back rank.`,
      [move.to],
      'Strategy',
    )
  if (piece.role === 'rook' && ![...after.board.pawn].some((p) => squareFile(p) === file))
    return idea(
      'Open file',
      `There are no pawns left on the ${to[0]}-file. The rook on ${to} can use that file to pressure the other side of the board.`,
      [],
      'Strategy',
    )
  if (
    phase === 'Opening' &&
    ['knight', 'bishop'].includes(piece.role) &&
    [0, 7].includes(squareRank(move.from))
  )
    return idea(
      'Development',
      `The ${piece.role} leaves its starting rank and enters the game on ${to}. Look for the next piece that still needs development.`,
      [],
      'Development',
    )
  if (phase === 'Endgame' && piece.role === 'king')
    return idea(
      'King activity',
      `The king moves to ${to}. In an endgame, compare how many steps each king needs to reach the pawns.`,
      [],
      'Endgames',
    )
  if (attacked(before, move.from, enemy).nonEmpty() && attacked(after, move.to, enemy).isEmpty())
    return idea(
      'Defense',
      `The ${piece.role} leaves an attacked square on ${sq(move.from)}. No opposing piece attacks ${to} in the new position.`,
      [],
      'Defense',
    )
  const squares = attacks(piece, move.to, after.board.occupied)
  const underAttack = [...squares.intersect(after.board[side])].find(
    (s) =>
      after.board.getRole(s) !== 'king' &&
      attacked(after, s, enemy).nonEmpty() &&
      attacked(before, s, side).isEmpty(),
  )
  if (underAttack !== undefined)
    return idea(
      'Adding a defender',
      `The ${piece.role} now protects the attacked ${after.board.getRole(underAttack)} on ${sq(underAttack)}. It had no defender before this move.`,
      [underAttack],
      'Defense',
    )
  const enemyPieces = squares.intersect(after.board[enemy])
  if (enemyPieces.nonEmpty()) {
    const t = enemyPieces.first()!
    return idea(
      'Pressure',
      `The ${piece.role} on ${to} attacks the ${after.board.getRole(t)} on ${sq(t)}. Look for the opponent’s strongest way to respond.`,
      [t],
      'Strategy',
    )
  }
  const friend = squares.intersect(after.board[side]).without(after.board.kingOf(side)!).first()
  if (friend !== undefined)
    return idea(
      'Coordination',
      `From ${to}, the ${piece.role} supports the ${after.board.getRole(friend)} on ${sq(friend)}. Check which pieces would lose protection if it moved again.`,
      [friend],
      'Strategy',
    )
  return idea(
    'Piece activity',
    `The ${piece.role} moves to ${to}, where it controls ${squares.size()} squares. Check the opponent’s forcing moves before deciding what to play next.`,
  )
}

export function explain(
  before: Position,
  step: HalfMove,
  grade: Mark['grade'],
  phase: Mark['phase'],
  best: Line,
  response: Line,
  opening: string,
  accepted: string[] = [],
) {
  const move = moveFor(before, step.uci)!
  const after = position(step.fen)
  const chosen = positional(before, after, move, step, phase)
  const alternative = moveFor(before, best.pv[0] ?? '')
  const better = alternative ? makeSan(before, alternative) : ''
  const top = moveFor(after, response.pv[0] ?? '')
  const reply = top ? makeSan(after, top) : ''
  const positive = !badGrades.includes(grade)
  let found = chosen
  let detail = ''
  if (!positive && better) {
    const target = top ? after.board.get(top.to) : undefined
    const line = lineMoves(step.fen, response.pv.slice(0, 6))
    const gain = line.find(
      (s, i) => i % 2 === 0 && material(position(s.fen), after.turn) - material(before, after.turn) >= 3,
    )
    if (reply.endsWith('#'))
      found = idea(
        'Mate in one',
        `${step.san} allows ${reply}. The king cannot escape, block the check or capture the attacker.`,
        top ? [top.to] : [],
      )
    else if (
      response.mate !== undefined &&
      response.mate !== 0 &&
      response.mate > 0 === (after.turn === 'white')
    )
      found = idea(
        'Forced mate',
        `After ${step.san}, ${sideName(after.turn)} can force checkmate in ${Math.abs(response.mate)}. The line starts with ${reply}.`,
        top ? [top.to] : [],
      )
    else if (grade === 'Miss')
      found = idea(
        'Missed chance',
        `The opportunity was ${better}. Playing ${step.san} gives up most of the advantage from the previous move.`,
      )
    else if (target && top && target.color === before.turn) {
      const free = attacked(after, top.to, before.turn).isEmpty()
      const traded = before.board.get(move.to)
      if (top.to === move.to && traded && worth(traded) >= worth(target)) {
        found = idea(
          'Exchange',
          `The exchange on ${sq(top.to)} lets ${sideName(after.turn)} recapture with ${reply}. Compare the resulting position with ${better} before trading.`,
          [top.to],
        )
      } else
        found = idea(
          free ? 'Hanging piece' : 'Unfavorable exchange',
          `${sideName(after.turn)} can take the ${target.role} on ${sq(top.to)} with ${reply}. ${free ? 'There is no defender on that square.' : 'Follow the exchanges to see how the balance changes.'}`,
          [top.to],
        )
    } else if (top && reply) {
      const responsePos = after.clone()
      responsePos.play(top)
      const opponentIdea = lineTactic(responsePos, top, responsePos.board.get(top.to)!)
      if (opponentIdea)
        found = { ...opponentIdea, text: `${reply} exploits the move. ${opponentIdea.text}` }
      else if (gain)
        found = idea(
          'Material loss',
          `${reply} starts a line where ${sideName(after.turn)} comes out ahead in material by ${gain.san}. Compare the exchanges with ${better}.`,
        )
      else if (
        before.board.getRole(move.from) === 'pawn' &&
        Math.abs(squareFile(before.board.kingOf(step.side)!) - squareFile(move.from)) <= 1 &&
        Math.abs(squareRank(before.board.kingOf(step.side)!) - squareRank(move.from)) === 1
      ) {
        found = idea(
          'King safety',
          `Moving the pawn from ${sq(move.from)} changes the shelter around the king on ${sq(before.board.kingOf(step.side)!)}. Check the position after ${reply} before committing to this push.`,
          [move.from],
        )
      } else
        found = idea(
          chosen.motif,
          `${step.san} gives ${sideName(after.turn)} a stronger position after ${reply}. ${chosen.text}`,
          chosen.targets,
        )
    }
    detail = `Try ${better} instead.${
      best.pv.length > 1
        ? ' The suggested continuation is ' +
          lineMoves(fenOf(before), best.pv.slice(0, 4))
            .map((m) => m.san)
            .join(' ') +
          '.'
        : ''
    }`
  } else if (grade === 'Brilliant') {
    const example = sacrifice(step, after, move, accepted)
    found =
      example ??
      idea(
        'Sound sacrifice',
        `${step.san} offers the ${after.board.getRole(move.to)} on ${sq(move.to)}. ${reply ? 'The engine’s strongest defense starts with ' + reply + '.' : 'The evaluation stays favorable despite the material on offer.'}`,
        [move.to],
        'Tactics',
      )
    if (example && reply && response.pv[0] !== accepted[0])
      detail = `The game illustrates the sacrifice. The engine instead recommends ${reply} for ${sideName(after.turn)}.`
    if (example) return { ...found, detail, example: accepted.slice(0, 2) }
  } else if (grade === 'Book') detail = `This move follows the game’s opening line, ${opening}.`
  else if (grade === 'Great')
    detail = 'The engine’s next choice scores significantly worse in this position.'
  else if (reply)
    detail = `The engine expects ${reply} in reply.${better && better !== step.san ? ' Compare it with the line after ' + better + '.' : ''}`
  return { ...found, skill: positive ? found.skill : undefined, detail }
}
export function coachText(mark: Mark, settings: Settings) {
  const praise =
    settings.coach === 'Encourager' && !badGrades.includes(mark.grade) ? 'Well spotted! ' : ''
  const text =
    settings.level === 'Beginner' && mark.text.length > 145
      ? mark.text.split('. ')[0].replace(/\.$/, '') + '.'
      : mark.text
  const detail =
    settings.level === 'Advanced' || settings.coach === 'Analyst'
      ? ` Expected score lost: ${(100 * mark.loss).toFixed(1)} percentage points.`
      : ''
  return praise + text + detail
}
