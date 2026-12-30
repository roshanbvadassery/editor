#!/usr/bin/env node
// Zopu's pinned build of this fork: every package Zopu runs (Studio, the Studio MCP) is built from
// here and from our lingo fork, packed as a tarball and attached to a GitHub release of
// roshanbvadassery/editor. Nothing comes from Pascal's npm packages: the tarballs' links to each
// other are rewritten to the release's own URLs, and the third-party packages this fork patches
// (three, three-bvh-csg) ship patched beside them.
//
//   node scripts/zopu-release.mjs --tag zopu-1.1.6.1 [--lingo ../lingo] [--publish]
//
// Without --publish it only builds into .zopu-release/<tag>/ (tarballs + manifest.json).
// Consumers depend on the URLs in manifest.json, e.g.
//   "@pascal-app/core": "https://github.com/roshanbvadassery/editor/releases/download/<tag>/core.tgz"
import { execFileSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { PLUGINS } from './zopu-plugins.mjs'

const REPO = 'roshanbvadassery/editor'
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`)
  return i > 0 ? process.argv[i + 1] : fallback
}
const tag = arg('tag')
if (!tag || !/^zopu-[\w.-]+$/.test(tag)) {
  console.error('usage: node scripts/zopu-release.mjs --tag zopu-<version> [--lingo ../lingo] [--publish]')
  process.exit(1)
}
const publish = process.argv.includes('--publish')
const lingoRoot = path.resolve(root, arg('lingo', '../lingo'))
const out = path.join(root, '.zopu-release', tag)
const base = `https://github.com/${REPO}/releases/download/${tag}`

// fork packages, in build order; the name in the release is the folder name
const PASCAL = ['core', 'geometry-script', 'ifc-converter', 'viewer', 'nodes', 'editor', 'mcp']
// third-party packages this fork patches, at the versions package.json patches (patchedDependencies)
const PATCHED = Object.fromEntries(
  Object.keys(JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).patchedDependencies ?? {})
    .map((k) => [k.slice(0, k.lastIndexOf('@')), k.slice(k.lastIndexOf('@') + 1)])
    .filter(([name]) => name === 'three' || name === 'three-bvh-csg'),
)

// Each repo builds on the bun its package.json pins (editor and lingo pin different ones), whatever
// bun is installed: a mismatched bun is fetched with npx and put first on PATH for that repo's
// commands. Bun 1.3.x, for one, code-splits the mep-kernel into a chunk that fails to import.
const bunEnvs = new Map()
function envFor(cwd) {
  const repo = path.resolve(cwd).startsWith(lingoRoot) ? lingoRoot : root
  if (!bunEnvs.has(repo)) {
    const pin = JSON.parse(fs.readFileSync(path.join(repo, 'package.json'), 'utf8')).packageManager?.match(/^bun@(.+)$/)?.[1]
    let env = process.env
    const have = execFileSync('bun', ['--version'], { encoding: 'utf8' }).trim()
    if (pin && have !== pin) {
      console.log(`▸ ${path.basename(repo)} pins bun ${pin} (installed: ${have}); using bun@${pin} via npx`)
      const bin = execFileSync('npx', ['-y', `bun@${pin}`, '-e', 'console.log(process.execPath)'], { cwd: repo, encoding: 'utf8' }).trim()
      env = { ...process.env, PATH: `${path.dirname(bin)}${path.delimiter}${process.env.PATH}` }
    }
    bunEnvs.set(repo, env)
  }
  return bunEnvs.get(repo)
}
const run = (cmd, args, cwd = root) => execFileSync(cmd, args, { cwd, stdio: 'inherit', env: envFor(cwd) })
const read = (cmd, args, cwd = root) => execFileSync(cmd, args, { cwd, encoding: 'utf8', env: envFor(cwd) }).trim()

const files = {} // package name → release file
for (const p of PASCAL) files[`@pascal-app/${p}`] = `${p}.tgz`
files['@pascal-app/lingo'] = 'lingo.tgz'
// external plugins vendored in plugins/ (scripts/zopu-plugins.mjs); the kernel comes first
for (const p of PLUGINS) files[`@kruschdev/${p.repo}`] = `${p.dir}.tgz`
for (const p of Object.keys(PATCHED)) files[p] = `${p}.tgz`
const urlOf = (name) => `${base}/${files[name]}`

for (const [dir, label] of [
  [root, 'editor fork'],
  [lingoRoot, 'lingo fork'],
]) {
  if (read('git', ['status', '--porcelain', '--untracked-files=no'], dir)) {
    console.error(`✗ The ${label} (${dir}) has uncommitted changes: a release is built from commits only.`)
    process.exit(1)
  }
}

fs.rmSync(out, { recursive: true, force: true })
fs.mkdirSync(out, { recursive: true })
const work = fs.mkdtempSync(path.join(out, '.work-'))

