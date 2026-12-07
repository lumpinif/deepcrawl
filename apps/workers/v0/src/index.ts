import app from './app';
import { cleanUpResponseRecords } from './scheduled/response-retention';

export default {
  fetch: app.fetch,
  scheduled: (controller, env) =>
    cleanUpResponseRecords(env, controller.scheduledTime),
} satisfies ExportedHandler<CloudflareBindings>;
