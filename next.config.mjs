import { PHASE_DEVELOPMENT_SERVER } from 'next/constants.js';
import { resolveEnvironment } from './config/environment.mjs';

/**
 * The backend is never defaulted: a build or development server without NEXT_PUBLIC_API_BASE, or a non-production one
 * pointed at the live backend, stops here with the reason (config/environment.mjs).
 * @type {(phase: string) => import('next').NextConfig}
 */
const nextConfig = (phase) => {
  const target = resolveEnvironment({ apiBase: process.env.NEXT_PUBLIC_API_BASE, declared: process.env.NEXT_PUBLIC_FITFLEX_ENV, building: phase !== PHASE_DEVELOPMENT_SERVER });
  if (!target.ok) throw new Error(target.message);
  return {
    distDir: process.env.NEXT_DIST_DIR || '.next',
    output: 'export',
    trailingSlash: true,
    env: {
      NEXT_PUBLIC_API_BASE: target.apiBase,
      NEXT_PUBLIC_FITFLEX_ENV: target.env,
    },
    webpack(config, { isServer }) {
      if (!isServer) {
        // Prevent Next.js server-only async-local-storage tracking modules from
        // being bundled into the browser (static export) build. These modules
        // call createAsyncLocalStorage() at module init time, which throws in
        // a browser environment because AsyncLocalStorage does not exist there.
        config.resolve.alias = {
          ...config.resolve.alias,
          'next/dist/server/app-render/work-async-storage.external': false,
          'next/dist/server/app-render/work-unit-async-storage.external': false,
        };
      }
      return config;
    },
  };
};
export default nextConfig;
