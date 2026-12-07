import { type NewResponseRecord, responseRecord } from '@deepcrawl/db-d1';
import type { LinksSuccessResponse } from '@deepcrawl/types/routers/links/types';
import type { JoinedRequestPath } from '@deepcrawl/types/routers/logs';
import type { AppVariables, ORPCContext } from '@/lib/context';
import {
  isLinksResponseWithoutTree,
  isLinksResponseWithTree,
} from '@/routers/links/links.processor';
import { getErrorDetails } from '@/utils/error-details';
import { sha256Hash, stableStringify } from '@/utils/hash/hash-tools';
import {
  calculateResponseSize,
  generateResponseHash,
} from '@/utils/hash/response-hash';
import { logDebug, logError } from '@/utils/loggers';
import type { ExtractedDynamicsForHashResult } from '@/utils/tail-jobs/dynamics-handling';
import type { AnyRequestsOptions } from '@/utils/tail-jobs/post-processing';
import { targetUrlHelper } from '@/utils/url/target-url-helper';

interface CreateRequestOptionsHashParams {
  requestOptions: AnyRequestsOptions;
}

interface CreateStableResponseHashParams {
  joinedPath: JoinedRequestPath;
  requestUrl: string;
  optionsHash: string;
  response: ExtractedDynamicsForHashResult['responseForHash'];
  linksRootKey?: string;
}

interface StoreResponseRecordParams {
  joinedPath: JoinedRequestPath;
  requestUrl: string;
  responseContent: ExtractedDynamicsForHashResult['responseForHash'];
  optionsHash: string;
  responseHash: string;
}

/**
 * Response Record Service
 * Handles deduplication and storage of response record for both read and links endpoints
 */
export class ResponseRecordService {
  constructor(
    private db: AppVariables['dbd1'],
    private userId: string | null,
  ) {}

  async createRequestOptionsHash({
    requestOptions,
  }: CreateRequestOptionsHashParams): Promise<string> {
    // metricsOptions are not needed for hashing
    if ('metricsOptions' in requestOptions) {
      const { metricsOptions: _mO, ...rest } = requestOptions;
      return await sha256Hash(stableStringify(rest));
    }

    return await sha256Hash(stableStringify(requestOptions));
  }

  /**
   * Stable response hash policy selector across endpoints.
   * - read-getMarkdown: hash(targetUrl + optionsHash + markdown)
   * - read-readUrl: hash(targetUrl + optionsHash + responseWithoutMetrics)
   * - links-*: hash(linksRootKey + optionsHash + 'links-v1')
   */
  async createStableResponseHash(
    params: CreateStableResponseHashParams,
  ): Promise<string> {
    const { joinedPath, optionsHash, requestUrl, response, linksRootKey } =
      params;
    if (joinedPath.startsWith('links-') && linksRootKey) {
      // links without tree (isTree=false) → response already canonicalized upstream
      if (
        typeof response === 'object' &&
        response !== null &&
        'success' in response &&
        (response as LinksSuccessResponse).success === true &&
        isLinksResponseWithoutTree(response as LinksSuccessResponse)
      ) {
        const canonical = JSON.stringify(response);
        return await sha256Hash(
          `${linksRootKey}|${optionsHash}|links|no-tree|${canonical}`,
        );
      }

      // links with tree: use stripped response content for consistent hashing
      if (
        typeof response === 'object' &&
        response !== null &&
        'success' in response &&
        (response as LinksSuccessResponse).success === true &&
        isLinksResponseWithTree(response as LinksSuccessResponse)
      ) {
        const canonical = JSON.stringify(response);
        return await sha256Hash(
          `${linksRootKey}|${optionsHash}|links|with-tree|${canonical}`,
        );
      }
      // fallback for non-success responses: stable key only
      return await sha256Hash(`${linksRootKey}|${optionsHash}|links`);
    }

    const targetUrl =
      typeof response === 'object'
        ? response.targetUrl
        : targetUrlHelper(requestUrl, true);
    return await generateResponseHash(targetUrl, optionsHash, response);
  }

  /**
   * Store response record with deduplication.
   * Never throws: returns false when the response could not be stored, so the
   * caller can still write the activity log without a reference to it.
   */
  async storeResponseRecord(
    params: StoreResponseRecordParams,
  ): Promise<boolean> {
    const {
      joinedPath,
      responseContent,
      requestUrl,
      optionsHash,
      responseHash,
    } = params;

    try {
      const responseSize = calculateResponseSize(responseContent);
      const newResponse: NewResponseRecord = {
        path: joinedPath,
        responseContent,
        responseHash,
        optionsHash,
        responseSize,
        updatedBy: this.userId,
      };

      // One statement, so an identical concurrent request or the retention
      // cleanup cannot get in between a lookup and the write.
      // On conflict only the timestamp changes: never overwrite responseContent,
      // it would corrupt data authenticity.
      await this.db
        .insert(responseRecord)
        .values(newResponse)
        .onConflictDoUpdate({
          target: responseRecord.responseHash,
          set: {
            updatedAt: new Date().toISOString(),
            updatedBy: this.userId,
          },
        });

      logDebug('[ResponseRecordService] ✅ Response record stored', {
        responseHash,
        requestUrl,
        responseSize,
      });
      return true;
    } catch (error) {
      logError('[ResponseRecordService] ❌ Response record storage failed', {
        responseHash,
        requestUrl,
        optionsHash,
        ...getErrorDetails(error),
      });
      return false;
    }
  }
}

/**
 * Factory function to create ResponseRecordService instance
 */
export function createResponseRecordService(
  c: ORPCContext,
): ResponseRecordService {
  const db = c.var.dbd1;
  const userId = c.var.session?.user?.id ?? null;
  return new ResponseRecordService(db, userId);
}
