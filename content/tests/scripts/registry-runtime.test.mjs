import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

test('the watcher uses its own runtime for startup and subsequent edits', async () => {
  const root = await mkdtemp(join(tmpdir(), 'registry runtime '))
  const app = join(root, 'apps', 'sample')
  const dir = join(app, 'app/components/content')
  const scripts = join(root, 'layers/content/scripts')
  const watcher = join(scripts, 'watch-component-registry.mjs')
  let child
  let output = ''
  async function until(predicate) {
    for (let i = 0; i < 250; i++) {
      if (predicate()) return
      if (child.exitCode != null) break
      await delay(20)
    }
    assert.fail('Watcher did not report progress. ' + output)
  }
  try {
    await mkdir(dir, { recursive: true })
    await writeFile(join(app, 'package.json'), '{"dependencies":{"nuxt":"4.1.2"}}')
    await mkdir(scripts, { recursive: true })
    await copyFile(new URL('../../scripts/watch-component-registry.mjs', import.meta.url), watcher)
    await writeFile(join(scripts, 'generate-component-registry.mjs'), `
      import { appendFileSync } from 'node:fs'
      console.log('Scan started')
      await new Promise(resolve => setTimeout(resolve, 300))
      appendFileSync('runs', JSON.stringify([process.execPath, process.argv[2]]) + '\\n')
    `)
    // Neither runtime is on PATH. The toolchain must stay with this process.
    child = spawn(process.execPath, [watcher], { cwd: app, env: { ...process.env, PATH: scripts } })
    child.stdout.on('data', chunk => { output += chunk })
    child.stderr.on('data', chunk => { output += chunk })
    await until(() => output.includes('Scan started'))
    // Saving during the first scan must schedule another pass.
    await writeFile(join(dir, 'Example.vue'), '<template>First change</template>')
    await until(() => output.split('[registry] Completed').length > 2)
    await writeFile(join(dir, 'Example.vue'), '<template>Second change</template>')
    await until(() => output.split('[registry] Completed').length > 3)
    const calls = (await readFile(join(app, 'runs'), 'utf8')).trim().split('\n')
    assert.ok(calls.length >= 3)
    for (const call of calls) assert.deepEqual(JSON.parse(call), [process.execPath, '--app=sample'])
  } finally {
    if (child && child.exitCode == null && child.signalCode == null) {
      const closed = once(child, 'close')
      child.kill('SIGINT')
      await closed
    }
    await rm(root, { recursive: true, force: true })
  }
})
