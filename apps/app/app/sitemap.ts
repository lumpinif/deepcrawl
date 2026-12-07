import type { MetadataRoute } from 'next';
import { absoluteUrl } from '@/lib/navigation-config';
import { source } from '@/lib/source';

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: absoluteUrl('/') },
    ...source.getPages().map((page) => ({ url: absoluteUrl(page.url) })),
  ];
}
