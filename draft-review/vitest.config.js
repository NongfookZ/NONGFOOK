import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-pool-workers'
import { defineConfig } from 'vitest/config'

export default defineConfig(async () => ({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: './wrangler.toml' },
      miniflare: {
        bindings: {
          TEST_MIGRATIONS: await readD1Migrations('./migrations'),
          SETUP_CODE: 'test-setup-code',
          GOOGLE_API_KEY: '',
        },
      },
    }),
  ],
  test: { include: ['test/**/*.test.js'], setupFiles: ['./test/setup.js'] },
}))
