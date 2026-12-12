import { test as base, expect, type Page } from '@playwright/test'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import type { Search } from '../../src/lib/engine'

function localEngine() {
  const binary = readdirSync('src-tauri/binaries').find(
    (f) =>
      f.includes('stockfish-') &&
      f.endsWith(
        process.platform === 'win32' ? '.exe' : process.platform === 'darwin' ? 'darwin' : 'gnu',
      ),
  )
  if (!binary) throw new Error('Run bun run engine first.')
  const proc = spawn(resolve('src-tauri/binaries', binary), [], { stdio: ['pipe', 'pipe', 'inherit'] })
  const output = createInterface({ input: proc.stdout })[Symbol.asyncIterator]()
  const send = (s: string) => proc.stdin.write(s + '\n')
  send('uci')
  send('setoption name UCI_ShowWDL value true')
  let pending = Promise.resolve()
  async function run(req: Search) {
    send('setoption name MultiPV value ' + req.lines)
    send('position fen ' + req.start + ' moves ' + req.moves.join(' '))
    send('go nodes 15000')
    const lines = new Map<number, string>()
    for (;;) {
      const result = await output.next()
      if (result.done) throw new Error('Stockfish exited unexpectedly')
      const line = result.value
      const pv = line.match(/ multipv (\d+) score /)
      if (pv && line.includes(' pv ')) lines.set(Number(pv[1]), line)
      if (line.startsWith('bestmove '))
        return {
          lines: Array.from(lines.values()),
          bestMove: line.split(' ')[1],
          engine: 'Stockfish 19',
        }
    }
  }
  return {
    search(req: Search) {
      const result = pending.then(() => run(req))
      pending = result.then(
        () => {},
        () => {},
      )
      return result
    },
    stop() {
      proc.kill()
    },
  }
}

type Desktop = {
  db: DatabaseSync
  searchDelay?: number
  clipboard: string
  file: Uint8Array
  requests: Record<string, unknown>[]
  reply: (req: Record<string, unknown>) => unknown
}
export const test = base.extend<{ desktop: Desktop }>({
  desktop: async ({ page }, provide) => {
    const db = new DatabaseSync(':memory:')
    for (const sql of readdirSync('src-tauri/migrations')
      .filter((f) => f.endsWith('.sql'))
      .sort())
      db.exec(readFileSync(resolve('src-tauri/migrations', sql), 'utf8'))
    const engine = localEngine()
    const desktop: Desktop = {
      db,
      clipboard: '',
      file: new Uint8Array(),
      requests: [],
      reply() {
        throw new Error('Unexpected external request')
      },
    }
    const failures: string[] = []
    page.on('pageerror', (e) => failures.push(e.message))
    page.on('console', (m) => {
      if (m.type() === 'error') failures.push(m.text())
    })
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url())
      if (url.origin !== 'http://rechess.local') {
        failures.push(url.href)
        return route.abort()
      }
      await route.fulfill({ path: resolve('dist', url.pathname.slice(1) || 'index.html') })
    })
    await page.exposeFunction('desktopInvoke', (cmd: string, args: Record<string, unknown>) => {
      switch (cmd) {
        case 'plugin:sql|load':
          return 'sqlite:rechess.db'
        case 'plugin:sql|select':
          return db.prepare(String(args.query)).all(...(args.values as SQLInputValue[]))
        case 'plugin:sql|execute': {
          const { changes, lastInsertRowid } = db
            .prepare(String(args.query))
            .run(...(args.values as SQLInputValue[]))
          return [changes, lastInsertRowid]
        }
        case 'plugin:event|listen':
          return 1
        case 'plugin:clipboard-manager|write_text':
          desktop.clipboard = String(args.text)
          return
        case 'plugin:dialog|save':
        case 'plugin:dialog|open':
          return '/selected/backup.json'
        case 'plugin:fs|write_text_file':
        case 'plugin:fs|write_file':
          desktop.file = Uint8Array.from(Object.values(args).map(Number))
          return
        case 'plugin:fs|stat':
          return { isFile: true, size: desktop.file.length }
        case 'plugin:fs|read_text_file':
          return Array.from(desktop.file)
        case 'resources':
        case 'choose_resource':
          return { engine: null, tablebases: null }
        case 'incoming':
        case 'safety_snapshot':
          return []
        case 'search':
          return new Promise((resolve) => setTimeout(resolve, desktop.searchDelay ?? 0)).then(() =>
            engine.search(args.request as Search),
          )
        case 'set_offline':
        case 'stop_search':
        case 'local_backup':
        case 'cancel_import':
          return
        case 'fetch_games': {
          const request = args.request as Record<string, unknown>
          desktop.requests.push(request)
          return desktop.reply(request)
        }
        default:
          throw new Error('Unhandled desktop IPC ' + cmd)
      }
    })
    await page.addInitScript(() => {
      const win = window as typeof window & {
        desktopInvoke: (cmd: string, args: Record<string, unknown>) => Promise<unknown>
      }
      let counter = 0
      Object.assign(window, {
        __TAURI_INTERNALS__: {
          metadata: { currentWebview: { label: 'main' }, currentWindow: { label: 'main' } },
          invoke: (cmd: string, args = {}) => win.desktopInvoke(cmd, JSON.parse(JSON.stringify(args))),
          transformCallback: () => ++counter,
          unregisterCallback: () => {},
        },
      })
    })
    try {
      await page.goto('http://rechess.local/')
      await expect(page.getByRole('heading', { name: 'Home' })).toBeVisible()
      await provide(desktop)
      expect(failures).toEqual([])
    } finally {
      engine.stop()
      db.close()
    }
  },
})
export { expect }
export const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
export async function paste(page: Page, text: string) {
  await page.keyboard.press('Control+o')
  await button(page, 'PGN / FEN').click()
  await page.getByRole('dialog').getByRole('textbox').fill(text)
  await button(page, 'Open game').click()
}
export async function move(page: Page, uci: string) {
  const input = page.getByLabel('Play a move by notation')
  await input.focus()
  await input.fill(uci)
  await input.press('Enter')
}
export async function square(page: Page, key: string) {
  const board = page.getByTestId('board')
  const rect = (await board.boundingBox())!
  await page.mouse.click(
    rect.x + ((key.charCodeAt(0) - 97 + 0.5) * rect.width) / 8,
    rect.y + ((8.5 - Number(key[1])) * rect.height) / 8,
  )
}
