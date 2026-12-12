import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { z } from 'zod'

const licenseFiles = new Map<string, Set<string>>()
const index = new Map<string, string>()
function collect(name: string, license: string, dir: string, authors?: string) {
  if (index.has(name)) return
  index.set(name, license + (authors ? ' — ' + authors : ''))
  const files = readdirSync(dir)
    .filter((f) => /^(licen[sc]e|copying|notice)([._-].*)?$/i.test(f))
    .sort()
  for (const file of files) {
    let body
    try {
      body = readFileSync(join(dir, file), 'utf8').replaceAll('\r\n', '\n').trim()
    } catch {
      continue
    }
    if (
      !body ||
      body.includes('\0') ||
      (body.includes('GNU GENERAL PUBLIC LICENSE') && body.includes('Version 3, 29 June 2007'))
    )
      continue
    const packages = licenseFiles.get(body) ?? new Set<string>()
    packages.add(name)
    licenseFiles.set(body, packages)
  }
}

const packageSchema = z.object({
  name: z.string(),
  version: z.string(),
  license: z.string().optional(),
  dependencies: z.record(z.string(), z.unknown()).optional(),
})
function visit(directory: string) {
  const data = packageSchema.parse(JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8')))
  const name = 'npm ' + data.name + ' ' + data.version
  if (index.has(name)) return
  if (directory !== resolve('.')) collect(name, data.license ?? 'See package', directory)
  for (const dep of Object.keys(data.dependencies ?? {})) {
    let parent = directory
    while (!existsSync(join(parent, 'node_modules', dep, 'package.json'))) {
      if (parent === dirname(parent)) throw new Error('Missing dependency ' + dep)
      parent = dirname(parent)
    }
    visit(join(parent, 'node_modules', dep))
  }
}
visit(resolve('.'))
const metaSchema = z.object({
  packages: z.array(
    z.object({
      name: z.string(),
      version: z.string(),
      manifest_path: z.string(),
      license: z.string().nullable(),
      authors: z.array(z.string()),
    }),
  ),
})
const params = [
  'metadata',
  '--format-version',
  '1',
  '--locked',
  '--manifest-path',
  'src-tauri/Cargo.toml',
]
for (const target of [
  'x86_64-unknown-linux-gnu',
  'aarch64-unknown-linux-gnu',
  'x86_64-apple-darwin',
  'aarch64-apple-darwin',
])
  params.push('--filter-platform', target)
const metadata = metaSchema.parse(
  JSON.parse(execFileSync('cargo', params, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })),
)
for (const crate of metadata.packages) {
  if (crate.name === 'rechess') continue
  collect(
    'crate ' + crate.name + ' ' + crate.version,
    crate.license ?? 'See package',
    dirname(crate.manifest_path),
    crate.authors.join(', '),
  )
}

const header =
  'ReChess dependency notices\n\nSee THIRD_PARTY.txt and GPL-3.0.txt for the main terms and artwork credits.\nThe following index also includes transitive dependencies and build tools.\nCrate and npm sources are identified by their package names and exact versions.\n'
const list = Array.from(index)
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([name, license]) => name + ' · ' + license)
const bodies = Array.from(
  licenseFiles,
  ([text, names]) => [...names].sort().join(', ') + '\n\n' + text,
).sort()
writeFileSync(
  'src-tauri/resources/dependency-notices.txt',
  [header, list.join('\n'), ...bodies].join('\n\n--------------------------\n\n') + '\n',
)
console.log('Collected', index.size, 'dependency records and', bodies.length, 'license texts.')
