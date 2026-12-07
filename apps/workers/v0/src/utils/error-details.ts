const MAX_MESSAGE_LENGTH = 1000;
const MAX_CAUSE_DEPTH = 5;

/**
 * Drizzle wraps driver errors in "Failed query: <sql>\nparams: <values>". The
 * values hold whole response bodies, so keep only the statement.
 */
function toLogMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.split('\nparams: ', 1)[0].slice(0, MAX_MESSAGE_LENGTH);
}

/**
 * Flatten an error and its `cause` chain into plain strings for logging.
 * Workers Logs does not print `cause`, which is where Drizzle keeps the actual
 * D1 error (for example "D1_ERROR: Exceeded maximum DB size").
 */
export function getErrorDetails(error: unknown): {
  error: string;
  causes: string[];
} {
  const causes: string[] = [];
  let current = error instanceof Error ? error.cause : undefined;

  while (current !== undefined && causes.length < MAX_CAUSE_DEPTH) {
    causes.push(toLogMessage(current));
    current = current instanceof Error ? current.cause : undefined;
  }

  return { error: toLogMessage(error), causes };
}
