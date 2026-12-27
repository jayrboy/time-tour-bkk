import { isVercel } from "./app/server/hosting";

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    if (
      process.env.NEXT_PHASE === "phase-production-build" ||
      isVercel() ||
      process.env.TTB_DISABLE_WORKER === "1"
    )
      return;
    const { processNotifications } = await import("./app/server/notifications");
    startWorker(processNotifications);
  }
}
function startWorker(processNotifications: () => Promise<void>) {
  const runtime = globalThis as typeof globalThis & {
    ttbWorker?: NodeJS.Timeout;
  };
  if (runtime.ttbWorker) clearInterval(runtime.ttbWorker);
  let running = false;
  async function tick() {
    if (running) return;
    running = true;
    try {
      await processNotifications();
    } catch {
      console.warn("UAT notification processing unavailable; will retry.");
    } finally {
      running = false;
    }
  }
  runtime.ttbWorker = setInterval(tick, 15000);
  runtime.ttbWorker.unref();
}
