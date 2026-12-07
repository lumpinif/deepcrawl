import { describe, expect, it } from 'vitest';
import {
  callWorker,
  htmlResponse,
  mockFetch,
  PAGE_URL,
  postJson,
  readLogs,
} from './helpers';

const getPath = `/links?url=${encodeURIComponent(PAGE_URL)}`;

describe('/links', () => {
  it('GET returns a links tree', async () => {
    mockFetch(() => htmlResponse());

    const response = await callWorker(getPath);

    expect(response.status).toBe(200);
    const body = await response.json<{ tree: unknown }>();
    expect(body).toMatchObject({ success: true, targetUrl: PAGE_URL });
    expect(JSON.stringify(body.tree)).toContain('https://example.com/about');
  });

  it('POST without a tree returns the links of one page', async () => {
    const fetchMock = mockFetch(() => htmlResponse());

    const response = await callWorker(
      '/links',
      postJson({
        url: PAGE_URL,
        tree: false,
        linkExtractionOptions: { includeExternal: true },
      }),
    );

    expect(response.status).toBe(200);
    const body = await response.json<{
      extractedLinks: { internal: unknown; external: unknown };
    }>();
    expect(body).toMatchObject({ success: true, cached: false });
    expect(JSON.stringify(body.extractedLinks.internal)).toContain(
      'https://example.com/about',
    );
    expect(JSON.stringify(body.extractedLinks.external)).toContain(
      'https://other.example',
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('serves the second request without a tree from the cache', async () => {
    const fetchMock = mockFetch(() => htmlResponse());
    const init = postJson({ url: PAGE_URL, tree: false });

    await callWorker('/links', init);
    const response = await callWorker('/links', init);

    expect(await response.json()).toMatchObject({
      success: true,
      cached: true,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect((await readLogs()).map((log) => log.cached).sort()).toEqual([
      false,
      true,
    ]);
  });

  it.each([
    true,
    false,
  ])('returns a links error when the page answers 404 (tree: %s)', async (tree) => {
    mockFetch(() => htmlResponse('gone', { status: 404 }));

    const response = await callWorker(
      '/links',
      postJson({ url: PAGE_URL, tree }),
    );

    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({
      code: 'LINKS_ERROR_RESPONSE',
      data: { success: false, targetUrl: PAGE_URL },
    });
    expect(await readLogs()).toMatchObject([{ success: false }]);
  });
});
