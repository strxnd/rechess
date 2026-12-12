import { Chess, castlingSide, type Position } from 'chessops/chess'
import { INITIAL_FEN, makeFen, parseFen } from 'chessops/fen'
import {
  PgnParser,
  parsePgn,
  parseComment,
  makePgn,
  startingPosition,
  ChildNode,
  type Game as PgnGame,
  type PgnNodeData,
} from 'chessops/pgn'
import { makeSan, parseSan } from 'chessops/san'
import { kingCastlesTo, makeUci, parseUci, makeSquare, opposite } from 'chessops/util'
import { isNormal, type Color, type Move, type Role } from 'chessops/types'
import { isImpossibleCheck, isStandardMaterial } from 'chessops/chess'
import {
  type HalfMove,
  type Game,
  type Source,
  type Study,
  type RecordGame,
  studySchema,
  symbols,
  message,
} from './model'
import openingData from '../data/openings.json'

const names: Record<string, string[]> = openingData.positions
const book: Record<string, string[]> = openingData.lines
export const epd = (fen: string) => fen.split(' ').slice(0, 4).join(' ')
export const openingFor = (fen: string) => names[epd(fen)]
export const bookMoves = (fen: string) => book[epd(fen)] ?? []
export const fenOf = (pos: Position) => makeFen(pos.toSetup())
export function position(fen: string) {
  const pos = Chess.fromSetup(parseFen(fen).unwrap()).unwrap()
  if (!isStandardMaterial(pos) || isImpossibleCheck(pos))
    throw new Error('Illegal material or check in this position.')
  return pos
}
// A counterfactual engine search lets a player inspect what the opponent threatens.
// Never pass in check or retain an en passant right after the null move.
export function threatPosition(fen: string) {
  const pos = position(fen)
  if (pos.isCheck() || pos.isEnd()) return
  if (pos.turn === 'black') pos.fullmoves++
  pos.turn = opposite(pos.turn)
  pos.epSquare = undefined
  pos.halfmoves++
  if (pos.isEnd()) return
  return fenOf(pos)
}
export function moveFor(pos: Position, text: string) {
  const move = parseUci(text)
  if (move && isNormal(move) && pos.isLegal(move)) return move
  const san = parseSan(pos, text)
  return san && isNormal(san) ? san : undefined
}
export function uciFor(pos: Position, move: Move) {
  const side = castlingSide(pos, move)
  return makeUci(side && isNormal(move) ? { from: move.from, to: kingCastlesTo(pos.turn, side) } : move)
}
export function normalize(pos: Position, m: string) {
  const move = moveFor(pos, m)
  if (!move) throw new Error('That move is not legal in this position.')
  return uciFor(pos, move)
}
export function lineMoves(start: string, path: string[]) {
  const pos = position(start)
  const moves: HalfMove[] = []
  for (const uci of path) {
    const move = moveFor(pos, uci)
    if (!move) break
    const [san, side, num] = [makeSan(pos, move), pos.turn, pos.fullmoves]
    const canonical = uciFor(pos, move)
    pos.play(move)
    moves.push({ uci: canonical, san, side, num, fen: fenOf(pos) })
  }
  return moves
}
export function atPly(game: Game, ply: number) {
  return game.moves[ply - 1]?.fen ?? game.initial
}
export const pathAt = (game: Game, ply: number) => game.moves.slice(0, ply).map((m) => m.uci)
export const moveLabel = (m: HalfMove) => m.num + (m.side === 'white' ? '.' : '…') + ' ' + m.san
export const scoreValue: Record<Role, number> = {
  pawn: 1,
  knight: 3,
  bishop: 3,
  rook: 5,
  queen: 9,
  king: 0,
}
export function material(pos: Position, side: Color) {
  let val = 0
  for (const [, p] of pos.board) val += scoreValue[p.role] * (p.color === side ? 1 : -1)
  return val
}
export function winningSide(result: string) {
  return result === '1-0' ? 'white' : result === '0-1' ? 'black' : undefined
}
export function clockText(seconds?: number) {
  if (seconds === undefined) return ''
  const s = Math.max(0, Math.round(seconds))
  const h = Math.floor(s / 3600)
  return (
    (h ? h + ':' : '') +
    String(Math.floor(s / 60) % 60).padStart(h ? 2 : 1, '0') +
    ':' +
    String(s % 60).padStart(2, '0')
  )
}
function pgnTime(seconds: number) {
  const tenths = Math.round(seconds * 10)
  const hours = Math.floor(tenths / 36000)
  const min = String(Math.floor(tenths / 600) % 60).padStart(2, '0')
  const sec = String(Math.floor(tenths / 10) % 60).padStart(2, '0')
  return hours + ':' + min + ':' + sec + (tenths % 10 ? '.' + (tenths % 10) : '')
}
export function timeClass(control: string) {
  if (!control || ['-', '?'].includes(control)) return 'Untimed'
  if (control.includes('/')) return 'Daily'
  const [base, inc] = control.split('+').map(Number)
  const total = base + 40 * (inc || 0)
  return total < 180 ? 'Bullet' : total < 600 ? 'Blitz' : total < 1800 ? 'Rapid' : 'Classical'
}
export function timeLabel(control: string) {
  if (!control || ['-', '?'].includes(control)) return 'Untimed'
  if (control.includes('/')) return 'Daily'
  const [s, inc] = control.split('+')
  return Number.isFinite(Number(s))
    ? Number(s) / 60 + (inc && Number(inc) > 0 ? ' + ' + inc : ' min')
    : control
}
export function dateLabel(date: string) {
  if (!date || date.includes('?')) return 'Undated'
  const parsed = new Date(date.replaceAll('.', '-') + 'T00:00:00Z')
  return Number.isNaN(+parsed)
    ? date
    : parsed.toLocaleDateString('en-US', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'UTC',
      })
}
// Two independent 32-bit hashes keep offline IDs stable even in WebViews without Web Crypto.
export function fingerprint(text: string) {
  let a = 0x811c9dc5,
    b = 0x27d4eb2f
  for (let i = 0; i < text.length; i++) {
    const x = text.charCodeAt(i)
    a = Math.imul(a ^ x, 0x01000193)
    b = Math.imul(b ^ x, 0x5bd1e995)
  }
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0')
}
export function gameLink(input: string) {
  const raw = input
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/^www\./i, '')
  const chess = raw.match(
    /^chess\.com\/(?:analysis\/)?game\/(live|daily)\/(\d+|[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})(?:[/?#]|$)/i,
  )
  if (chess)
    return {
      source: 'Chess.com' as const,
      id: chess[2],
      link: 'https://www.chess.com/game/' + chess[1].toLowerCase() + '/' + chess[2],
    }
  const li = raw.match(
    /^lichess\.org\/(?:game\/(?:export\/)?)?([a-zA-Z0-9]{8})(?:[a-zA-Z0-9]{4})?(?:[/?#]|$)/,
  )
  if (li) return { source: 'Lichess' as const, id: li[1], link: 'https://lichess.org/' + li[1] }
}
function importGame(parsed: PgnGame<PgnNodeData>, via?: Source, original?: string, url?: string) {
  const h = parsed.headers
  const get = (key: string) => {
    const v = h.get(key)
    return v && v !== '?' ? v : ''
  }
  const pos = startingPosition(h).unwrap()
  if (pos.rules !== 'chess' || /960|fischer/i.test(get('Variant')))
    throw new Error('Only standard chess games are supported.')
  const initial = fenOf(pos)
  position(initial)
  const archiveUrl = url ? gameLink(url)?.link : undefined
  const lookup =
    gameLink(get('Link')) ?? gameLink(get('Site')) ?? (archiveUrl ? gameLink(archiveUrl) : undefined)
  const source = via ?? lookup?.source ?? 'PGN'
  const study = studySchema.parse({})
  const control = get('TimeControl')
  const [base, inc] = control.split('+').map(Number)
  const clocks: Partial<Record<Color, number>> = base ? { white: base, black: base } : {}
  const moves: HalfMove[] = []
  let opening = '',
    eco = '',
    lastBook = 0
  let path = ''
  const pathList: string[] = []
  if (parsed.comments?.length) study.notes[''] = parsed.comments.join(' ')
  for (const node of parsed.moves.mainline()) {
    if (moves.length >= 4096) throw new Error('This game exceeds 4,096 half-moves.')
    const move = parseSan(pos, node.san)
    if (!move || !isNormal(move)) throw new Error('Illegal move ' + (moves.length + 1) + ': ' + node.san)
    const san = makeSan(pos, move),
      side = pos.turn,
      num = pos.fullmoves,
      uci = uciFor(pos, move)
    pathList.push(uci)
    pos.play(move)
    const fen = fenOf(pos)
    const comment = parseComment(node.comments?.join(' ') ?? '')
    const clock = comment.clock
    const before = clocks[side]
    const spent =
      comment.emt ??
      (clock !== undefined && before !== undefined
        ? Math.max(0, before + (inc || 0) - clock)
        : undefined)
    clocks[side] = clock
    moves.push({ uci, san, side, num, fen, clock, spent })
    path = path ? path + ' ' + uci : uci
    if (comment.text) study.notes[path] = comment.text
    if (comment.shapes.length)
      study.annotations[path] = comment.shapes.map((s) => ({
        orig: makeSquare(s.from),
        dest: s.to === s.from ? undefined : makeSquare(s.to),
        brush: s.color,
      }))
    const entry = openingFor(fen)
    if (entry && moves.length <= 60) {
      ;[eco, opening] = entry
      lastBook = moves.length
    }
  }
  if (!moves.length && !get('FEN'))
    throw new Error('No playable moves. Paste a chess PGN or a valid FEN.')
  const date = get('UTCDate') || get('Date')
  const result = get('Result') || '*'
  if (via && ['Chess.com', 'Lichess'].includes(via) && (!moves.length || result === '*'))
    throw new Error('Only completed online games can be reviewed.')
  const player = (color: string) => ({
    name: get(color) || color,
    rating: Number(get(color + 'Elo')) || undefined,
  })
  const timestamp = Date.parse(date.replaceAll('.', '-') + 'T' + (get('UTCTime') || '00:00:00') + 'Z')
  const id =
    via === 'Example'
      ? 'opera-1858'
      : (lookup?.link ??
        fingerprint([initial, get('White'), get('Black'), date, get('UTCTime'), path].join('|')))
  const game: Game = {
    id,
    source,
    link: lookup?.link,
    archiveUrl,
    initial,
    moves,
    pgn: original ?? makePgn(parsed),
    date,
    event: get('Event'),
    result,
    control,
    time: Number.isFinite(timestamp) ? timestamp : undefined,
    white: player('White'),
    black: player('Black'),
    opening: opening || get('Opening') || (!moves.length ? 'Custom position' : 'Unclassified opening'),
    eco: eco || get('ECO'),
    lastBook,
  }
  // Import existing sidelines without turning the played game into a variation.
  const stack = [{ node: parsed.moves, pos: position(initial), line: [] as string[], side: false }]
  let visited = 0
  while (stack.length) {
    if (++visited > 12000) throw new Error('This game has too many variations.')
    const frame = stack.pop()!
    if (!frame.node.children.length && frame.side) study.lines.push(frame.line)
    frame.node.children.forEach((child, i) => {
      const branch = frame.pos.clone()
      const move = parseSan(branch, child.data.san)
      if (!move) throw new Error('Invalid move in a variation: ' + child.data.san)
      const line = [...frame.line, uciFor(branch, move)]
      const side = frame.side || i > 0
      if (side && child.data.comments) {
        const comment = parseComment(child.data.comments.join(' '))
        const key = line.join(' ')
        if (comment.text) study.notes[key] = comment.text
        if (comment.shapes.length)
          study.annotations[key] = comment.shapes.map((s) => ({
            orig: makeSquare(s.from),
            dest: s.to === s.from ? undefined : makeSquare(s.to),
            brush: s.color,
          }))
      }
      branch.play(move)
      stack.push({ node: child, pos: branch, line, side })
    })
  }
  return { game, study }
}
// Preserve the exact source text, including unknown tags, original annotations and spacing.
// A blank line in a multiline comment is part of that comment, not a game separator.
export function* pgnSections(text: string) {
  let start = 0,
    inMoves = false,
    comment = false
  for (const line of text.matchAll(/[^\n]*(?:\n|$)/g)) {
    const part = line[0].trim()
    const header = part.startsWith('[')
    if (inMoves && !comment && (!part || header)) {
      const game = text.slice(start, line.index).trim()
      if (game) yield game
      start = line.index
      inMoves = false
    }
    if (!comment && (!part || header || part.startsWith('%') || part.startsWith(';'))) continue
    inMoves = true
    for (const token of part.matchAll(/[{};]/g)) {
      if (!comment && token[0] === ';') break
      if (token[0] === '{') comment = true
      else if (token[0] === '}') comment = false
    }
  }
  const final = text.slice(start).trim()
  if (final) yield final
}
function validateText(text: string) {
  // chessops deliberately ignores unknown tokens. Reject them before accepting a partial score.
  const moves = text
    .replace(/^[\t ]*\[[A-Za-z0-9_+#=:-]+\s+"(?:[^"\\\r\n]|\\.)*"\s*\][\t ]*/gm, '')
    .replace(/^\s*%[^\n]*|;[^\n]*|\{[^}]*\}/gm, ' ')
  const extra = moves.replace(
    /(?:1\/2[-–—]1\/2|1[-–—]0|0[-–—]1|\*|\$\d{1,4}|\d+\.+|\.\.\.|[?!+#\s()]|[Oo0][-–—][Oo0](?:[-–—][Oo0])?|[NBKRQ]?[a-h]?[1-8]?[-x]?[a-h][1-8](?:=?[nbrqNBRQ])?|e\.p\.)/g,
    '',
  )
  if (extra) throw new Error('Unrecognized PGN text near “' + extra.slice(0, 30) + '”.')
  let depth = 0
  for (const t of moves.matchAll(/[()]/g)) {
    depth += t[0] === '(' ? 1 : -1
    if (depth < 0 || depth > 120) break
  }
  if (depth !== 0) throw new Error('Unbalanced variation in PGN.')
}
export function readGames(raw: string, source?: Source, url?: string) {
  const text = raw.replace(/^\uFEFF/, '').trim()
  const errors: string[] = []
  const games: RecordGame[] = []
  if (!text) return { games, errors: ['Paste a game first.'] }
  if (/^[1-8rnbqkpRNBQKP/]+\s+[wb]\s/.test(text)) {
    try {
      games.push(newPosition(text))
    } catch {
      errors.push('Invalid FEN. Check the board and side to move.')
    }
    return { games, errors }
  }
  for (const section of pgnSections(text)) {
    try {
      if (section.length > 2_000_000) throw new Error('This PGN game is too large.')
      validateText(section)
      const parser = new PgnParser(
        (parsed, error) => {
          if (error) errors.push('This PGN is too complex to import.')
          else {
            try {
              games.push(importGame(parsed, source, section, url))
            } catch (e) {
              errors.push(message(e))
            }
          }
        },
        undefined,
        3_000_000,
      )
      parser.parse(section)
    } catch (e) {
      errors.push(message(e))
    }
  }
  if (!games.length && !errors.length) errors.push('No games found. Check the PGN or FEN.')
  return { games, errors }
}
export function newPosition(fen = INITIAL_FEN) {
  const initial = fenOf(position(fen))
  const data = parsePgn('[Event "Position study"]\n[SetUp "1"]\n[FEN "' + initial + '"]\n\n*')[0]
  return importGame(data, 'Position')
}
export function extendLines(lines: string[][], path: string[]) {
  const key = path.join(' ')
  if (!key || lines.some((l) => l.join(' ') === key || l.join(' ').startsWith(key + ' '))) return lines
  return [...lines.filter((l) => !key.startsWith(l.join(' ') + ' ')), path]
}
export function exportPgn({ game, study, review }: RecordGame) {
  const parsed = parsePgn(game.pgn)[0]
  const mainData = [...parsed.moves.mainline()]
  parsed.comments = study.notes[''] ? [study.notes['']] : undefined
  parsed.moves.children = []
  function append(line: string[], main: boolean) {
    let node = parsed.moves
    let path = ''
    const steps = main ? game.moves : lineMoves(game.initial, line)
    for (const [i, step] of steps.entries()) {
      path = (path + ' ' + step.uci).trim()
      let child = node.children.find((n) => n.data.san === step.san)
      if (!child) {
        child = new ChildNode<PgnNodeData>({ san: step.san })
        const mark = main ? review?.moves[i] : undefined
        const comments: string[] = []
        if (main && mainData[i]?.nags) child.data.nags = mainData[i].nags
        if (step.clock !== undefined) comments.push('[%clk ' + pgnTime(step.clock) + ']')
        if (step.spent !== undefined) comments.push('[%emt ' + pgnTime(step.spent) + ']')
        if (mark && review) {
          const ev = review.positions[i + 1].lines[0]
          comments.push(
            '[%eval ' +
              (ev.mate !== undefined ? '#' + ev.mate : (ev.cp / 100).toFixed(2)) +
              '] ' +
              mark.grade +
              '. ' +
              mark.text,
          )
          const nag = ['', '!', '?', '!!', '??', '!?', '?!'].indexOf(symbols[mark.grade])
          if (nag > 0) child.data.nags = [nag]
        }
        if (study.notes[path]) comments.push(study.notes[path])
        for (const a of study.annotations[path] ?? [])
          comments.push(
            '[%' +
              (a.dest ? 'cal' : 'csl') +
              ' ' +
              (a.brush ?? 'green')[0].toUpperCase() +
              a.orig +
              (a.dest ?? '') +
              ']',
          )
        if (comments.length) child.data.comments = [comments.join(' ')]
        node.children.push(child)
      }
      node = child
    }
  }
  append([], true)
  for (const line of study.lines) append(line, false)
  return makePgn(parsed)
}
export function playerSide(game: Game, profiles: { source: string; name: string }[]) {
  const match = profiles.find(
    (p) =>
      p.source === game.source &&
      [game.white.name, game.black.name].some((n) => n.toLowerCase() === p.name.toLowerCase()),
  )
  return match && match.name.toLowerCase() === game.black.name.toLowerCase() ? 'black' : 'white'
}
export function lineStatus(initial: string, moves: HalfMove[]) {
  const fen = moves.at(-1)?.fen ?? initial
  const pos = position(fen)
  if (pos.isCheckmate()) return { winner: opposite(pos.turn), reason: 'checkmate' }
  if (pos.isStalemate()) return { winner: undefined, reason: 'stalemate' }
  if (pos.isInsufficientMaterial()) return { winner: undefined, reason: 'insufficient material' }
  if (pos.halfmoves >= 100) return { winner: undefined, reason: 'fifty-move rule' }
  if (pos.halfmoves >= 8) {
    let count = epd(initial) === epd(fen) ? 1 : 0
    for (const m of moves) if (epd(m.fen) === epd(fen)) count++
    if (count >= 3) return { winner: undefined, reason: 'threefold repetition' }
  }
}
export function variationGame(record: RecordGame, path: string[]) {
  const { game } = record
  const steps = lineMoves(game.initial, path)
  if (!steps.length || steps.length !== path.length) throw new Error('Play a legal variation first.')
  const parsed = parsePgn(game.pgn)[0]
  const outcome = lineStatus(game.initial, steps)
  const result = outcome
    ? outcome.winner
      ? outcome.winner === 'white'
        ? '1-0'
        : '0-1'
      : '1/2-1/2'
    : '*'
  parsed.headers = new Map([
    ['Event', 'Analysis variation'],
    ['White', game.white.name],
    ['Black', game.black.name],
    ['Result', result],
  ])
  if (game.initial !== INITIAL_FEN) {
    parsed.headers.set('SetUp', '1')
    parsed.headers.set('FEN', game.initial)
  }
  let current = parsed.moves
  current.children = []
  for (const step of steps) {
    const child = new ChildNode<PgnNodeData>({ san: step.san })
    current.children.push(child)
    current = child
  }
  const saved = readGames(makePgn(parsed)).games[0]
  saved.study.notes = Object.fromEntries(
    Object.entries(record.study.notes).filter(
      ([key]) => !key || (' ' + path.join(' ') + ' ').startsWith(' ' + key + ' '),
    ),
  )
  saved.study.annotations = Object.fromEntries(
    Object.entries(record.study.annotations).filter(
      ([key]) => !key || (' ' + path.join(' ') + ' ').startsWith(' ' + key + ' '),
    ),
  )
  saved.study.color = record.study.color
  return saved
}
export function terminal(game: Game, ply: number) {
  const pos = position(atPly(game, ply))
  if (pos.isCheckmate()) return opposite(pos.turn)
  if (pos.isStalemate() || pos.isInsufficientMaterial() || pos.halfmoves >= 150) return 'draw'
  if (pos.halfmoves >= 8) {
    const here = epd(atPly(game, ply))
    let seen = 1
    for (let j = ply - 2; j >= Math.max(0, ply - pos.halfmoves); j -= 2) {
      if (epd(atPly(game, j)) === here) seen++
    }
    if (
      seen >= 5 ||
      (game.result === '1/2-1/2' && ply === game.moves.length && (seen >= 3 || pos.halfmoves >= 100))
    )
      return 'draw'
  }
}
export function saveNote(study: Study, path: string[], text: string) {
  return { ...study.notes, [path.join(' ')]: text }
}
