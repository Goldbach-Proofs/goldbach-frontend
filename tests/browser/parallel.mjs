import { spawn } from 'node:child_process'
import { availableParallelism } from 'node:os'
import { once } from 'node:events'

// Override with BROWSER_WORKERS=1 for serial debugging on a small machine.
const workers = Number(process.env.BROWSER_WORKERS ?? Math.min(4, Math.ceil(availableParallelism() / 4)))
if (!Number.isInteger(workers) || workers < 1 || workers > 16) {
  throw new Error('BROWSER_WORKERS must be an integer from 1 to 16')
}
const started = performance.now()
await Promise.all(
  Array.from({ length: workers }, async (_, index) => {
    const shard = `${index}/${workers}`
    const child = spawn(process.execPath, ['--test', ...process.argv.slice(2), 'tests/browser/*.test.mjs'], {
      stdio: 'inherit',
      env: { ...process.env, BROWSER_SHARD: shard },
    })
    const [code, signal] = await once(child, 'exit')
    if (code !== 0) {
      process.exitCode = 1
      console.error(`Browser shard ${shard} failed (${signal ?? code})`)
    }
  }),
)
console.log(`Browser suite: ${workers} workers in ${((performance.now() - started) / 1000).toFixed(1)}s`)
