// The official archives include the NNUE files inside the executable.
import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdtempSync,
  writeFileSync,
  readdirSync,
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
  'x86_64-pc-windows-msvc': [
    'windows-x86-64',
    '3c8bf1f9ea66a09350a40df4f632288285ac206d99f33ab5842c408fc30b48a7',
  ],
  'aarch64-pc-windows-msvc': [
    'windows-arm64',
    '8372ad3f0d7276deb2c70f801f541ec7db463219fc6d9c7592864e542aa4f401',
  ],
}
builds['x86_64-pc-windows-gnu'] = builds['x86_64-pc-windows-msvc']
for (const arch of ['aarch64', 'x86_64'])
  builds[arch + '-apple-darwin'] = [
    'macos',
    'a1f0e3bcc5a6927a11fe6fc8e54a779754645f3c2bae2cf13420fd1957adaa77',
  ]
const arch = process.arch === 'x64' ? 'x86_64' : process.arch === 'arm64' ? 'aarch64' : undefined
const platforms: Record<string, string> = {
  linux: 'unknown-linux-gnu',
  win32: 'pc-windows-msvc',
  darwin: 'apple-darwin',
}
const suffix = platforms[process.platform]
const host = process.env.TAURI_ENV_TARGET_TRIPLE ?? (arch && suffix ? arch + '-' + suffix : undefined)
if (!host || !builds[host])
  throw new Error('Unsupported platform. Supply a native Stockfish 19 binary for this target.')
const [platform, hash] = builds[host]
const win = platform.startsWith('windows')
const dest = 'src-tauri/binaries/rechess-stockfish-' + host + (win ? '.exe' : '')
if (!existsSync(dest)) {
  const temp = mkdtempSync(join(tmpdir(), 'rechess-stockfish-'))
  try {
    const name = 'stockfish-' + platform + '-universal'
    const archive = name + (win ? '.zip' : '.tar.gz')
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
    const file = readdirSync(folder).find((f) => f === name + (win ? '.exe' : ''))
    if (!file) throw new Error('Unexpected Stockfish archive structure')
    mkdirSync('src-tauri/binaries', { recursive: true })
    copyFileSync(join(folder, file), dest)
    chmodSync(dest, 0o755)
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
}
console.log('Bundled engine ready:', dest)
