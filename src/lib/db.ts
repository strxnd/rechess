import Database from '@tauri-apps/plugin-sql'
import { invoke } from '@tauri-apps/api/core'
import { z } from 'zod'
import { readGames, lineMoves, atPly } from './chess'
import {
  type Summary,
  type RecordGame,
  type Settings,
  type Puzzle,
  type Evaluation,
  type Mode,
  studySchema,
  settingsSchema,
  reviewSchema,
  puzzleSchema,
  evaluationSchema,
  modes,
} from './model'
import { buildReview, summarize } from './scoring'
import { makePuzzles } from './training'
import { opera } from './example'
import values from '../data/example.json'

const db = Database.get('sqlite:rechess.db')
let writes = Promise.resolve()
export const flushWrites = () => writes
function exec(query: string, params: unknown[] = []) {
  const pending = writes.then(() => db.execute(query, params))
  writes = pending.then(
    () => {},
    () => {},
  )
  return pending
}
async function select<T>(query: string, values: unknown[] = []) {
  await writes
  return db.select<T[]>(query, values)
}
type Row = {
  id: string
  added: number
  game: string
  study: string
  review: string | null
  summary: string
}
function row(record: RecordGame, added: number): Row {
  return {
    id: record.game.id,
    added,
    game: JSON.stringify(record.game),
    study: JSON.stringify(record.study),
    review: record.review ? JSON.stringify(record.review) : null,
    summary: JSON.stringify(summarize(record, added)),
  }
}
function fromRow(r: Row): RecordGame {
  return {
    game: JSON.parse(r.game),
    study: studySchema.parse(JSON.parse(r.study)),
    review: r.review ? JSON.parse(r.review) : undefined,
  }
}
export async function readAll() {
  const rows = await select<{ summary: string }>(
    'SELECT summary FROM library ORDER BY added DESC,rowid DESC',
  )
  return rows.map((r) => JSON.parse(r.summary) as Summary)
}
export async function readOne(id: string) {
  const rows = await select<Row>('SELECT * FROM library WHERE id=?', [id])
  return rows.length ? fromRow(rows[0]) : undefined
}
export function putKey(key: string, value: unknown) {
  return exec(
    'INSERT INTO preferences (key,data) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET data=excluded.data',
    [key, JSON.stringify(value)],
  )
}
export async function keyValue(key: string): Promise<unknown> {
  const rows = await select<{ data: string }>('SELECT data FROM preferences WHERE key=?', [key])
  return rows[0] ? JSON.parse(rows[0].data) : undefined
}
async function insertRows(rows: Row[]) {
  if (!rows.length) return
  await exec(
    `INSERT OR IGNORE INTO library (id,added,summary,game,study,review) SELECT value->>'id',value->>'added',value->>'summary',value->>'game',value->>'study',value->>'review' FROM json_each(?)`,
    [JSON.stringify(rows)],
  )
}
export async function addGames(games: RecordGame[]) {
  const now = Date.now()
  for (let i = 0; i < games.length; i += 60)
    await insertRows(games.slice(i, i + 60).map((g, j) => row(g, now - i - j)))
}
export function putStudy(record: RecordGame, summary: Summary) {
  return exec('UPDATE library SET study=?,summary=? WHERE id=?', [
    JSON.stringify(record.study),
    JSON.stringify(summary),
    record.game.id,
  ])
}
export function putReview(record: RecordGame, summary: Summary) {
  return exec('UPDATE library SET review=?,summary=? WHERE id=?', [
    JSON.stringify(record.review),
    JSON.stringify(summary),
    record.game.id,
  ])
}
export function remove(ids: string[]) {
  return exec('DELETE FROM library WHERE id IN (SELECT value FROM json_each(?))', [JSON.stringify(ids)])
}
export async function readPuzzles() {
  const rows = await select<{ data: string }>('SELECT data FROM training')
  return rows.map((r) => JSON.parse(r.data) as Puzzle)
}
export function savePuzzles(puzzles: Puzzle[]) {
  return exec(
    `INSERT OR REPLACE INTO training (id,game_id,ply,data) SELECT value->>'id',value->>'gameId',value->>'ply',value FROM json_each(?)`,
    [JSON.stringify(puzzles)],
  )
}
export async function syncPuzzles(record: RecordGame) {
  const fresh = makePuzzles(record)
  const previous = new Map(
    (
      await select<{ id: string; data: string }>('SELECT id,data FROM training WHERE game_id=?', [
        record.game.id,
      ])
    ).map((r) => [r.id, JSON.parse(r.data) as Puzzle]),
  )
  for (const p of fresh) {
    const old = previous.get(p.id)
    if (old) {
      p.attempts = old.attempts
      p.due = old.due
      p.streak = old.streak
    }
  }
  await savePuzzles(fresh)
  await exec('DELETE FROM training WHERE game_id=? AND id NOT IN (SELECT value FROM json_each(?))', [
    record.game.id,
    JSON.stringify(fresh.map((p) => p.id)),
  ])
}
export const engineCache = {
  async get(key: string) {
    const rows = await select<{ data: string }>('SELECT data FROM cache WHERE key=?', [key])
    if (rows.length) return JSON.parse(rows[0].data) as Evaluation
  },
  async set(key: string, ev: Evaluation) {
    await exec('INSERT OR REPLACE INTO cache VALUES (?,?,?)', [key, JSON.stringify(ev), Date.now()])
  },
}
export async function getArchive(key: string) {
  const rows = await select<{ etag?: string; body: string }>(
    'SELECT etag,body FROM archives WHERE key=?',
    [key],
  )
  return rows[0]
}
export function storeArchive(key: string, etag: string | undefined, body: string) {
  return exec('INSERT OR REPLACE INTO archives VALUES (?,?,?)', [key, etag ?? null, body])
}
export function trimCache(limit: number) {
  return exec(
    'DELETE FROM cache WHERE key IN (SELECT key FROM cache ORDER BY touched DESC LIMIT -1 OFFSET ?)',
    [limit],
  )
}
export async function clearCache() {
  await exec('DELETE FROM cache')
  await exec('DELETE FROM archives')
  await exec('VACUUM')
}
export async function diskInfo() {
  return (
    await select<{ positions: number; archives: number; size: number }>(
      'SELECT (SELECT COUNT(*) FROM cache) AS positions,(SELECT COUNT(*) FROM archives) AS archives,(SELECT page_count*page_size FROM pragma_page_count,pragma_page_size) AS size',
    )
  )[0]
}
export async function example() {
  const record = readGames(opera, 'Example').games[0]
  record.study.ply = 19
  record.study.color = 'white'
  record.review = buildReview(record.game, z.array(evaluationSchema).parse(values), 'Deep')
  await addGames([record])
  await syncPuzzles(record)
  return record
}
export type Job = { id: string; mode: Mode }
export async function openLibrary() {
  await invoke('safety_snapshot')
  await Database.load('sqlite:rechess.db')
  if (!(await keyValue('initialized'))) {
    await example()
    await putKey('initialized', true)
  }
  const settings = settingsSchema.parse((await keyValue('settings')) ?? {})
  const queue = z
    .array(z.object({ id: z.string(), mode: z.enum(modes) }))
    .parse((await keyValue('queue')) ?? [])
  return { settings, queue, library: await readAll(), puzzles: await readPuzzles() }
}

