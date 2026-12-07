// Bearer-token lock: hashed token storage, constant-time comparison, and a per-minute rate limit.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export function generateToken() {
  // 32 random bytes = 256 bits, base64url encoded (43 characters).
  return randomBytes(32).toString("base64url");
}

export function hashToken(token) {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

// Both sides are hashed first, so the comparison always runs on equal-length buffers
// and timingSafeEqual does the work in constant time.
export function tokenMatchesHash(presentedToken, expectedHashHex) {
  if (typeof presentedToken !== "string" || presentedToken.length === 0) return false;
  if (!/^[0-9a-f]{64}$/u.test(expectedHashHex)) return false;
  const presented = Buffer.from(hashToken(presentedToken), "hex");
  const expected = Buffer.from(expectedHashHex, "hex");
  return timingSafeEqual(presented, expected);
}

export function bearerTokenFrom(headerValue) {
  if (typeof headerValue !== "string") return undefined;
  const match = /^Bearer\s+(\S+)$/iu.exec(headerValue.trim());
  return match ? match[1] : undefined;
}

// Fixed-window limiter: at most `limit` requests per key per 60 seconds.
export class MinuteRateLimiter {
  constructor(limit, now = () => Date.now()) {
    this.limit = limit;
    this.now = now;
    this.windows = new Map();
  }

  allow(key) {
    const nowMs = this.now();
    const windowStart = Math.floor(nowMs / 60_000) * 60_000;
    // Drop stale windows so the map stays small.
    if (this.windows.size > 1000) {
      for (const [name, window] of this.windows) {
        if (window.start !== windowStart) this.windows.delete(name);
      }
    }
    const current = this.windows.get(key);
    if (!current || current.start !== windowStart) {
      this.windows.set(key, { start: windowStart, count: 1 });
      return { allowed: true, retryAfterSeconds: 0 };
    }
    if (current.count >= this.limit) {
      const retryAfterSeconds = Math.max(1, Math.ceil((windowStart + 60_000 - nowMs) / 1000));
      return { allowed: false, retryAfterSeconds };
    }
    current.count += 1;
    return { allowed: true, retryAfterSeconds: 0 };
  }
}
