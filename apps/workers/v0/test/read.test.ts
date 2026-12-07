import { describe, expect, it } from 'vitest';
import {
  callWorker,
  htmlResponse,
  mockFetch,
  PAGE_URL,
  postJson,
  readLogs,
} from './helpers';

const getPath = `/read?url=${encodeURIComponent(PAGE_URL)}`;

describe('/read', () => {
  it('GET returns the page as markdown', async () => {
    const fetchMock = mockFetch(() => htmlResponse());

    const response = await callWorker(getPath);

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/markdown');
    expect(await response.text()).toContain('enough meaningful words');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('POST returns the page with metadata and markdown', async () => {
    mockFetch(() => htmlResponse());

    const response = await callWorker('/read', postJson({ url: PAGE_URL }));

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      success: true,
      cached: false,
      targetUrl: PAGE_URL,
      title: 'Test article',
      description: 'A page for worker tests',
      markdown: expect.stringContaining('enough meaningful words'),
      metadata: { title: 'Test article', language: 'en' },
    });
  });

  it('serves the second GET from the cache and logs it as cached', async () => {
    const fetchMock = mockFetch(() => htmlResponse());

    const first = await callWorker(getPath);
    const second = await callWorker(getPath);

    expect(await second.text()).toBe(await first.text());
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect((await readLogs()).map((log) => log.cached).sort()).toEqual([
      false,
      true,
    ]);
  });

  it('serves the second POST from the cache', async () => {
    const fetchMock = mockFetch(() => htmlResponse());
    const init = postJson({ url: PAGE_URL });

    const first = await callWorker('/read', init);
    const second = await callWorker('/read', init);

    const firstBody = await first.json<{ requestId: string }>();
    const secondBody = await second.json<{ requestId: string }>();
    expect(secondBody).toMatchObject({ success: true, cached: true });
    expect(secondBody.requestId).not.toBe(firstBody.requestId);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('fetches again when the cache is disabled', async () => {
    const fetchMock = mockFetch(() => htmlResponse());
    const init = postJson({ url: PAGE_URL, cacheOptions: { enabled: false } });

    await callWorker('/read', init);
    await callWorker('/read', init);

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('returns a read error when the page answers 404', async () => {
    const fetchMock = mockFetch(() => htmlResponse('gone', { status: 404 }));

    const response = await callWorker('/read', postJson({ url: PAGE_URL }));

    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({
      code: 'READ_ERROR_RESPONSE',
      data: {
        success: false,
        targetUrl: PAGE_URL,
        error: expect.stringContaining('HTTP status 404'),
      },
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not cache failures', async () => {
    mockFetch(() => htmlResponse('gone', { status: 404 }));
    await callWorker(getPath);
    mockFetch(() => htmlResponse());

    const response = await callWorker(getPath);

    expect(response.status).toBe(200);
  });

  it('rejects content that is not text', async () => {
    mockFetch(
      () =>
        new Response('binary', { headers: { 'content-type': 'image/png' } }),
    );

    const response = await callWorker(getPath);

    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({
      data: { error: expect.stringContaining('"image/png" is not allowed') },
    });
  });

  it('rejects a request without a url before fetching anything', async () => {
    const response = await callWorker('/read');

    expect(response.status).toBe(400);
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });
});
