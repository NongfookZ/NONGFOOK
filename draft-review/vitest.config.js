import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-pool-workers'
import { defineConfig } from 'vitest/config'

export default defineConfig(async () => ({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: './wrangler.toml' },
      miniflare: {
        bindings: {
          TEST_MIGRATIONS: await readD1Migrations('./migrations'),
          OWNER_PASSWORD: 'test-password',
          SESSION_SECRET: 'test-session-secret',
          PANEL_TOKEN: 'test-panel-token',
        },
      },
    }),
  ],
  test: { include: ['test/**/*.test.js'], setupFiles: ['./test/setup.js'] },
}))
