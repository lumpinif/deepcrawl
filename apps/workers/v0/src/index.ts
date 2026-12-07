import app from './app';
import { runHealthCheck } from './scheduled/health-check';
import { cleanUpResponseRecords } from './scheduled/response-retention';

export default {
  fetch: app.fetch,
  scheduled: async (controller, env, ctx) => {
    try {
      await cleanUpResponseRecords(env, controller.scheduledTime);
    } catch (error) {
      await runHealthCheck(env, ctx, { hasCleanupFailed: true });
      // Rethrow so the cron run is recorded as failed.
      throw error;
    }
    await runHealthCheck(env, ctx, { hasCleanupFailed: false });
  },
} satisfies ExportedHandler<CloudflareBindings>;
