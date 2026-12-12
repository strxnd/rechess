// Run inside a disposable Xvfb and D-Bus session (see package.json). Nothing reads the user's library.
import { execFileSync, spawn } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync, writeFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import assert from 'node:assert/strict'

const app = resolve(process.argv[2] ?? 'release/ReChess_0.1.0_amd64.AppImage')
if (!existsSync(app)) throw new Error('Provide the path to a ReChess AppImage.')
if (!process.env.XAUTHORITY?.includes('xvfb-run'))
  throw new Error('Use bun run smoke:linux to run in a disposable display.')
const root = mkdtempSync(join(tmpdir(), 'rechess-smoke-'))
const id = 'app.rechess.desktop'
const fixture = join(root, 'miniature.pgn')
const config = join(root, 'config')
const database = join(config, id, 'rechess.db')
const runtime = join(root, 'run')
mkdirSync(runtime, { mode: 0o700 })
writeFileSync(
  fixture,
  '[Event "Desktop smoke test"]\n[White "Ada"]\n[Black "Turing"]\n[Result "0-1"]\n\n1. f3 e5 2. g4 Qh4# 0-1\n',
)
const env: NodeJS.ProcessEnv = {
  ...process.env,
  HOME: root,
  XDG_CONFIG_HOME: config,
  XDG_CACHE_HOME: join(root, 'cache'),
  XDG_DATA_HOME: join(root, 'data'),
  XDG_RUNTIME_DIR: runtime,
  GDK_BACKEND: 'x11',
  XDG_SESSION_TYPE: 'x11',
  LIBGL_ALWAYS_SOFTWARE: '1',
  NO_AT_BRIDGE: '1',
  XDG_CURRENT_DESKTOP: 'GNOME',
}
for (const key of [
  'WAYLAND_DISPLAY',
  'HYPRLAND_INSTANCE_SIGNATURE',
  'WEBKIT_EXEC_PATH',
  'WEBKIT_INJECTED_BUNDLE_PATH',
  'LD_LIBRARY_PATH',
  'LIBRARY_PATH',
])
  delete env[key]
