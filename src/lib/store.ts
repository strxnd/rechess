import { create } from 'zustand'
import { invoke } from '@tauri-apps/api/core'
import { analyze, type Progress } from './engine'
import * as db from './db'
import {
  defaults,
  message,
  type Mode,
  type Page,
  type Puzzle,
  type RecordGame,
  type Resources,
  type Settings,
  type Study,
  type Summary,
} from './model'
import { playerSide, readGames, newPosition, pgnSections } from './chess'
import { summarize } from './scoring'
import { readLocal } from './imports'

type Modal = 'import' | 'export' | 'report' | 'help' | 'queue' | 'position' | 'notes' | 'game' | null
type State = {
  ready: boolean
  failure?: string
  library: Summary[]
  puzzles: Puzzle[]
  settings: Settings
  page: Page
  active?: RecordGame
  resources: Resources
  queue: db.Job[]
  progress?: Progress
  paused: boolean
  jobError?: string
  modal: Modal
  positionFen?: string
  toast?: { text: string; error: boolean }
  session: number
  panel: 'moves' | 'overview'
  expanded: boolean
  practiceId?: string
  practiceTheme?: string
}
export const useApp = create<State>(() => ({
  ready: false,
  library: [],
  puzzles: [],
  settings: defaults,
  page: 'Review',
  queue: [],
  paused: false,
  modal: null,
  session: 0,
  panel: 'moves',
  expanded: false,
  resources: { engine: null, tablebases: null },
}))
export const get = useApp.getState
export const set = useApp.setState
let toastTimer: ReturnType<typeof setTimeout> | undefined
export function notify(text: string, error = false) {
  clearTimeout(toastTimer)
  set({ toast: { text, error } })
  toastTimer = setTimeout(() => set({ toast: undefined }), error ? 8500 : 3600)
}
export function fail(e: unknown) {
  if (message(e) !== 'Cancelled') notify(message(e), true)
}
export function openModal(modal: Modal, positionFen?: string) {
  set({ modal, positionFen })
}
export function settingsPatch(patch: Partial<Settings>) {
  const settings = { ...get().settings, ...patch }
  set({ settings })
  if (patch.offline !== undefined) void invoke('set_offline', { offline: settings.offline }).catch(fail)
  void db.putKey('settings', settings).catch(fail)
}
export function navigate(page: Page) {
  if (page === 'Analysis' && !get().active) {
    void createPosition().catch(fail)
    return
  }
  if (page === 'Review' && !get().active) {
    openModal('import')
    return
  }
  if (page === 'Review' && !get().active?.game.moves.length) {
    notify('Play a variation, then choose Review line to create a game.')
    return
  }
  if (page === 'Review' && get().active?.study.variation) updateStudy({ variation: undefined })
  set({ page, modal: null, expanded: false, practiceId: undefined, practiceTheme: undefined })
  if (page === 'Review') {
    const record = get().active
    if (record && !record.review && record.game.moves.length) enqueue([record.game.id])
  }
}

