import { cn } from '@deepcrawl/ui/lib/utils';
import type { ReactNode } from 'react';

export function Banner({
  className,
  children,
}: {
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div
      className={cn(
        '!border-b-0 !border-none flex h-12 w-full items-center justify-center md:h-16 lg:h-18',
        className,
      )}
    >
      {children}
    </div>
  );
}
