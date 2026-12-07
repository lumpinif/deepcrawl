import type { MetadataRoute } from 'next';
import { absoluteUrl, getAppRoute } from '@/lib/navigation-config';
import { authViewSegments } from '@/routes/auth';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: [
        getAppRoute(),
        '/api/',
        ...Object.values(authViewSegments).map((segment) => `/${segment}`),
      ],
    },
    sitemap: absoluteUrl('/sitemap.xml'),
  };
}
