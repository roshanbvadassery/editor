#!/usr/bin/env node
// Vendors external Pascal plugins into plugins/<dir> with `git subtree --squash`, from
// sibling checkouts in Main/<repo> (remote `upstream`).
//
//   node scripts/zopu-plugins.mjs            add missing plugins, pull the rest
//   node scripts/zopu-plugins.mjs mep-kernel just that one
//
// Each sync builds a local `zopu/sync` branch in the sibling checkout: upstream/main plus one
// commit deleting `drop` (demo media), so videos never enter this repo. The subtree is always
// fed from that branch, never from upstream directly. See scripts/ZOPU-PLUGINS.md.
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const ROOT = path.resolve(import.meta.dirname, '..')
const MAIN = path.resolve(ROOT, '..')

export const PLUGINS = [
  { dir: 'mep-kernel', repo: 'pascal-mep-kernel', drop: ['assets'] },
  { dir: 'docs', repo: 'pascal-plugin-docs', drop: [] },
  { dir: 'catalog', repo: 'pascal-plugin-catalog', drop: [] },
  { dir: 'mit-assets', repo: 'pascal-plugin-mit-assets', drop: [] },
]

const git = (cwd, ...args) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim()

function syncBranch({ repo, drop }) {
  const cwd = path.join(MAIN, repo)
  if (!existsSync(cwd)) {
    git(MAIN, 'clone', '-q', '-o', 'upstream', `https://github.com/kruschdev/${repo}`, repo)
  }
  git(cwd, 'fetch', '-q', 'upstream')
  git(cwd, 'checkout', '-q', '-B', 'zopu/sync', 'upstream/main')
  const present = drop.filter((p) => existsSync(path.join(cwd, p)))
  if (present.length) {
    git(cwd, 'rm', '-rq', ...present)
    git(cwd, 'commit', '-qm', `zopu: drop ${present.join(', ')} (demo media stays upstream)`)
  }
  return { cwd, upstream: git(cwd, 'rev-parse', '--short', 'upstream/main') }
}

// zopu-release.mjs imports PLUGINS; only a direct run syncs
const isMain = import.meta.url === pathToFileURL(process.argv[1] ?? '').href
const only = isMain ? process.argv.slice(2) : []
for (const p of isMain ? PLUGINS.filter((x) => !only.length || only.includes(x.dir)) : []) {
  const { cwd, upstream } = syncBranch(p)
  const prefix = `plugins/${p.dir}`
  const action = existsSync(path.join(ROOT, prefix)) ? 'pull' : 'add'
  git(
    ROOT,
    'subtree',
    action,
    '--squash',
    `--prefix=${prefix}`,
    '-m',
    `plugins: ${action} ${p.dir} from ${p.repo}@${upstream}`,
    cwd,
    'zopu/sync',
  )
  console.log(`${prefix}: ${action} ${p.repo}@${upstream}`)
}
