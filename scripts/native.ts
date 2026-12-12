import { existsSync } from 'node:fs'
import { spawnSync } from 'node:child_process'

const [command, ...args] = process.argv.slice(2)
function run(program: string, params: string[], extra: NodeJS.ProcessEnv = {}) {
  const result = spawnSync(program, params, { stdio: 'inherit', env: { ...process.env, ...extra } })
  if (result.error) throw result.error
  if (result.status !== 0) process.exit(result.status ?? 1)
}

const local = process.platform === 'linux' && existsSync('.local-dev/overlay') && !process.env.DEVROOT
if (local) {
  // Optional, untracked toolchain for a machine without system-wide Rust and WebKit.
  run('./.local-dev/overlay', [
    'env',
    '-u',
    'LD_LIBRARY_PATH',
    'bun',
    'scripts/native.ts',
    command,
    ...args,
  ])
} else {
  const target = args[args.indexOf('--target') + 1]
  const env = args.includes('--target') && target ? { TAURI_ENV_TARGET_TRIPLE: target } : {}
  run('bun', ['run', 'engine'], env)
  if (command === 'check') {
    const manifest = ['--manifest-path', 'src-tauri/Cargo.toml']
    run('cargo', ['fmt', ...manifest, '--check'])
    run('cargo', ['check', ...manifest, '--locked'])
    run('cargo', ['clippy', ...manifest, '--all-targets', '--', '-D', 'warnings'])
    run('cargo', ['test', ...manifest])
  } else if (command === 'dev' || command === 'build') {
    const cache = process.env.DEVROOT ? { XDG_CACHE_HOME: process.env.DEVROOT + '/cache' } : {}
    run('bun', ['run', 'tauri', command, ...args], cache)
  } else throw new Error('Expected dev, build or check')
}
