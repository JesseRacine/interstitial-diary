// Runs the sync simulation (src/storage/simulate.ts) with far more seeds than `npm test` does, several at a time.
//   npm run simulate                 2,000 runs (about a minute) with seeds nobody tried yet
//   npm run simulate -- 20000        that many
//   npm run simulate -- 20000 1      ...starting at seed 1
// To repeat a run that failed, step by step: SIM_SEED=123 npx vitest run simulation
import { spawn } from 'node:child_process'
import { availableParallelism } from 'node:os'

const total = Number(process.argv[2] ?? 2000)
const first = Number(process.argv[3] ?? Math.floor(Date.now() / 1000))
if (!(total > 0) || !(first > 0)) throw new Error('Usage: npm run simulate -- [how many] [first seed]')
const SIZE = 250 // a process for each part, so memory is given back
const parts = Array.from({ length: Math.ceil(total / SIZE) }, (_, i) => ({ from: first + i * SIZE, count: Math.min(SIZE, total - i * SIZE) }))
const failures = []
let done = 0

const run = ({ from, count }) =>
  new Promise((resolve) => {
    const child = spawn('npx', ['vitest', 'run', 'src/storage/simulation.test.ts', '-t', 'devices agree'], {
      env: { ...process.env, TZ: 'UTC', NO_COLOR: '1', SIM_SEED: '', SIM_FROM: String(from), SIM_COUNT: String(count) },
    })
    let out = ''
    child.stdout.on('data', (d) => { out += d })
    child.stderr.on('data', (d) => { out += d })
    child.on('close', (code) => {
      done += count
      // Seeds with the same error share one message below them.
      let waiting = []
      const before = failures.length
      for (const line of out.split('\n')) {
        const seed = line.match(/^ ?FAIL .*\(seed (\d+)\)/)?.[1]
        if (seed) waiting.push(seed)
        else if (waiting.length && line.trim()) {
          for (const s of waiting) failures.push(`seed ${s}: ${line.trim()}`)
          waiting = []
        }
      }
      if (code !== 0 && failures.length === before) failures.push(`seeds from ${from}: vitest stopped with ${code}\n${out.slice(-2000)}`)
      console.log(`${done} of ${total} runs, ${failures.length} failed`)
      resolve()
    })
  })

console.log(`Seeds ${first} to ${first + total - 1}`)
const started = Date.now()
await Promise.all(Array.from({ length: Math.max(1, availableParallelism() - 2) }, async () => {
  for (let part = parts.shift(); part; part = parts.shift()) await run(part)
}))
console.log(`${total} runs in ${Math.round((Date.now() - started) / 1000)} seconds, ${failures.length} failed`)
for (const f of failures) console.log(f)
process.exitCode = failures.length ? 1 : 0
