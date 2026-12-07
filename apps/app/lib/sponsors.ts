/**
 * Sponsors shown on the site.
 *
 * To add a sponsor: put its logos in `public/sponsors/` and append an entry
 * to `SPONSORS`. Its tier decides where it appears (`TIER_PLACEMENTS`); set
 * `placements` on the entry to override that for one sponsor.
 *
 * The root README and the SDK README are static files and keep their own
 * copy of the markup: update them by hand.
 */

import { DEFAULT_BRAND_NAME } from '@deepcrawl/runtime';
import { brandName } from './brand';

export type SponsorTier = 'gold' | 'silver' | 'bronze';

export type SponsorPlacement =
  /** Line between the header and the hero on the homepage. */
  | 'home-hero'
  /** Top bar of the dashboard app. */
  | 'app-banner'
  /** Card under the docs table of contents (sidebar on narrow screens). */
  | 'docs'
  /** Sponsors section in the homepage footer. */
  | 'home-footer';

export interface Sponsor {
  /** Stable id used in analytics events. */
  id: string;
  /** Display name, written exactly as the sponsor's brand guidelines ask. */
  name: string;
  tier: SponsorTier;
  /** Tracking link supplied by the sponsor. */
  href: string;
  tagline: string;
  /** Logo for light backgrounds, served from `public/`. */
  logoLight: string;
  /** Logo for dark backgrounds, served from `public/`. */
  logoDark: string;
  /** Intrinsic logo size in pixels, used to keep the aspect ratio. */
  logoWidth: number;
  logoHeight: number;
  /** Overrides the placements of the sponsor's tier. */
  placements?: readonly SponsorPlacement[];
}

export const TIER_LABELS: Record<SponsorTier, string> = {
  gold: 'Gold sponsor',
  silver: 'Silver sponsor',
  bronze: 'Bronze sponsor',
};

/** Highest tier first. */
const TIER_ORDER: readonly SponsorTier[] = ['gold', 'silver', 'bronze'];

const TIER_PLACEMENTS: Record<SponsorTier, readonly SponsorPlacement[]> = {
  gold: ['home-hero', 'app-banner', 'docs', 'home-footer'],
  silver: ['docs', 'home-footer'],
  bronze: ['home-footer'],
};

export const SPONSORS: readonly Sponsor[] = [
  {
    id: 'context-dev',
    name: 'Context.dev',
    tier: 'gold',
    href: 'https://link.context.dev/deepcrawl',
    tagline: 'Web search and scrape APIs for AI agents',
    logoLight: '/sponsors/context-dev-logo-blue-black.svg',
    logoDark: '/sponsors/context-dev-logo-blue-white.svg',
    logoWidth: 822,
    logoHeight: 144,
  },
];

/** Where people go to ask about sponsoring. */
export const BECOME_A_SPONSOR_URL = 'https://x.com/felixlu1018';

/**
 * Sponsorships are for the official Deepcrawl brand only: rebranded
 * self-hosted deployments show no sponsors.
 */
const isSponsorshipEnabled = brandName === DEFAULT_BRAND_NAME;

/** Sponsors for one placement, highest tier first. */
export function getSponsorsFor(placement: SponsorPlacement): Sponsor[] {
  if (!isSponsorshipEnabled) {
    return [];
  }

  return SPONSORS.filter((sponsor) =>
    (sponsor.placements ?? TIER_PLACEMENTS[sponsor.tier]).includes(placement),
  ).sort((a, b) => TIER_ORDER.indexOf(a.tier) - TIER_ORDER.indexOf(b.tier));
}
