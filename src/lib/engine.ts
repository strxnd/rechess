import { Channel, invoke } from '@tauri-apps/api/core'
import { atPly, fingerprint, pathAt, position, terminal, moveFor, fenOf } from './chess'
import { isOffer } from './coach'
import { type Evaluation, type Game, type Line, type Mode, type Settings, type Resources } from './model'
import { buildReview, expected, lossAt } from './scoring'

export type Raw = { lines: string[]; engine: string; bestMove?: string }
export type Limit = { limit: Settings['limit'] | 'infinite'; value: number }
export type Search = {
  start: string
  moves: string[]
  lines: number
  threads: number
  hash: number
  skill: number
  id: number
  background: boolean
} & Limit
type Options = {
  signal?: AbortSignal
  update?: (ev: Evaluation) => void
  background?: boolean
  lines?: number
  skill?: number
}
export type Cache = {
  get: (key: string) => Promise<Evaluation | undefined>
  set: (key: string, data: Evaluation) => Promise<void>
}
let sequence = 0

export function parseInfo(text: string, white: boolean) {
  const score = text.match(/ score (cp|mate) (-?\d+)/)
  const pv = text
    .split(' pv ')[1]
    ?.trim()
    .split(/\s+/)
    .filter((m) => /^[a-h][1-8][a-h][1-8][nbrq]?$/.test(m))
    .slice(0, 30)
  if (!score || !pv?.length) return
  const val = Number(score[2]) * (white ? 1 : -1)
  const mate = score[1] === 'mate' ? val : undefined
  const cp = mate === undefined ? val : (mate > 0 ? 1 : -1) * (100000 - Math.abs(mate))
  const w = text.match(/ wdl (\d+) (\d+) (\d+)/)
  const wdl: Line['wdl'] = w ? [+w[white ? 1 : 3], +w[2], +w[white ? 3 : 1]] : undefined
  return {
    cp,
    mate,
    wdl,
    pv,
    depth: Number(text.match(/ depth (\d+)/)?.[1] ?? 0),
    nodes: Number(text.match(/ nodes (\d+)/)?.[1] ?? 0),
    nps: Number(text.match(/ nps (\d+)/)?.[1] ?? 0),
  }
}
export function decode(raw: Raw, fen: string) {
  const pos = position(fen)
  const lines: Line[] = []
  for (const text of raw.lines) {
    const line = parseInfo(text, pos.turn === 'white')
    if (!line) continue
    const replay = pos.clone()
    let length = 0
    for (const uci of line.pv) {
      const move = moveFor(replay, uci)
      if (!move) break
      replay.play(move)
      length++
    }
    if (length) lines.push({ ...line, pv: line.pv.slice(0, length) })
  }
  const best = raw.bestMove && moveFor(pos, raw.bestMove) ? raw.bestMove : lines[0]?.pv[0]
  if (!lines.length && best) lines.push({ cp: 0, depth: 0, nodes: 0, nps: 0, pv: [best] })
  if (!lines.length)
    throw new Error('No legal variation from the engine. Check the engine and position.')
  return { lines, best, name: raw.engine }
}
export function endEval(winner: 'white' | 'black' | 'draw', name = 'Stockfish 19'): Evaluation {
  const cp = winner === 'draw' ? 0 : winner === 'white' ? 100000 : -100000
  return {
    lines: [
      {
        cp,
        mate: cp ? 0 : undefined,
        depth: 0,
        nodes: 0,
        nps: 0,
        pv: [],
        wdl: cp === 0 ? [0, 1000, 0] : cp > 0 ? [1000, 0, 0] : [0, 0, 1000],
      },
    ],
    name,
  }
}
export async function search(
  start: string,
  moves: string[],
  fen: string,
  settings: Settings,
  limit: Limit,
  options: Options = {},
): Promise<Evaluation> {
  const { signal, background = false, update, skill = 20, lines = settings.lines } = options
  signal?.throwIfAborted()
  const pos = position(fen)
  const outcome = pos.outcome()
  if (outcome) return endEval(outcome.winner ?? 'draw')
  const request: Search = {
    id: ++sequence,
    start,
    moves,
    threads: settings.threads,
    hash: settings.hash,
    lines,
    skill,
    background,
    ...limit,
  }
  const stop = () => void invoke('stop_search', { id: request.id, background }).catch(() => {})
  signal?.addEventListener('abort', stop, { once: true })
  const updates = new Channel<Raw>((raw) => {
    if (!signal?.aborted && update && raw.lines.length) {
      try {
        update(decode(raw, fen))
      } catch {
        /* Some engines emit score-only updates before a complete PV. */
      }
    }
  })
  try {
    const raw = await invoke<Raw>('search', { request, updates })
    signal?.throwIfAborted()
    return decode(raw, fen)
  } finally {
    signal?.removeEventListener('abort', stop)
  }
}
export function modeLimit(settings: Settings, mode: Mode): Limit {
  if (mode === 'Custom') return { limit: settings.limit, value: settings.value }
  return {
    limit: 'nodes',
    value: { Quick: 12000, Standard: 70000, Deep: 350000, Maximum: 1800000 }[mode],
  }
}
export function shouldVerify(game: Game, positions: Evaluation[], i: number) {
  const played = game.moves[i],
    top = positions[i].lines[0],
    reply = positions[i + 1].lines[0]
  const loss = lossAt(top, reply, played.side, played.uci)
  const pos = position(atPly(game, i))
  const bestOnly =
    positions[i].lines[1] && Math.abs(expected(top) - expected(positions[i].lines[1])) > 0.09
  return (
    loss >= 0.045 ||
    bestOnly ||
    isOffer(pos, moveFor(pos, played.uci)!, position(played.fen)) ||
    (top.mate === undefined && reply.mate !== undefined)
  )
}
export type Progress = { stage: string; done: number; total: number; values: number[] }
export async function analyze(
  game: Game,
  settings: Settings,
  mode: Mode,
  resource: Resources,
  cache: Cache,
  signal: AbortSignal,
  progress: (p: Progress) => void,
) {
  const positions: Evaluation[] = []
  const count = game.moves.length + 1
  const limit = modeLimit(settings, mode)
  const evaluate = async (ply: number, deep: boolean) => {
    signal.throwIfAborted()
    const winner = terminal(game, ply)
    if (winner) return endEval(winner, positions[0]?.name)
    const moves = pathAt(game, ply)
    const lines = deep ? 3 : mode === 'Quick' ? 1 : 2
    const budget = deep && mode !== 'Custom' ? { ...limit, value: limit.value * 3 } : limit
    const key = fingerprint(
      JSON.stringify([
        'sf19.1',
        game.initial,
        moves,
        budget,
        lines,
        resource,
        settings.threads,
        settings.hash,
      ]),
    )
    const hit = settings.cacheSize && !resource.engine ? await cache.get(key) : undefined
    if (hit) return hit
    const ev = await search(game.initial, moves, atPly(game, ply), settings, budget, {
      background: true,
      lines,
      signal,
    })
    if (settings.cacheSize && !resource.engine) await cache.set(key, ev)
    return ev
  }
  for (let ply = 0; ply < count; ply++) {
    positions.push(await evaluate(ply, false))
    progress({
      stage: 'Evaluating positions',
      done: ply + 1,
      total: count,
      values: positions.map((p) => expected(p.lines[0])),
    })
  }
  const verify = new Set<number>()
  for (let i = 0; i < count - 1; i++)
    if (shouldVerify(game, positions, i)) {
      verify.add(i)
      verify.add(i + 1)
    }
  let done = 0
  for (const i of verify) {
    positions[i] = await evaluate(i, true)
    progress({
      stage: 'Verifying key moments',
      done: ++done,
      total: verify.size,
      values: positions.map((p) => expected(p.lines[0])),
    })
  }
  signal.throwIfAborted()
  return buildReview(game, positions, mode)
}
export function afterCandidate(fen: string, uci: string) {
  const pos = position(fen)
  const move = moveFor(pos, uci)
  if (!move) throw new Error('Illegal move.')
  pos.play(move)
  return fenOf(pos)
}
