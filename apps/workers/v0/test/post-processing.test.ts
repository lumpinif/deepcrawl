import { describe, expect, it } from 'vitest';
import {
  callWorker,
  consoleError,
  failInserts,
  htmlResponse,
  mockFetch,
  PAGE_URL,
  postJson,
  readLogs,
  readStoredResponses,
} from './helpers';

const getPath = `/read?url=${encodeURIComponent(PAGE_URL)}`;

describe('post-processing', () => {
  it('stores the response and links the activity log to it', async () => {
    mockFetch(() => htmlResponse());

    await callWorker('/read', postJson({ url: PAGE_URL }));

    const [stored] = await readStoredResponses();
    expect(stored).toMatchObject({ path: 'read-readUrl' });
    expect(await readLogs()).toMatchObject([
      {
        path: 'read-readUrl',
        success: true,
        requestUrl: PAGE_URL,
        responseHash: stored.responseHash,
      },
    ]);
  });

  it('stores identical responses once', async () => {
    mockFetch(() => htmlResponse());

    await callWorker(getPath);
    await callWorker(getPath);

    expect(await readStoredResponses()).toHaveLength(1);
    expect(await readLogs()).toHaveLength(2);
  });

  it.each([
    ['read-getMarkdown', getPath, {}],
    ['read-readUrl', '/read', postJson({ url: PAGE_URL })],
    ['links-extractLinks', '/links', postJson({ url: PAGE_URL })],
  ])('still logs %s when storing the response fails', async (path, requestPath, init) => {
    mockFetch(() => htmlResponse());
    await failInserts('response_record');

    const response = await callWorker(requestPath, init);

    expect(response.status).toBe(200);
    expect(await readStoredResponses()).toEqual([]);
    expect(await readLogs()).toMatchObject([
      { path, success: true, responseHash: null },
    ]);
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining('Response record storage failed'),
      expect.objectContaining({
        causes: expect.arrayContaining([
          expect.stringContaining('Exceeded maximum DB size'),
        ]),
      }),
    );
  });

  it('still answers when the activity log cannot be written', async () => {
    mockFetch(() => htmlResponse());
    await failInserts('activity_log');

    const response = await callWorker(getPath);

    expect(response.status).toBe(200);
    expect(await readLogs()).toEqual([]);
    expect(consoleError).toHaveBeenCalledWith(
      '[ActivityLogger] Failed to log activity',
      expect.objectContaining({ path: 'read-getMarkdown' }),
    );
  });

  it('logs a failed request without storing a response', async () => {
    mockFetch(() => htmlResponse('gone', { status: 404 }));

    await callWorker(getPath);

    expect(await readStoredResponses()).toEqual([]);
    expect(await readLogs()).toMatchObject([
      {
        success: false,
        responseHash: null,
        error: { error: expect.stringContaining('HTTP status 404') },
      },
    ]);
  });

  it('writes nothing when activity logs are disabled', async () => {
    mockFetch(() => htmlResponse());

    await callWorker(
      getPath,
      {},
      { AUTH_MODE: 'none', ENABLE_ACTIVITY_LOGS: 'false' },
    );

    expect(await readLogs()).toEqual([]);
    expect(await readStoredResponses()).toEqual([]);
  });
});
