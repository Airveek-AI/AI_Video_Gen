export const OTP_COOLDOWN_SECONDS = 60;

export function getOtpRetrySeconds(message: string) {
  // Supabase describes the remaining per-user interval in the Auth error.
  const seconds = Number(/after\s+(\d+)\s+seconds?\b/i.exec(message)?.[1]);
  return Number.isInteger(seconds) && seconds > 0 && seconds <= 32767 ? seconds : undefined;
}

export function createOtpCooldowns(now = Date.now) {
  const pending = new Set<string>();
  const deadlines = new Map<string, number>();
  const key = (email: string) => email.trim().toLowerCase();

  function read(email: string) {
    const address = key(email);
    const expiry = deadlines.get(address) ?? 0;
    const remaining = Math.max(0, Math.ceil((expiry - now()) / 1000));
    if (!remaining && expiry) deadlines.delete(address);
    return { pending: pending.has(address), remaining };
  }

  return {
    read,
    begin(email: string) {
      const state = read(email);
      if (state.pending || state.remaining) return false;
      pending.add(key(email));
      return true;
    },
    finish(email: string, delaySeconds = 0, since = now()) {
      pending.delete(key(email));
      // Remove expired entries, and store no OTP or session data.
      const time = now();
      for (const [address, expiry] of deadlines) {
        if (expiry <= time) deadlines.delete(address);
      }
      if (delaySeconds > 0) {
        const expiry = since + delaySeconds * 1000;
        if (expiry > time) deadlines.set(key(email), expiry);
      }
    },
  };
}

// Tab-local and intentionally independent of the auth modal and signed-in session.
export const otpCooldowns = createOtpCooldowns();
