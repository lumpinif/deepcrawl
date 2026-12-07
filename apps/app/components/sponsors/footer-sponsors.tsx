import { IconArrowUpRight } from '@tabler/icons-react';
import {
  BECOME_A_SPONSOR_URL,
  getSponsorsFor,
  TIER_LABELS,
} from '@/lib/sponsors';
import { SponsorLink } from './sponsor-link';
import { SponsorLogo } from './sponsor-logo';

/** Sponsors section for the homepage footer. */
export function FooterSponsors() {
  const sponsors = getSponsorsFor('home-footer');

  if (sponsors.length === 0) {
    return null;
  }

  return (
    <section
      aria-labelledby="footer-sponsors-heading"
      className="flex flex-col items-center gap-6 pb-12"
    >
      <h2
        className="font-medium text-muted-foreground text-xs uppercase tracking-wider"
        id="footer-sponsors-heading"
      >
        Sponsors
      </h2>
      <ul className="flex flex-wrap items-stretch justify-center gap-4">
        {sponsors.map((sponsor) => (
          <li key={sponsor.id}>
            <SponsorLink
              className="group flex h-full flex-col items-center gap-3 rounded-xl border px-8 py-6 text-center transition-colors hover:bg-muted/50"
              href={sponsor.href}
              placement="home-footer"
              sponsorId={sponsor.id}
            >
              <SponsorLogo
                height={sponsor.tier === 'gold' ? 32 : 24}
                sponsor={sponsor}
              />
              <span className="text-balance text-muted-foreground text-sm transition-colors group-hover:text-foreground">
                {sponsor.tagline}
              </span>
              <span className="text-[0.6875rem] text-muted-foreground/70 uppercase tracking-wider">
                {TIER_LABELS[sponsor.tier]}
              </span>
            </SponsorLink>
          </li>
        ))}
      </ul>
      <a
        className="inline-flex items-center gap-1 text-muted-foreground text-sm underline-offset-4 hover:text-foreground hover:underline"
        href={BECOME_A_SPONSOR_URL}
        rel="noopener noreferrer"
        target="_blank"
      >
        Become a sponsor
        <IconArrowUpRight aria-hidden="true" className="size-4" />
      </a>
    </section>
  );
}