const backupSchema = z.object({
  version: z.literal(1),
  settings: settingsSchema,
  games: z.array(
    z.object({
      pgn: z.string(),
      archiveUrl: z.string().optional(),
      source: z.enum(['Chess.com', 'Lichess', 'Example', 'PGN', 'Position']),
      added: z.number(),
      study: studySchema,
      review: reviewSchema.optional(),
    }),
  ),
  puzzles: z.array(puzzleSchema),
})
export async function backup(settings: Settings) {
  const rows = await select<Row>('SELECT * FROM library')
  return JSON.stringify({
    version: 1,
    settings,
    games: rows.map((r) => {
      const { game, study, review } = fromRow(r)
      return {
        pgn: game.pgn,
        archiveUrl: game.archiveUrl,
        source: game.source,
        added: r.added,
        study,
        review,
      }
    }),
    puzzles: await readPuzzles(),
  })
}
export async function autoBackup(settings: Settings) {
  const data = await backup(settings)
  return invoke<string>('local_backup', { data })
}
export async function restore(text: string) {
  const result = backupSchema.safeParse(JSON.parse(text))
  if (!result.success) throw new Error('This is not a compatible ReChess backup.')
  const { settings, games, puzzles } = result.data
  const trusted = new Map<string, number>()
  const rows = games.map(({ pgn, archiveUrl, source, added, study, review }) => {
    const parsed = readGames(pgn, source, archiveUrl)
    if (parsed.games.length !== 1 || parsed.errors.length)
      throw new Error('Invalid game in backup. Original library unchanged.')
    const game = parsed.games[0].game
    if (
      study.ply > game.moves.length ||
      (study.variation && lineMoves(game.initial, study.variation).length !== study.variation.length) ||
      study.lines.some((line) => lineMoves(game.initial, line).length !== line.length)
    )
      throw new Error('Invalid saved variation in backup.')
    if (
      review &&
      (review.moves.length !== game.moves.length || review.positions.length !== game.moves.length + 1)
    )
      throw new Error('Mismatched review in backup.')
    if (review) {
      if (
        review.positions.some((p, i) =>
          p.lines.some(
            (line) =>
              line.pv.length > 64 || lineMoves(atPly(game, i), line.pv).length !== line.pv.length,
          ),
        )
      )
        throw new Error('A saved analysis contains an illegal move.')
      if (
        review.moves.some(
          (m, i) => m.example && lineMoves(atPly(game, i + 1), m.example).length !== m.example.length,
        )
      )
        throw new Error('Invalid example in backup.')
      trusted.set(game.id, game.moves.length)
    }
    return row({ game, study, review }, added)
  })
  if (new Set(rows.map((r) => r.id)).size !== rows.length) throw new Error('Duplicate game in backup.')
  if (puzzles.some((p) => p.ply > (trusted.get(p.gameId) ?? 0) || p.id !== p.gameId + '#' + p.ply))
    throw new Error('Backup contains an exercise without a valid review.')
  await exec('INSERT INTO restore_batch(games,puzzles) VALUES(?,?)', [
    JSON.stringify(rows),
    JSON.stringify(puzzles),
  ])
  return settings
}
export async function wipe() {
  await exec('DELETE FROM library')
  await exec('DELETE FROM training')
  await exec("DELETE FROM preferences WHERE key!='initialized'")
  await clearCache()
}
export async function openingHistory(fen: string) {
  const prefix = fen.split(' ').slice(0, 4).join(' ') + ' *'
  return select<{ result: string; uci: string }>(
    `SELECT l.game->>'result' AS result, m.value->>'uci' AS uci FROM library l, json_each(l.game,'$.moves') AS m WHERE
 CASE WHEN m.key=0 THEN l.game->>'initial' ELSE json_extract(l.game,'$.moves['||(m.key-1)||'].fen') END GLOB ?`,
    [prefix],
  )
}
