import app from './app';
import { cleanUpResponseRecords } from './scheduled/response-retention';
import { runWeeklyCheck, WEEKLY_CHECK_CRON } from './scheduled/weekly-check';

export default {
  fetch: app.fetch,
  scheduled: (controller, env) =>
    controller.cron === WEEKLY_CHECK_CRON
      ? runWeeklyCheck(env, controller.scheduledTime)
      : cleanUpResponseRecords(env, controller.scheduledTime),
} satisfies ExportedHandler<CloudflareBindings>;
