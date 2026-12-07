export type EnvTarget =
  | 'dashboard'
  | 'worker-auth'
  | 'worker-v0'
  | 'db-auth'
  | 'db-d1';

export type EnvVarGroup =
  | 'App'
  | 'Auth'
  | 'OAuth'
  | 'Email'
  | 'Workers'
  | 'JWT'
  | 'Logs'
  | 'Cloudflare'
  | 'Upstash'
  | 'Turbo';

export interface EnvVar {
  key: string;
  group: EnvVarGroup;
  targets: readonly EnvTarget[];
  description?: string;
  example?: string | boolean;
  secret?: boolean;
}

// Single source of truth for env keys used across the monorepo.
// Used by local tooling and future deployment automation (create-deepcrawl).
//
// IMPORTANT:
// - Only include variables that are meant to be managed as environment variables.
// - Do NOT add Worker-local boolean toggles that are intentionally configured in
//   Wrangler vars (and not in `.dev.vars`).
//
// Example (do not re-add):
// - `ENABLE_ACTIVITY_LOGS` must stay in `apps/workers/v0/wrangler.jsonc`.
//   Manage it via `packages/runtime/src/vars.ts` and `env/.vars`, then run
//   `pnpm env:sync:vars` (or `pnpm env:bootstrap`) so Wrangler typegen keeps the
//   binding typed as `boolean` instead of widening it to `string`.
export const ENV_VARS: readonly EnvVar[] = [
  {
    key: 'NEXT_PUBLIC_APP_URL',
    group: 'App',
    targets: ['dashboard', 'worker-auth', 'worker-v0'],
    description: 'Public app URL (used for navigation and auth callbacks).',
    example: 'http://localhost:3000',
  },
  {
    key: 'NEXT_PUBLIC_BRAND_NAME',
    group: 'App',
    targets: ['dashboard', 'worker-auth', 'worker-v0'],
    description:
      'Public brand name used for UI, emails, and API surface display (template-friendly).',
    example: 'Deepcrawl',
  },
  {
    key: 'NEXT_PUBLIC_DEEPCRAWL_API_URL',
    group: 'App',
    targets: ['dashboard'],
    description: 'Public API base URL for the dashboard server to call.',
    example: 'https://api.deepcrawl.dev',
  },

  {
    key: 'NEXT_PUBLIC_USE_AUTH_WORKER',
    group: 'Auth',
    targets: ['dashboard'],
    description:
      "Dashboard only. Set to 'false' to use integrated Next.js auth routes instead of the Cloudflare Auth Worker.",
    example: true,
  },
  {
    key: 'BETTER_AUTH_URL',
    group: 'Auth',
    targets: ['dashboard', 'worker-auth', 'worker-v0'],
    description:
      'Better Auth base/origin URL (no /api/auth). Required when AUTH_MODE=better-auth. Set to the auth worker origin or the Next.js app origin.',
    example: 'http://localhost:8787',
  },
  {
    key: 'AUTH_COOKIE_DOMAIN',
    group: 'Auth',
    targets: ['dashboard', 'worker-auth'],
    description:
      'Cookie domain for cross-subdomain sessions (optional). Set to a parent domain like "deepcrawl.dev" to share cookies across subdomains. You only need to set this if you are using a custom domain with same apex domain, and you want the cross-subdomain sessions to work. e.g. "deepcrawl.dev" and "api.deepcrawl.dev".',
    example: 'deepcrawl.dev',
  },
  {
    key: 'PASSKEY_RP_ID',
    group: 'Auth',
    targets: ['dashboard', 'worker-auth'],
    description:
      'WebAuthn passkey rpID override (optional). Defaults to AUTH_COOKIE_DOMAIN or NEXT_PUBLIC_APP_URL hostname.',
    example: 'deepcrawl.dev',
  },
  {
    key: 'NEXT_PUBLIC_BETTER_AUTH_URL',
    group: 'Auth',
    targets: ['dashboard'],
    description:
      'Public auth base URL for the browser bundle. If omitted, `pnpm env:bootstrap` will auto-fill it from `BETTER_AUTH_URL`.',
    example: 'http://localhost:8787',
  },
  {
    key: 'BETTER_AUTH_SECRET',
    group: 'Auth',
    targets: ['dashboard', 'worker-auth', 'worker-v0'],
    description: 'Better Auth secret. Required when AUTH_MODE=better-auth.',
    example: '',
    secret: true,
  },
  {
    key: 'DATABASE_URL',
    group: 'Auth',
    targets: ['dashboard', 'worker-auth', 'worker-v0', 'db-auth'],
    description:
      'Postgres connection string (Neon, etc). Required when AUTH_MODE=better-auth.',
    example: '',
    secret: true,
  },

  {
    key: 'AUTH_MODE',
    group: 'Auth',
    targets: ['dashboard', 'worker-v0'],
    description: 'Auth mode: better-auth | jwt | none.',
    example: 'better-auth',
  },
  {
    key: 'AUTH_JWT_TOKEN',
    group: 'JWT',
    targets: ['dashboard'],
    description:
      'Dashboard only. JWT token used by the dashboard server when AUTH_MODE=jwt (v0-only deployments typically do not need this).',
    example: '',
    secret: true,
  },
  {
    key: 'JWT_SECRET',
    group: 'JWT',
    targets: ['worker-v0'],
    description: 'JWT secret used by the API worker when AUTH_MODE=jwt.',
    example: '',
    secret: true,
  },

  {
    key: 'GITHUB_CLIENT_ID',
    group: 'OAuth',
    targets: ['dashboard', 'worker-auth', 'worker-v0'],
    description: 'GitHub OAuth client id.',
    example: '',
  },
  {
    key: 'GITHUB_CLIENT_SECRET',
    group: 'OAuth',
    targets: ['dashboard', 'worker-auth', 'worker-v0'],
    description: 'GitHub OAuth client secret.',
    example: '',
    secret: true,
  },
  {
    key: 'NEXT_PUBLIC_GOOGLE_CLIENT_ID',
    group: 'OAuth',
    targets: ['dashboard', 'worker-auth', 'worker-v0'],
    description: 'Google OAuth client id (public).',
    example: '',
  },
  {
    key: 'GOOGLE_CLIENT_SECRET',
    group: 'OAuth',
    targets: ['dashboard', 'worker-auth', 'worker-v0'],
    description: 'Google OAuth client secret.',
    example: '',
    secret: true,
  },

  {
    key: 'RESEND_API_KEY',
    group: 'Email',
    targets: ['dashboard', 'worker-auth', 'worker-v0'],
    description: 'Resend API key (optional).',
    example: '',
    secret: true,
  },
  {
    key: 'FROM_EMAIL',
    group: 'Email',
    targets: ['dashboard', 'worker-auth'],
    description:
      'From email address. Display name is derived from NEXT_PUBLIC_BRAND_NAME.',
    example: '',
  },
  {
    key: 'ALERT_EMAIL_TO',
    group: 'Email',
    targets: ['worker-v0'],
    description:
      'Receives API health alerts. Alerts are off while this is empty. Needs ALERT_EMAIL_FROM and RESEND_API_KEY.',
    example: '',
    secret: true,
  },
  {
    key: 'ALERT_EMAIL_FROM',
    group: 'Email',
    targets: ['worker-v0'],
    description:
      'Sender of API health alerts, on a domain that is verified in Resend.',
    example: '',
    secret: true,
  },

  {
    key: 'UPSTASH_REDIS_REST_URL',
    group: 'Upstash',
    targets: ['worker-v0'],
    description:
      'Upstash Redis REST URL (used by API rate limiting). Required only when ENABLE_API_RATE_LIMIT=true.',
    example: '',
    secret: true,
  },
  {
    key: 'UPSTASH_REDIS_REST_TOKEN',
    group: 'Upstash',
    targets: ['worker-v0'],
    description:
      'Upstash Redis REST token (used by API rate limiting). Required only when ENABLE_API_RATE_LIMIT=true.',
    example: '',
    secret: true,
  },

  {
    key: 'CLOUDFLARE_ACCOUNT_ID',
    group: 'Cloudflare',
    targets: ['worker-v0', 'db-d1'],
    description: 'Cloudflare account id (for D1 Drizzle CLI).',
    example: '',
    secret: true,
  },
  {
    key: 'CLOUDFLARE_DATABASE_ID',
    group: 'Cloudflare',
    targets: ['worker-v0', 'db-d1'],
    description: 'Cloudflare D1 database id (for D1 Drizzle CLI).',
    example: '',
    secret: true,
  },
  {
    key: 'CLOUDFLARE_D1_TOKEN',
    group: 'Cloudflare',
    targets: ['worker-v0', 'db-d1'],
    description: 'Cloudflare API token for D1 Drizzle CLI.',
    example: '',
    secret: true,
  },

  {
    key: 'TURBO_TOKEN',
    group: 'Turbo',
    targets: ['dashboard'],
    description: 'Turbo remote cache token (CI only).',
    example: '',
    secret: true,
  },
] as const;

export function getEnvVarsForTarget(target: EnvTarget): EnvVar[] {
  return ENV_VARS.filter((v) => v.targets.includes(target));
}

export function listEnvKeysForTarget(target: EnvTarget): string[] {
  return getEnvVarsForTarget(target).map((v) => v.key);
}
