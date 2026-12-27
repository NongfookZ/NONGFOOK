import { applyD1Migrations } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { hash } from '../worker/auth.js'

await applyD1Migrations(env.DB, env.TEST_MIGRATIONS)
// The account behind OWNER in helpers.js, already signed in.
await env.DB.batch([
  env.DB.prepare("INSERT OR IGNORE INTO users (id, username, name, password, is_admin, created_at) VALUES ('u1', 'boss', 'หัวหน้า', 'x', 1, 0)"),
  env.DB.prepare("INSERT OR IGNORE INTO tokens (hash, user_id, kind, created_at, expires_at) VALUES (?, 'u1', 'session', 0, ?)")
    .bind(await hash('test-owner-session'), Date.now() * 2),
])
