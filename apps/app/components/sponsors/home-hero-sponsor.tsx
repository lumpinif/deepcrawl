import { cn } from '@deepcrawl/ui/lib/utils';
import { IconArrowUpRight } from '@tabler/icons-react';
import { getSponsorsFor, TIER_LABELS } from '@/lib/sponsors';
import { SponsorLink } from './sponsor-link';
import { SponsorLogo } from './sponsor-logo';

/**
 * Sponsor line that sits centered inside the homepage top spacer (`Banner`),
 * between the header and the hero.
 */
export function HomeHeroSponsor({ className }: { className?: string }) {
  // Only the first sponsor is shown for now. With several, rotate through
  // the list here (logo and tagline flipping together).
  const sponsor = getSponsorsFor('home-hero')[0];

  if (!sponsor) {
    return null;
  }

  return (
    <aside
      aria-label="Sponsors"
      className={cn(
        'flex size-full items-center justify-center border-b',
        className,
      )}
    >
      <SponsorLink
        className="group flex items-center gap-x-3 px-4 sm:gap-x-4"
        href={sponsor.href}
        placement="home-hero"
        sponsorId={sponsor.id}
      >
        <span className="font-medium text-muted-foreground text-xs uppercase tracking-wider">
          {TIER_LABELS[sponsor.tier]}
        </span>
        <SponsorLogo height={24} sponsor={sponsor} />
        <span className="hidden items-center gap-1 text-muted-foreground text-sm transition-colors group-hover:text-foreground md:inline-flex">
          {sponsor.tagline}
          <IconArrowUpRight aria-hidden="true" className="size-4" />
        </span>
      </SponsorLink>
    </aside>
  );
}
