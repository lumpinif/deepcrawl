import { OFFICIAL_APP_URL, toOrigin } from '@deepcrawl/runtime/urls';

/**
 * Public origin of this deployment, without a trailing slash.
 *
 * Canonical URLs, the sitemap and robots.txt depend on it, so a self-hosted
 * site that did not set NEXT_PUBLIC_APP_URL falls back to its own Vercel
 * production domain before the official one.
 */
export const appUrl =
  toOrigin(process.env.NEXT_PUBLIC_APP_URL ?? '') ??
  toOrigin(process.env.VERCEL_PROJECT_PRODUCTION_URL ?? '') ??
  OFFICIAL_APP_URL;
