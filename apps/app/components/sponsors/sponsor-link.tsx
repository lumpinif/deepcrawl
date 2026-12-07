'use client';

import { track } from '@vercel/analytics';
import type { ReactNode } from 'react';

interface SponsorLinkProps {
  sponsorId: string;
  /** Where on the site the link sits, e.g. `home-banner`. */
  placement: string;
  href: string;
  className?: string;
  children: ReactNode;
}

/**
 * Outbound sponsor link. Records a `sponsor_click` event so clicks can be
 * reported back to the sponsor.
 */
export function SponsorLink({
  sponsorId,
  placement,
  href,
  className,
  children,
}: SponsorLinkProps) {
  return (
    <a
      className={className}
      href={href}
      onClick={() => {
        track('sponsor_click', { sponsor: sponsorId, placement });
      }}
      rel="sponsored noopener"
      target="_blank"
    >
      {children}
    </a>
  );
}
