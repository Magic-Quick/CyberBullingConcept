// Keeps the phone's screen on while the player is in the game. The system drops
// the lock whenever the page is hidden, so it is requested again on return. Some
// browsers want a tap first: after a refusal the next tap repeats the request.
// Without support, or when the battery is low, the game simply goes on.
export function createWakeLock({ nav = navigator, doc = document } = {}) {
  let wanted = false;
  let busy = false;
  let lock = null;

  async function request() {
    if (!wanted || busy || (lock && !lock.released) || doc.visibilityState !== 'visible' || !nav.wakeLock) return;
    busy = true;
    try { lock = await nav.wakeLock.request('screen'); } catch {}
    busy = false;
    if (!wanted) release();
  }
  function release() {
    lock?.release().catch(() => {});
    lock = null;
  }
  for (const event of ['visibilitychange', 'pointerup']) doc.addEventListener(event, request);

  return {
    on() { wanted = true; request(); },
    off() { wanted = false; release(); },
  };
}
