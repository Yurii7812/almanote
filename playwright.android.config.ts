import { defineConfig } from '@playwright/test'
export default defineConfig({ testDir: 'test/android', testMatch: '*.pw.ts', workers: 1, timeout: 180_000 })
