// Schedules non-overlapping lease renewals and exposes an idempotent stop function.
export function startLeaseHeartbeat(heartbeat, onFailure, intervalMs = 60_000) {
  if (typeof heartbeat !== 'function' || typeof onFailure !== 'function') throw new TypeError('heartbeat and onFailure must be functions');
  if (!Number.isSafeInteger(intervalMs) || intervalMs < 1000) throw new RangeError('intervalMs must be at least 1000ms');
  let stopped = false;
  let timer;
  const schedule = () => {
    if (stopped) return;
    timer = setTimeout(async () => {
      if (stopped) return;
      try {
        await heartbeat();
        schedule();
      } catch (error) {
        stopped = true;
        onFailure(error);
      }
    }, intervalMs);
  };
  schedule();
  return () => {
    if (stopped) return;
    stopped = true;
    clearTimeout(timer);
  };
}
