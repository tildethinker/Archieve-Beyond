/**
 * Manual SQLite migration script.
 * Adds new columns and tables that drizzle-kit push cannot handle automatically
 * (e.g., UNIQUE columns via ALTER TABLE in SQLite).
 *
 * Run with: bun scripts/migrate.ts
 */

import { Database } from 'bun:sqlite'
import { mkdirSync } from 'fs'
import { dirname } from 'path'

const DB_PATH = process.env.DATABASE_URL || './data/photobook.db'
mkdirSync(dirname(DB_PATH), { recursive: true })

const db = new Database(DB_PATH)
db.exec('PRAGMA journal_mode = WAL')
db.exec('PRAGMA foreign_keys = OFF') // Disable during migration

console.log('🔧 Running migrations...\n')

// ─── Helper ───────────────────────────────────────────────────────────────────

function hasColumn(table: string, column: string): boolean {
  const cols = db.query(`PRAGMA table_info(${table})`).all() as any[]
  return cols.some(c => c.name === column)
}

function hasTable(name: string): boolean {
  const result = db.query(
    `SELECT name FROM sqlite_master WHERE type='table' AND name=?`
  ).get(name)
  return !!result
}

// ─── users: add google_id column ─────────────────────────────────────────────

if (!hasColumn('users', 'google_id')) {
  console.log('→ Adding google_id to users table...')
  db.exec(`ALTER TABLE users ADD COLUMN google_id TEXT`)

  // Create unique index (ALTER TABLE ADD COLUMN UNIQUE is not supported in SQLite)
  db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS users_google_id_unique ON users(google_id)
           WHERE google_id IS NOT NULL`)
  console.log('  ✅ google_id added\n')
} else {
  console.log('  ✓ google_id already exists\n')
}

// ─── magic_link_tokens: create table ─────────────────────────────────────────

if (!hasTable('magic_link_tokens')) {
  console.log('→ Creating magic_link_tokens table...')
  db.exec(`
    CREATE TABLE IF NOT EXISTS magic_link_tokens (
      id          TEXT PRIMARY KEY,
      email       TEXT NOT NULL,
      token_hash  TEXT NOT NULL,
      expires_at  INTEGER NOT NULL,
      consumed_at INTEGER,
      created_at  INTEGER NOT NULL DEFAULT (unixepoch())
    )
  `)
  console.log('  ✅ magic_link_tokens created\n')
} else {
  console.log('  ✓ magic_link_tokens already exists\n')
}

// ─── Drop unused otps_phone_unique table ─────────────────────────────────────

if (hasTable('otps_phone_unique')) {
  console.log('→ Dropping unused otps_phone_unique table...')
  db.exec(`DROP TABLE IF EXISTS otps_phone_unique`)
  console.log('  ✅ Dropped\n')
}

// ─── orders: add cancelled status (already text, no migration needed) ─────────
// The orders.status column is TEXT with no CHECK constraint in SQLite,
// so 'cancelled' is already a valid value — no migration needed.

console.log('✅ All migrations complete!')

db.exec('PRAGMA foreign_keys = ON')
db.close()
