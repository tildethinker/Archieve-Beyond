/**
 * Dev server launcher — kills whatever is on PORT first, then starts with --watch.
 * Run with: bun scripts/dev.ts
 */

const PORT = Number(process.env.PORT) || 3000

// ─── Kill any process currently on the port ───────────────────────────────────

async function killPort(port: number) {
  try {
    if (process.platform === 'win32') {
      // Find the PID using netstat, then kill it
      const netstat = Bun.spawnSync(
        ['powershell', '-NoProfile', '-Command',
          `(Get-NetTCPConnection -LocalPort ${port} -ErrorAction SilentlyContinue).OwningProcess`
        ],
        { stderr: 'ignore' }
      )
      const pids = new TextDecoder()
        .decode(netstat.stdout)
        .split('\n')
        .map(s => s.trim())
        .filter(s => /^\d+$/.test(s))

      for (const pid of pids) {
        Bun.spawnSync(['taskkill', '/PID', pid, '/F'], { stderr: 'ignore' })
        console.log(`[dev] Killed process ${pid} on port ${port}`)
      }
    } else {
      // macOS / Linux
      Bun.spawnSync(['fuser', '-k', `${port}/tcp`], { stderr: 'ignore' })
    }
  } catch {
    // Nothing on the port — that's fine
  }
}

await killPort(PORT)

// Give the OS a moment to release the port
await Bun.sleep(300)

// ─── Start the server ─────────────────────────────────────────────────────────

console.log(`[dev] Starting server on port ${PORT}...`)

const proc = Bun.spawn(['bun', 'run', '--watch', 'src/index.ts'], {
  stdin: 'inherit',
  stdout: 'inherit',
  stderr: 'inherit',
  env: { ...process.env }
})

// Forward Ctrl+C cleanly
process.on('SIGINT', () => { proc.kill(); process.exit(0) })
process.on('SIGTERM', () => { proc.kill(); process.exit(0) })

await proc.exited
