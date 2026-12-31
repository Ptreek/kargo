// Pure long-poll loop, shared by the Edge Function and the timing tests.
// Holds until the token changes or the wait elapses, checking once a
// second. Returns ONLY { token, changed }.
export const normalizeToken = (value) =>
  String(value || '').toLowerCase().replace(/-/g, '');

export async function pollToken({ fetchToken, known, waitMs, sleep, now = Date.now }) {
  const deadline = now() + Math.max(0, waitMs);
  const knownNorm = normalizeToken(known);
  for (;;) {
    const token = await fetchToken();
    const changed = Boolean(knownNorm) && normalizeToken(token) !== knownNorm;
    if (!knownNorm || changed || now() >= deadline) {
      return { token, changed };
    }
    await sleep(Math.min(1000, Math.max(0, deadline - now())));
  }
}
