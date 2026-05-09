import { Database } from 'bun:sqlite'
import { drizzle } from 'drizzle-orm/bun-sqlite'
import { mkdirSync } from 'fs'
import { dirname } from 'path'
import { env } from '../utils/env'
import * as schema from './schema'

let db: ReturnType<typeof drizzle> | null = null

export function getDB() {
  if (!db) {
    const dbPath = env.DATABASE_URL
    mkdirSync(dirname(dbPath), { recursive: true })

    const sqlite = new Database(dbPath)
    sqlite.exec('PRAGMA journal_mode = WAL')
    sqlite.exec('PRAGMA foreign_keys = ON')

    db = drizzle(sqlite, { schema })
  }
  return db
}

export function initDB() {
  return getDB()
}

export { schema }