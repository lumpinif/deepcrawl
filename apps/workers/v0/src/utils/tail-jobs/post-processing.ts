import type {
  ExtractLinksOptions,
  GetLinksOptions,
  GetMarkdownOptions,
  ReadUrlOptions,
} from '@deepcrawl/contracts';
import type {
  LinksErrorResponse,
  LinksSuccessResponse,
} from '@deepcrawl/types/routers/links/types';
import type { JoinedRequestPath } from '@deepcrawl/types/routers/logs';
import type {
  ReadErrorResponse,
  ReadStringResponse,
  ReadSuccessResponse,
} from '@deepcrawl/types/routers/read/types';
import type { ORPCContext } from '@/lib/context';
import { recordFailure } from '@/scheduled/failure-records';
import { createActivityLogger } from '@/services/analytics/activity-logger.service';
import { createResponseRecordService } from '@/services/response/response-record.service';
import { getErrorDetails } from '@/utils/error-details';
import { logError } from '@/utils/loggers';
import { extractDynamicsForHash } from './dynamics-handling';

export type AnyRequestsOptions =
  | GetMarkdownOptions
  | ReadUrlOptions
  | GetLinksOptions
  | ExtractLinksOptions;

export interface PostProcessingParamsBase {
  path: readonly string[];
  requestUrl: string;
  requestOptions: AnyRequestsOptions; // all kinds of options unified together
  startedAt: number;
  requestTimestamp: string;
  success: boolean;
}

export interface PostProcessingParamsSuccess extends PostProcessingParamsBase {
  success: true;
  response: ReadStringResponse | ReadSuccessResponse | LinksSuccessResponse;
}

export interface PostProcessingParamsFailure extends PostProcessingParamsBase {
  success: false;
  response: ReadErrorResponse | LinksErrorResponse;
}

export type PostProcessingParams =
  | PostProcessingParamsFailure
  | PostProcessingParamsSuccess;

export function schedulePostProcessing(
  c: ORPCContext,
  params: PostProcessingParams,
): void {
  const resolveBool = (
    value: string | boolean | undefined,
    fallback: boolean,
  ) => {
    if (value === undefined) {
      return fallback;
    }
    if (typeof value === 'boolean') {
      return value;
    }
    const normalized = value.trim().toLowerCase();
    if (!normalized) {
      return fallback;
    }
    return ['1', 'true', 'yes', 'y', 'on'].includes(normalized);
  };

  const enableActivityLogs = resolveBool(c.env.ENABLE_ACTIVITY_LOGS, true);
  if (!enableActivityLogs) {
    return;
  }

  const {
    path, // string[] such as [ 'read', 'getMarkdown' ]
    requestUrl,
    requestOptions,
    success,
    response, // full response, when success is true, getMarkdown (ReadStringResponse), readUrl (ReadSuccessResponse), getLinks (LinksSuccessResponse), extractLinks (LinksSuccessResponse), when success is false, ReadErrorResponse, LinksErrorResponse
    startedAt,
    requestTimestamp,
  } = params;

  const joinedPath = path.join('-') as JoinedRequestPath; // such as [ 'read', 'getMarkdown' ] => 'read-getMarkdown'

  const activityLogger = createActivityLogger(c);
  const responseRecordService = createResponseRecordService(c);

  const isGetMarkdown = path[0] === 'read' && path[1] === 'getMarkdown';

  c.executionCtx.waitUntil(
    (async () => {
      try {
        // create request options hash
        const optionsHash =
          await responseRecordService.createRequestOptionsHash({
            requestOptions,
          });

        // derive responseForHash and dynamics for activity metadata
        const { responseForHash, dynamics } = extractDynamicsForHash({
          path,
          response,
          success,
        });

        // create response hash (stable strategy for links)
        const responseHash =
          await responseRecordService.createStableResponseHash({
            joinedPath,
            optionsHash,
            requestUrl,
            response: isGetMarkdown ? response : responseForHash,
            linksRootKey: c.linksRootKey,
          });

        // store response record only if success is true
        const isResponseStored =
          success &&
          (await responseRecordService.storeResponseRecord({
            joinedPath,
            optionsHash,
            requestUrl,
            responseHash,
            responseContent: isGetMarkdown ? response : responseForHash, // store canonical content for dedup
          }));

        if (success && !isResponseStored) {
          await recordFailure(c.env, 'response-storage');
        }

        // log activity
        const isLogged = await activityLogger.logActivity({
          path: joinedPath,
          requestId: c.var.requestId, // requestId is the same as the activity log id, use this instead of response.requestId since getMarkdown response doesn't have requestId
          success,
          cached: c.cacheHit,
          requestTimestamp: dynamics?.timestamp ?? requestTimestamp,
          requestUrl,
          requestOptions,
          executionTimeMs: performance.now() - startedAt,
          responseHash: isResponseStored ? responseHash : null, // foreign key: null if there is no stored response
          /* dynamic response data fields such as metrics or full error response if success is false */
          responseMetadata: success ? (dynamics ?? null) : response,
          error: success ? undefined : response,
        });
        if (!isLogged) {
          await recordFailure(c.env, 'activity-log');
        }
      } catch (err) {
        logError(
          `[${joinedPath} Post-processing] failed`,
          getErrorDetails(err),
        );
        await recordFailure(c.env, 'activity-log');
      }
    })(),
  );
}
