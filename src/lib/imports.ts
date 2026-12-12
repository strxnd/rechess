import { invoke } from '@tauri-apps/api/core'
import { open, save } from '@tauri-apps/plugin-dialog'
import { readTextFile, writeTextFile, writeFile, stat } from '@tauri-apps/plugin-fs'
import { z } from 'zod'
import { gameLink, readGames, pgnSections } from './chess'
import type { RecordGame, Service } from './model'
import { getArchive, storeArchive } from './db'

type Request = {
  kind: 'archives' | 'history' | 'month' | 'game'
  name: string
  count?: number
  until?: number
  month?: string
  etag?: string
}
type Reply = { body: string | null; etag?: string }
export const resumeSchema = z.object({
  source: z.enum(['Lichess', 'Chess.com']),
  name: z.string(),
  count: z.number().positive().int(),
  before: z.string().optional(),
  until: z.number().positive().int().optional(),
  review: z.boolean(),
})
export type ResumePoint = z.infer<typeof resumeSchema>
type ImportOptions = {
  source: Service
  name: string
  link: string
  count: number
  month?: string
  signal: AbortSignal
  before?: string
  until?: number
}
type Checkpoint = (remaining: number, before?: string, until?: number) => Promise<void>
export function fetchPublic(request: Request) {
  return invoke<Reply>('fetch_games', { request })
}
async function monthGames(name: string, month: string) {
  const key = name.toLowerCase() + '/' + month
  const cached = await getArchive(key)
  const reply = await fetchPublic({ kind: 'month', name, month, etag: cached?.etag })
  const body = reply.body ?? cached?.body
  if (!body) throw new Error('The archive returned no game data.')
  const data = z
    .object({
      games: z.array(
        z.object({
          pgn: z.string().optional(),
          url: z.string(),
          rules: z.string().optional(),
          end_time: z.number(),
        }),
      ),
    })
    .parse(JSON.parse(body))
  if (reply.body) await storeArchive(key, reply.etag, body)
  return data.games
    .filter((g) => g.pgn && (!g.rules || g.rules === 'chess'))
    .sort((a, b) => b.end_time - a.end_time)
}
export async function importOnline(
  { source, name, link, count, month, signal, before, until }: ImportOptions,
  receive: (games: RecordGame[], info: string) => Promise<void>,
  checkpoint?: Checkpoint,
) {
  const url = link ? gameLink(link) : undefined
  if (link && !url) throw new Error('Paste a Chess.com or Lichess game link.')
  if (url?.source === 'Lichess') {
    const { body } = await fetchPublic({ kind: 'game', name: url.id })
    signal.throwIfAborted()
    const { games, errors } = readGames(body ?? '', 'Lichess')
    if (!games.length) throw new Error(errors[0] || 'This game is unavailable.')
    await receive(games, 'Imported game')
    return
  }
  if (!/^[a-zA-Z0-9_-]{1,60}$/.test(name)) throw new Error('Enter a player username.')
  if (source === 'Lichess') {
    let total = 0
    while (total < count) {
      signal.throwIfAborted()
      const size = Math.min(count - total, 200)
      const { body } = await fetchPublic({ kind: 'history', name, count: size, until })
      signal.throwIfAborted()
      if (!body?.trim()) break
      const entries = [...pgnSections(body)]
      const { games } = readGames(body, 'Lichess')
      total += games.length
      await receive(games, `${total} games retrieved`)
      const last = entries.at(-1) ?? ''
      const date = last.match(/\[UTCDate "([\d.]+)"\]/)?.[1]?.replaceAll('.', '-')
      const time = last.match(/\[UTCTime "([\d:]+)"\]/)?.[1]
      const oldest = date && time ? Date.parse(date + 'T' + time + 'Z') : games.at(-1)?.game.time
      if (!oldest || (until !== undefined && oldest >= until) || entries.length < size || total >= count)
        break
      until = oldest - 1
      await checkpoint?.(count - total, undefined, until)
    }
    return
  }
  const months = month
    ? [month.replace('-', '/')]
    : z
        .object({ archives: z.array(z.string()) })
        .parse(JSON.parse((await fetchPublic({ kind: 'archives', name })).body ?? '{}'))
        .archives.map((s) => s.slice(-7))
        .reverse()
  let remaining = count
  for (const key of months) {
    if (before && key >= before) continue
    signal.throwIfAborted()
    await receive([], 'Checking ' + key.replace('/', '-'))
    const games = await monthGames(name, key)
    signal.throwIfAborted()
    const selected = (
      url
        ? games.filter(
            (g) => gameLink(g.url)?.link === url.link || g.pgn?.includes('[Link "' + url.link + '"]'),
          )
        : games
    ).slice(0, remaining)
    if (selected.length) {
      const records = selected.flatMap((entry) => readGames(entry.pgn!, 'Chess.com', entry.url).games)
      if (records.length) await receive(records, 'Read ' + key.replace('/', '-'))
      remaining -= records.length
      if (url || remaining <= 0) break
    }
    if (!month && !url) await checkpoint?.(remaining, key)
  }
}
export function chooseGames() {
  return open({
    title: 'Open games',
    multiple: true,
    filters: [{ name: 'Chess files', extensions: ['pgn', 'fen', 'txt'] }],
  })
}
export async function readLocal(path: string, backup = false) {
  if (!(backup ? /\.json$/i : /\.(pgn|fen|txt)$/i).test(path))
    throw new Error('Unsupported file format.')
  const size = (await stat(path)).size
  if (size > (backup ? 512 : 64) * 1024 * 1024)
    throw new Error('File too large. Split the archive and try again.')
  return readTextFile(path)
}
export async function saveAs(name: string, contents: string | Uint8Array) {
  const ext = name.split('.').pop() ?? 'txt'
  const path = await save({
    defaultPath: name,
    filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
  })
  if (!path) return false
  if (typeof contents === 'string') await writeTextFile(path, contents)
  else await writeFile(path, contents)
  return true
}