let db: DatabaseSync | undefined
let child: ReturnType<typeof spawn> | undefined
let win = ''
const run = (...args: string[]) =>
  execFileSync('xdotool', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
async function until<T>(work: () => T, description: string, timeout = 20000) {
  const start = Date.now()
  let error = ''
  while (Date.now() - start < timeout) {
    try {
      const result = work()
      if (result) return result
    } catch (e) {
      error = String(e)
    }
    if (child?.exitCode != null) throw new Error('App exited with code ' + child.exitCode)
    await wait(65)
  }
  throw new Error('Timed out waiting for ' + description + ' ' + error)
}
function sql(text: string) {
  if (!existsSync(database)) return
  db ??= new DatabaseSync(database, { readOnly: true })
  return db.prepare(text).get()
}
const game = " FROM library WHERE id!='opera-1858'"
async function start(path?: string) {
  const t = Date.now()
  child = spawn(app, path ? [path] : [], { env, stdio: ['ignore', 'inherit', 'inherit'] })
  win = await until(
    () => run('search', '--onlyvisible', '--name', '^ReChess$').split('\n')[0],
    'desktop window',
  )
  run('windowfocus', win)
  await until(() => sql('SELECT count(*) AS n FROM library')?.n, 'library')
  console.log('Window and SQLite ready in', Date.now() - t, 'ms')
}
async function close() {
  db?.close()
  db = undefined
  key('ctrl+q')
  await until(() => child?.exitCode != null || child?.signalCode, 'normal shutdown', 8500)
}
function key(k: string) {
  run('key', '--clearmodifiers', k)
}
function capture(name: string) {
  if (!process.env.RECHESS_SCREENSHOTS) return
  mkdirSync(process.env.RECHESS_SCREENSHOTS, { recursive: true })
  execFileSync('import', [
    '-window',
    '0x' + Number(win).toString(16),
    join(process.env.RECHESS_SCREENSHOTS, name + '.png'),
  ])
}
function clickSolution(uci: string) {
  const bounds = run('getwindowgeometry', '--shell', win)
  const w = Number(bounds.match(/WIDTH=(\d+)/)?.[1])
  const h = Number(bounds.match(/HEIGHT=(\d+)/)?.[1])
  const frame = execFileSync(
    'import',
    ['-window', '0x' + Number(win).toString(16), '-depth', '8', 'rgb:-'],
    { maxBuffer: 12 * 1024 * 1024 },
  )
  // Find the first and last Slate squares. Layout changes may move the board between releases.
  let left = w,
    top = h,
    right = 0,
    bottom = 0
  for (let y = 0; y < h; y += 3)
    for (let x = 150; x < w * 0.72; x += 3) {
      const rgb = frame.readUIntBE((y * w + x) * 3, 3)
      if (rgb !== 0xe6e8f1 && rgb !== 0x808eab) continue
      left = Math.min(left, x)
      top = Math.min(top, y)
      right = Math.max(right, x)
      bottom = Math.max(bottom, y)
    }
  assert.ok(right - left > 300 && Math.abs(right - left - bottom + top) < 10, 'expected square board')
  for (const sq of [uci.slice(0, 2), uci.slice(2, 4)]) {
    const x = left + ((sq.charCodeAt(0) - 97 + 0.5) * (right - left)) / 8
    const y = top + ((8.5 - Number(sq[1])) * (bottom - top)) / 8
    run('mousemove', '--window', win, String(Math.round(x)), String(Math.round(y)), 'click', '1')
  }
}
try {
  const t = Date.now()
  await start(fixture)
  const r = await until(
    () =>
      sql(
        "SELECT review->>'engine' engine,review->>'$.positions[2].lines[0].pv[0]' best,review->>'$.moves[2].grade' grade" +
          game +
          ' AND review IS NOT NULL',
      ),
    'Stockfish review',
  )
  console.log('PGN scored in', Date.now() - t, 'ms', r)
  assert.match(String(r.engine), /Stockfish 19/)
  assert.equal(r.grade, 'Blunder')
  await wait(300)
  key('End')
  await until(() => sql("SELECT study->>'ply' AS ply" + game)?.ply === 4, 'last move')
  key('Left')
  await until(() => sql("SELECT study->>'ply' AS ply" + game)?.ply === 3, 'blunder')
  key('r')
  await wait(500)
  capture('retry')
  clickSolution(String(r.best))
  await until(
    () => sql("SELECT json_extract(study,'$.retries.3[0]') AS correct" + game)?.correct === 1,
    'saved correct retry',
    4500,
  )
  capture('solved')
  key('Escape')
  run('windowsize', win, '1160', '740')
  await wait(480)
  await close()
  // Prime the strict offline flag as though the previous session set it.
  const settings = new DatabaseSync(database)
  settings.exec(
    `UPDATE preferences SET data=json_set(data,'$.offline',json('true'),'$.theme','Light') WHERE key='settings'`,
  )
  settings.close()
  await start(fixture)
  await until(() => sql("SELECT study->>'ply' AS ply" + game)?.ply === 3, 'saved position')
  await until(
    () => readdirSync(join(root, 'data', id, 'backups')).some((f) => f.endsWith('.json')),
    'automatic backup',
  )
  await wait(1050)
  capture('reopened')
  assert.equal(sql('SELECT count(*) AS n FROM library')?.n, 2)
  assert.equal(
    sql(
      "SELECT count(*) AS n FROM training WHERE game_id!='opera-1858' AND json_extract(data,'$.attempts[0].correct')=1",
    )?.n,
    1,
  )
  assert.match(run('getwindowgeometry', '--shell', win), /WIDTH=1160/)
  await close()
  console.log('Passed native review, retry, restart, deduplication, backup and window restoration.')
} finally {
  db?.close()
  if (child && child.exitCode === null) child.kill()
  rmSync(root, { recursive: true, force: true })
}
