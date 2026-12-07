import { appUrl } from './app-url';
import { brandName } from './brand';
import { NAVIGATION_ITEMS } from './navigation-config';

export const siteConfig = {
  name: brandName,
  url: appUrl,
  // Served by app/opengraph-image.tsx.
  ogImage: '/opengraph-image',
  description: `${brandName} is a 100% free, no-pricing, and fully open-source toolkit for agents to make any website data AI ready.`,
  links: {
    twitter: 'https://twitter.com/felixlu1018',
    github: 'https://github.com/lumpinif/deepcrawl',
  },
  navItems: NAVIGATION_ITEMS,
};

export const META_THEME_COLORS = {
  light: '#fafafa',
  dark: '#000000',
};