/** Unpack a tarball, point its links at the release, pack it again as `file`. */
function repack(tgz, file) {
  const dir = fs.mkdtempSync(path.join(work, 'pkg-'))
  run('tar', ['-xzf', tgz, '-C', dir])
  const pkgFile = path.join(dir, 'package', 'package.json')
  const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'))
  for (const field of ['dependencies', 'optionalDependencies']) {
    for (const dep of Object.keys(pkg[field] || {})) if (files[dep]) pkg[field][dep] = urlOf(dep)
  }
  // A plugin that exports its TypeScript source (docs) is consumed by Node too (the Studio MCP):
  // point each such entry at the built file beside it in dist/, as Pascal's own packages do.
  for (const [entry, target] of Object.entries(pkg.exports || {})) {
    const m = typeof target === 'string' && /^\.\/src\/(.+)\.tsx?$/.exec(target)
    if (!m || !fs.existsSync(path.join(dir, 'package', 'dist', `${m[1]}.js`))) continue
    const types = `./dist/${m[1]}.d.ts`
    pkg.exports[entry] = {
      ...(fs.existsSync(path.join(dir, 'package', types)) ? { types } : {}),
      import: `./dist/${m[1]}.js`,
      default: `./dist/${m[1]}.js`,
    }
  }
  // nothing runs on install, and nothing is published from the unpacked copy
  delete pkg.scripts
  pkg.zopu = { release: tag, from: pkg.name.startsWith('@pascal-app/lingo') ? 'roshanbvadassery/lingo' : REPO }
  fs.writeFileSync(pkgFile, `${JSON.stringify(pkg, null, 2)}\n`)
  run('tar', ['-czf', path.join(out, file), '-C', dir, 'package'])
}

function npmPack(cwd) {
  const name = read('npm', ['pack', '--ignore-scripts', '--pack-destination', work, '--silent'], cwd).split('\n').pop()
  return path.join(work, name)
}

// 1. build
console.log('▸ building lingo (fork)')
run('bunx', ['turbo', 'run', 'build', '--filter=@pascal-app/lingo'], lingoRoot)
console.log('▸ building the editor fork packages')
run('bunx', ['turbo', 'run', 'build', ...PASCAL.filter((p) => p !== 'editor').map((p) => `--filter=@pascal-app/${p}`)])
console.log('▸ building the vendored plugins')
for (const p of PLUGINS) run('bun', ['run', 'build'], path.join(root, 'plugins', p.dir))

// 2. pack
repack(npmPack(path.join(lingoRoot, 'packages/lingo')), files['@pascal-app/lingo'])
for (const p of PASCAL) repack(npmPack(path.join(root, 'packages', p)), files[`@pascal-app/${p}`])
for (const p of PLUGINS) repack(npmPack(path.join(root, 'plugins', p.dir)), files[`@kruschdev/${p.repo}`])
for (const [name, version] of Object.entries(PATCHED)) {
  // the upstream release with our patch on top, as bun applies it in the fork
  const tgz = path.join(work, read('npm', ['pack', `${name}@${version}`, '--pack-destination', work, '--silent']).split('\n').pop())
  const dir = fs.mkdtempSync(path.join(work, 'patch-'))
  run('tar', ['-xzf', tgz, '-C', dir])
  run('patch', ['-p1', '--forward', '-i', path.join(root, 'patches', `${name}@${version}.patch`)], path.join(dir, 'package'))
  const patched = path.join(work, `${name}-patched.tgz`)
  run('tar', ['-czf', patched, '-C', dir, 'package'])
  repack(patched, files[name])
}
fs.rmSync(work, { recursive: true, force: true })

// 3. manifest
const manifest = {
  tag,
  editorCommit: read('git', ['rev-parse', 'HEAD']),
  lingoCommit: read('git', ['rev-parse', 'HEAD'], lingoRoot),
  packages: Object.fromEntries(
    Object.entries(files).map(([name, file]) => {
      const bytes = fs.readFileSync(path.join(out, file))
      return [name, { url: urlOf(name), integrity: `sha512-${crypto.createHash('sha512').update(bytes).digest('base64')}`, size: bytes.length }]
    }),
  ),
}
fs.writeFileSync(path.join(out, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`)
console.log(`✓ ${Object.keys(files).length} packages in ${out}`)

// 4. release
if (publish) {
  const notes = [
    `Zopu's pinned build: editor ${manifest.editorCommit.slice(0, 8)}, lingo ${manifest.lingoCommit.slice(0, 8)} (roshanbvadassery/lingo).`,
    '',
    ...Object.entries(manifest.packages).map(([name, p]) => `- \`${name}\`: ${p.url}`),
  ].join('\n')
  run('gh', [
    'release', 'create', tag, '--repo', REPO, '--target', manifest.editorCommit, '--title', tag, '--notes', notes,
    ...Object.values(files).map((f) => path.join(out, f)),
    path.join(out, 'manifest.json'),
  ])
}
