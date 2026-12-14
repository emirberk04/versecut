// Offline calibration tools (not part of `pnpm test`):
//   pnpm vitest run --config scripts/calibration/vitest.config.ts
import { defineConfig } from 'vite';

export default defineConfig({
  test: { environment: 'node', include: ['scripts/calibration/**/*.calib.ts'], testTimeout: 600_000 },
} as any);
