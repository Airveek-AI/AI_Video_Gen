// Asks the wake service to start the editing server, which turns itself off when it is idle.
// Best effort: it never throws. A video stays in the queue and is edited on the next start anyway.
export async function wakeEngine(url: string, secret: string, fetchImpl: typeof fetch = fetch): Promise<boolean> {
  try {
    // The service answers once the server runs; it tries for two minutes.
    const response = await fetchImpl(url, {
      method: "POST", headers: { Authorization: `Bearer ${secret}` }, signal: AbortSignal.timeout(135_000),
    });
    await response.body?.cancel();
    if (!response.ok) console.error(`Engine wake failed (HTTP ${response.status})`);
    return response.ok;
  } catch {
    console.error("Engine wake failed");
    return false;
  }
}
