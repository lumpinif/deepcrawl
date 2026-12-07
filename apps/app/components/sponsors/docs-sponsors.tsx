import { cn } from '@deepcrawl/ui/lib/utils';
import { getSponsorsFor, TIER_LABELS } from '@/lib/sponsors';
import { SponsorLink } from './sponsor-link';
import { SponsorLogo } from './sponsor-logo';

/**
 * Sponsor cards for the docs. Rendered under the table of contents on wide
 * screens and at the bottom of the sidebar where the table of contents is
 * hidden.
 */
export function DocsSponsors({
  location,
  className,
}: {
  /** Where the cards sit, reported with click events. */
  location: 'docs-toc' | 'docs-sidebar';
  className?: string;
}) {
  const sponsors = getSponsorsFor('docs');

  if (sponsors.length === 0) {
    return null;
  }

  return (
    <aside
      aria-label="Sponsors"
      className={cn('flex flex-col gap-2', className)}
    >
      {sponsors.map((sponsor) => (
        <SponsorLink
          className="group flex flex-col gap-2 rounded-lg border bg-card p-3 transition-colors hover:bg-accent"
          href={sponsor.href}
          key={sponsor.id}
          placement={location}
          sponsorId={sponsor.id}
        >
          <span className="font-medium text-[0.6875rem] text-muted-foreground uppercase tracking-wider">
            {TIER_LABELS[sponsor.tier]}
          </span>
          <SponsorLogo height={20} sponsor={sponsor} />
          <span className="text-muted-foreground text-xs leading-snug transition-colors group-hover:text-foreground">
            {sponsor.tagline}
          </span>
        </SponsorLink>
      ))}
    </aside>
  );
}
