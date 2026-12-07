import { ImageResponse } from 'next/og';
import { META_THEME_COLORS, siteConfig } from '@/lib/site-config';

export const alt = siteConfig.name;
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default function OpenGraphImage() {
  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        padding: 96,
        backgroundColor: META_THEME_COLORS.dark,
        color: META_THEME_COLORS.light,
      }}
    >
      <div style={{ fontSize: 112 }}>{siteConfig.name}</div>
      <div style={{ marginTop: 32, fontSize: 40, opacity: 0.7 }}>
        {siteConfig.description}
      </div>
    </div>,
    size,
  );
}
