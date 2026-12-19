import { schedulerTick } from "./jobs";

const cache = globalThis as unknown as { holdingsWatchTimer?: ReturnType<typeof setInterval> };

export function startScheduler() {
  if (cache.holdingsWatchTimer) return;
  const tick = () => {
    schedulerTick().catch((error: unknown) => {
      const message = error instanceof Error ? error.message : "调度失败";
      console.error("holdings-watch scheduler:", message);
    });
  };
  tick();
  cache.holdingsWatchTimer = setInterval(tick, 20_000);
}