let opening = 0
export async function openGame(id: string, page: Page = 'Review', ply?: number, panel?: State['panel']) {
  const token = ++opening
  const active = get().active?.game.id === id ? get().active : await db.readOne(id)
  if (!active || token !== opening) return
  if (!active.game.moves.length) page = 'Analysis'
  const start = ply ?? active.study.ply
  set((s) => ({
    active,
    page,
    modal: null,
    session: s.session + 1,
    expanded: false,
    panel: panel ?? (start ? 'moves' : 'overview'),
  }))
  settingsPatch({ lastId: id })
  if (ply !== undefined || (page === 'Review' && active.study.variation))
    updateStudy({ ply: start, variation: undefined })
  if (page === 'Review' && !active.review) enqueue([id])
}
export async function boot() {
  try {
    const { settings, queue, library, puzzles } = await db.openLibrary()
    await invoke('set_offline', { offline: settings.offline })
    const resources = await invoke<Resources>('resources')
    const last = library.find((g) => g.id === settings.lastId) ?? library[0]
    const active = last ? await db.readOne(last.id) : undefined
    const page =
      settings.start === 'Resume'
        ? active
          ? active.game.moves.length && !active.study.variation
            ? 'Review'
            : 'Analysis'
          : 'Home'
        : settings.start
    set({
      settings,
      library,
      active,
      puzzles,
      resources,
      ready: true,
      page,
      queue: queue.filter((j) => library.some((g) => g.id === j.id)),
      paused: !!queue.length,
      panel: active?.study.ply ? 'moves' : 'overview',
    })
    if (queue.length) notify('Saved review queue restored. Resume it when ready.')
    if (
      settings.autoBackup &&
      settings.backupDay < Math.floor(Date.now() / 86400000) &&
      library.some((g) => g.source !== 'Example')
    ) {
      void db
        .autoBackup(settings)
        .then(() => settingsPatch({ backupDay: Math.floor(Date.now() / 86400000) }))
        .catch(fail)
    }
    await readIncoming()
  } catch (e) {
    set({ failure: message(e) })
  }
}
export async function readIncoming() {
  const paths = await invoke<string[]>('incoming')
  if (paths.length) await importFiles(paths)
}
export async function refresh() {
  const [library, puzzles] = await Promise.all([db.readAll(), db.readPuzzles()])
  set({ library, puzzles })
}
export async function addRecords(records: RecordGame[], display = true) {
  if (!records.length) throw new Error('No valid games found.')
  const old = new Set(get().library.map((g) => g.id))
  const unique = records.filter((r) => {
    if (old.has(r.game.id)) return false
    old.add(r.game.id)
    r.study.color ??= playerSide(r.game, get().settings.profiles)
    return true
  })
  await db.addGames(unique)
  await refresh()
  if (display) {
    if (records.length === 1) await openGame(records[0].game.id)
    else navigate('Library')
    const duplicates = records.length - unique.length
    notify(
      unique.length
        ? 'Imported ' +
            unique.length +
            ' game' +
            (unique.length !== 1 ? 's' : '') +
            (duplicates ? ' · ' + duplicates + ' already saved' : '')
        : 'Already in your library',
    )
  }
  return unique.map((r) => r.game.id)
}
type ImportConfig = { review?: boolean; signal?: AbortSignal; status?: (value: string) => void }
export async function importFiles(paths: string[], config?: ImportConfig) {
  return importLocal(
    paths.map((file) => () => readLocal(file)),
    config,
  )
}
// Yield between batches to keep the window responsive. Successful batches survive cancellation.
export async function importLocal(
  readers: (() => Promise<string>)[],
  { review, signal, status }: ImportConfig = {},
) {
  const seen = new Set(get().library.map((g) => g.id))
  const added: string[] = []
  let pending: RecordGame[] = []
  let total = 0,
    errors = 0,
    firstError = '',
    first = ''
  const error = (text: string) => {
    errors++
    firstError = firstError || text
  }
  async function flush() {
    signal?.throwIfAborted()
    if (pending.length) {
      await db.addGames(pending)
      added.push(...pending.map((g) => g.game.id))
      pending = []
    }
    status?.(total.toLocaleString() + ' games read · ' + added.length.toLocaleString() + ' added')
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
  try {
    for (const reader of readers) {
      signal?.throwIfAborted()
      let text = ''
      try {
        text = (await reader()).replace(/^\uFEFF/, '').trim()
      } catch (e) {
        error(message(e))
        continue
      }
      if (!text) {
        error('Empty game file.')
        continue
      }
      for (const section of pgnSections(text)) {
        signal?.throwIfAborted()
        const result = readGames(section)
        result.errors.forEach(error)
        for (const record of result.games) {
          const id = record.game.id
          first = first || id
          total++
          if (seen.has(id)) continue
          seen.add(id)
          record.study.color = playerSide(record.game, get().settings.profiles)
          pending.push(record)
        }
        if (pending.length >= 40 || (total + errors) % 100 === 0) await flush()
      }
    }
    await flush()
  } finally {
    if (added.length) await refresh()
  }
  signal?.throwIfAborted()
  if (!total) throw new Error(firstError || 'No games to import.')
  const single = get().library.find((g) => g.id === first)
  if (total === 1 && (!single?.length || review !== false)) await openGame(first)
  else {
    navigate('Library')
    if (review) enqueue(added)
  }
  const duplicates = total - added.length
  notify(
    errors
      ? 'Skipped ' + errors + ' entries. ' + firstError
      : added.length
        ? 'Imported ' +
          added.length +
          ' game' +
          (added.length !== 1 ? 's' : '') +
          (duplicates ? ' · ' + duplicates + ' already saved' : '')
        : 'Already in your library',
    !!errors,
  )
}
export async function createPosition(fen?: string) {
  const record = newPosition(fen)
  await addRecords([record], false)
  await openGame(record.game.id, 'Analysis', 0)
}
export function updateStudy(patch: Partial<Study>, target = get().active) {
  if (!target) return
  const id = target.game.id
  const old = get().library.find((g) => g.id === id)
  if (!old) return
  const latest = get().active?.game.id === id ? (get().active ?? target) : target
  const record = { ...latest, study: { ...latest.study, ...patch } }
  const summary = summarize(record, old.added)
  set((s) => ({
    active: s.active?.game.id === id ? record : s.active,
    library: s.library.map((item) => (item.id === id ? summary : item)),
  }))
  void db.putStudy(record, summary).catch(fail)
}
export async function editGame(id: string, patch: Partial<Study>) {
  const target = await db.readOne(id)
  if (target) updateStudy(patch, target)
}
export async function deleteGames(ids: string[]) {
  if (ids.includes(get().queue[0]?.id)) abort?.abort()
  saveQueue(get().queue.filter((j) => !ids.includes(j.id)))
  await db.remove(ids)
  await refresh()
  if (ids.includes(get().active?.game.id ?? '')) {
    const next = get().library[0]
    set({ active: next ? await db.readOne(next.id) : undefined })
    settingsPatch({ lastId: next?.id ?? '' })
  }
  if (!get().library.length) set({ page: 'Home' })
  notify('Removed ' + ids.length + (ids.length === 1 ? ' game' : ' games'))
}
export function logAttempt(puzzle: Puzzle) {
  set((s) => ({ puzzles: s.puzzles.map((p) => (p.id === puzzle.id ? puzzle : p)) }))
  void db.savePuzzles([puzzle]).catch(fail)
}

let abort: AbortController | undefined
function saveQueue(queue: db.Job[]) {
  set({ queue })
  void db.putKey('queue', queue).catch(fail)
}
export function enqueue(ids: string[], mode: Mode = get().settings.mode) {
  const { queue, library } = get()
  const playable = new Set(library.filter((g) => g.length).map((g) => g.id))
  const queued = new Set(queue.map((j) => j.id))
  const jobs = [...new Set(ids)]
    .filter((id) => playable.has(id) && !queued.has(id))
    .map((id) => ({ id, mode }))
  saveQueue([...queue, ...jobs])
  if (!queue.length) set({ paused: false, jobError: undefined })
  void pump()
}
export function pauseQueue(paused: boolean) {
  set({ paused, jobError: undefined })
  if (paused) abort?.abort()
  else void pump()
}
export function cancelJobs(ids?: string[]) {
  if (!ids || ids.includes(get().queue[0]?.id)) abort?.abort()
  saveQueue(ids ? get().queue.filter((q) => !ids.includes(q.id)) : [])
  if (!get().queue.length) set({ paused: false, jobError: undefined, progress: undefined })
}
async function pump() {
  if (abort || !get().queue.length || get().paused) return
  const current = new AbortController()
  abort = current
  const job = get().queue[0]
  try {
    const record = await db.readOne(job.id)
    if (record) {
      const { settings, resources } = get()
      const review = await analyze(
        record.game,
        settings,
        job.mode,
        resources,
        db.engineCache,
        current.signal,
        (progress) => {
          if (!current.signal.aborted) set({ progress })
        },
      )
      const latest = await db.readOne(job.id)
      current.signal.throwIfAborted()
      const item = get().library.find((g) => g.id === job.id)
      if (item && latest) {
        const active = get().active
        const result = { ...(active?.game.id === job.id ? active : latest), review }
        const summary = summarize(result, item.added)
        await db.putReview(result, summary)
        const currentGame = get().active
        const committed = currentGame?.game.id === job.id ? { ...currentGame, review } : result
        const updated = summarize(committed, item.added)
        if (currentGame?.game.id === job.id && currentGame.study !== result.study)
          await db.putReview(committed, updated)
        set((s) => ({
          active: s.active?.game.id === job.id ? { ...s.active, review } : s.active,
          library: s.library.map((g) => (g.id === job.id ? updated : g)),
        }))
        await db.syncPuzzles(result)
        set({ puzzles: await db.readPuzzles() })
        if (get().queue.length === 1)
          notify('Review ready · ' + record.game.white.name + ' vs ' + record.game.black.name)
      }
    }
    if (get().queue[0] === job) saveQueue(get().queue.slice(1))
    if (!get().queue.length) await db.trimCache(get().settings.cacheSize)
  } catch (e) {
    if (!current.signal.aborted) {
      set({ paused: true, jobError: message(e) })
      fail(e)
    }
  } finally {
    abort = undefined
    set({ progress: undefined })
    if (!get().paused && get().queue.length) void pump()
  }
}
