#!/usr/bin/env node
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import fs from 'node:fs'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const repoRoot = path.resolve(__dirname, '..', '..', '..')

const args = process.argv.slice(2)
const flagArg = args.find((arg) => arg.startsWith('--app='))
const flagValue = flagArg ? flagArg.split('=')[1] : undefined
const positional = args.find((arg) => !arg.startsWith('--'))

function inferAppFromCwd() {
  const appsDir = path.join(repoRoot, 'apps')
  const relative = path.relative(appsDir, process.cwd())
  if (!relative.startsWith('..')) {
    const [first] = relative.split(path.sep)
    if (first) {
      return first
    }
  }
  return undefined
}

const appName = flagValue || positional || inferAppFromCwd()

if (!appName) {
  console.error('Usage: content-registry-watch --app=<appName>')
  process.exit(1)
}

const appRoot = path.join(repoRoot, 'apps', appName)
if (!fs.existsSync(appRoot)) {
  console.error(`App "${appName}" was not found at ${appRoot}`)
  process.exit(1)
}

function detectNuxtMajorVersion() {
  const packageJsonPath = path.join(appRoot, 'package.json')
  try {
    const raw = fs.readFileSync(packageJsonPath, 'utf8')
    const pkg = JSON.parse(raw)
    const range =
      pkg?.dependencies?.nuxt || pkg?.devDependencies?.nuxt || pkg?.peerDependencies?.nuxt
    if (typeof range === 'string') {
      const match = range.match(/(\d+)(?:\.(\d+))?/)
      if (match) {
        const parsed = Number.parseInt(match[1], 10)
        if (!Number.isNaN(parsed)) {
          return parsed
        }
      }
    }
  } catch (error) {
    console.warn(`[registry] Unable to read Nuxt version for ${appName}: ${error}`)
  }
  return fs.existsSync(path.join(appRoot, 'app')) ? 4 : 3
}

function resolveWatchDirs() {
  const major = detectNuxtMajorVersion()
  const nuxt3Candidates = [
    path.join(appRoot, 'components', 'content'),
    path.join(appRoot, 'app', 'components', 'content')
  ]
  const nuxt4Candidates = [
    path.join(appRoot, 'app', 'components', 'content'),
    path.join(appRoot, 'components', 'content')
  ]

  const candidates = major >= 4 ? nuxt4Candidates : nuxt3Candidates
  const configured = readConfiguredComponentDirs()
  const existing = [...candidates, ...configured].filter((dir) => fs.existsSync(dir))

  if (existing.length > 0) {
    return existing
  }

  const fallback = candidates[0]
  console.warn(`[registry] Creating missing content component directory at ${path.relative(repoRoot, fallback)}.`)
  fs.mkdirSync(fallback, { recursive: true })
  return [fallback]
}

function readConfiguredComponentDirs() {
  const packageJsonPath = path.join(appRoot, 'package.json')
  try {
    const raw = fs.readFileSync(packageJsonPath, 'utf8')
    const pkg = JSON.parse(raw)
    const dirs = pkg?.contentRegistry?.componentDirs
    if (!Array.isArray(dirs)) {
      return []
    }
    return dirs
      .filter((dir) => typeof dir === 'string' && dir.trim().length > 0)
      .map((dir) => path.resolve(appRoot, dir))
  } catch {
    return []
  }
}

const watchDirs = resolveWatchDirs()

let running = false
let pending = false

async function runGenerator(reason) {
  if (running) {
    pending = true
    return
  }
  running = true
  console.log(`[registry] ${reason} → generating component registry...`)

  const start = Date.now()
  const exitCode = await new Promise(resolve => {
    const proc = spawn(process.execPath, [
      path.join(repoRoot, 'layers', 'content', 'scripts', 'generate-component-registry.mjs'),
      `--app=${appName}`
    ], { stdio: ['ignore', 'inherit', 'inherit'] })
    proc.once('error', error => {
      console.error('[registry] Unable to start generator:', error.message)
      resolve(1)
    })
    proc.once('close', resolve)
  })

  const duration = ((Date.now() - start) / 1000).toFixed(2)

  if (exitCode === 0) {
    console.log(`[registry] Completed in ${duration}s.`)
  } else {
    console.error(`[registry] Generator exited with code ${exitCode}.`)
  }

  running = false
  if (pending) {
    pending = false
    runGenerator('changes queued during run')
  }
}

// Editors often save by replacing the file. Coalesce rename/change bursts
// and use the same recursive watcher under Node.js and Bun.
let debounce
const watchers = watchDirs.map(dir =>
  fs.watch(dir, { recursive: true }, (event, name) => {
    if (name && !name.endsWith('.vue')) return
    clearTimeout(debounce)
    const relative = path.join(path.relative(appRoot, dir), name ?? '')
    debounce = setTimeout(() => runGenerator(`${event} ${relative}`), 150)
  })
)

function stop() {
  console.log('\n[registry] Stopping watcher...')
  clearTimeout(debounce)
  for (const watcher of watchers) watcher.close()
  process.exit(0)
}
process.once('SIGINT', stop)
process.once('SIGTERM', stop)

// Listen before scanning. A component saved during startup must queue a
// second pass even when the initial directory listing has already completed.
await runGenerator('initial run')
console.log(`[registry] Watching directories for ${appName}:`)
for (const dir of watchDirs) {
  console.log(`  - ${path.relative(repoRoot, dir)}`)
}
