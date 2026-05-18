import postgres from 'postgres'
import { drizzle } from 'drizzle-orm/postgres-js'
import { env } from '../utils/env'
import * as schema from './schema'

let db: ReturnType<typeof drizzle> | null = null

export function getDB() {
  if (!db) {
    // postgres.js accepts the connection string directly.
    // Using ssl: 'require' for Supabase (all Supabase connections need SSL).
    const client = postgres(env.DATABASE_URL, {
      ssl: 'require',
      max: 10,          // connection pool size
      idle_timeout: 20, // close idle connections after 20s
      connect_timeout: 10
    })

    db = drizzle(client, { schema })
  }
  return db
}

export function initDB() {
  return getDB()
}

export { schema }
