import { checkVercel } from "../app/server/mongo-config.ts";

try {
  await checkVercel(process.env);
  console.log(
    "Vercel settings validated locally. Database connectivity was not tested.",
  );
  if (!process.env.CRON_SECRET)
    console.warn("CRON_SECRET is unset. Scheduled notifications are disabled.");
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
