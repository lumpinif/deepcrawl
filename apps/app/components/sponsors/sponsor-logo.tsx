import { cn } from '@deepcrawl/ui/lib/utils';
import Image from 'next/image';
import type { Sponsor } from '@/lib/sponsors';

/** Sponsor logo that follows the site theme. */
export function SponsorLogo({
  sponsor,
  height,
  className,
}: {
  sponsor: Sponsor;
  /** Rendered height in pixels; the width follows the logo's aspect ratio. */
  height: number;
  className?: string;
}) {
  const width = Math.round((sponsor.logoWidth / sponsor.logoHeight) * height);

  return (
    <>
      <Image
        alt={sponsor.name}
        className={cn('shrink-0 dark:hidden', className)}
        height={height}
        src={sponsor.logoLight}
        unoptimized
        width={width}
      />
      <Image
        alt={sponsor.name}
        className={cn('hidden shrink-0 dark:block', className)}
        height={height}
        src={sponsor.logoDark}
        unoptimized
        width={width}
      />
    </>
  );
}
