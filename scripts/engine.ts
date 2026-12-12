// The official archives include the NNUE files inside the executable.
import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdtempSync,
  writeFileSync,
  copyFileSync,
  chmodSync,
  rmSync,
  mkdirSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'

const builds: Record<string, [string, string]> = {
  'x86_64-unknown-linux-gnu': [
    'linux-x86-64',
    '9defc0d4e55d49c65a6d042f3e571a39fcea499ade6dbe741b53b8c65e03611f',
  ],
  'aarch64-unknown-linux-gnu': [
    'linux-arm64',
    'fe26cfd1d9db4c8af3d21e24d9ff34cacb31c1f940085a7583da11796f2bac01',
  ],
}
for (const arch of ['aarch64', 'x86_64'])
  builds[arch + '-apple-darwin'] = [
    'macos',
    'a1f0e3bcc5a6927a11fe6fc8e54a779754645f3c2bae2cf13420fd1957adaa77',
  ]
const arch = process.arch === 'x64' ? 'x86_64' : process.arch === 'arm64' ? 'aarch64' : undefined
const platforms: Record<string, string> = {
  linux: 'unknown-linux-gnu',
  darwin: 'apple-darwin',
}
const suffix = platforms[process.platform]
const host = process.env.TAURI_ENV_TARGET_TRIPLE ?? (arch && suffix ? arch + '-' + suffix : undefined)
if (!host || !builds[host]) throw new Error('ReChess supports Linux and macOS on x86_64 and ARM64.')
const [platform, hash] = builds[host]
const dest = 'src-tauri/binaries/rechess-stockfish-' + host
if (!existsSync(dest)) {
  const temp = mkdtempSync(join(tmpdir(), 'rechess-stockfish-'))
  try {
    const name = 'stockfish-' + platform + '-universal'
    const archive = name + '.tar.gz'
    const download = await fetch(
      'https://github.com/official-stockfish/Stockfish/releases/download/sf_19/' + archive,
    )
    if (!download.ok) throw new Error('Stockfish download failed: ' + download.status)
    const data = new Uint8Array(await download.arrayBuffer())
    if (createHash('sha256').update(data).digest('hex') !== hash)
      throw new Error('Stockfish archive checksum mismatch')
    writeFileSync(join(temp, archive), data)
    execFileSync('tar', ['-xf', archive], { cwd: temp })
    const folder = join(temp, 'stockfish')
    const file = join(folder, name)
    if (!existsSync(file)) throw new Error('Unexpected Stockfish archive structure')
    mkdirSync('src-tauri/binaries', { recursive: true })
    copyFileSync(file, dest)
    chmodSync(dest, 0o755)
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
}
console.log('Bundled engine ready:', dest)
