import { Injectable, signal } from '@angular/core';

/**
 * Tracks the offset between the browser's local wall clock and the server's UTC clock
 * (`offsetMs = clientNow - serverNow`) so lease / entitlement expiration checks never
 * depend on the user's device clock being accurate.
 */
@Injectable({
  providedIn: 'root',
})
export class ServerClockService {
  private readonly offsetMsSignal = signal(0);
  private readonly syncedSignal = signal(false);

  readonly offsetMs = this.offsetMsSignal.asReadonly();
  readonly synced = this.syncedSignal.asReadonly();

  /** Current authoritative server time in epoch milliseconds. */
  now(clientNowMs = Date.now()): number {
    return clientNowMs - this.offsetMsSignal();
  }

  /** Synchronizes from an authoritative server epoch timestamp in ms. */
  sync(serverNowMs: number, clientNowMs = Date.now()): boolean {
    if (!Number.isFinite(serverNowMs) || serverNowMs <= 0 || !Number.isFinite(clientNowMs)) {
      return false;
    }
    this.offsetMsSignal.set(clientNowMs - serverNowMs);
    this.syncedSignal.set(true);
    return true;
  }

  /** Synchronizes from an ISO-8601 server timestamp (e.g. `serverNow`). */
  syncFromIso(iso: string | null | undefined, clientNowMs = Date.now()): boolean {
    if (typeof iso !== 'string' || !iso.trim()) {
      return false;
    }
    return this.sync(Date.parse(iso), clientNowMs);
  }

  /** Synchronizes from an HTTP `Date` response header. */
  syncFromDateHeader(dateHeader: string | null | undefined, clientNowMs = Date.now()): boolean {
    if (typeof dateHeader !== 'string' || !dateHeader.trim()) {
      return false;
    }
    return this.sync(Date.parse(dateHeader), clientNowMs);
  }

  /**
   * Synchronizes from the `iat` claim of a freshly minted JWT (only call right after
   * a live login/refresh response, never for a cached token restored from storage).
   */
  syncFromFreshJwt(accessToken: string | null | undefined, clientNowMs = Date.now()): boolean {
    if (typeof accessToken !== 'string') {
      return false;
    }
    const parts = accessToken.split('.');
    if (parts.length !== 3 || !parts[1]) {
      return false;
    }
    try {
      const normalized = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
      const decoded = atob(padded);
      const payload = JSON.parse(decoded) as { iat?: unknown };
      if (typeof payload.iat !== 'number' || !Number.isFinite(payload.iat) || payload.iat <= 0) {
        return false;
      }
      return this.sync(payload.iat * 1000, clientNowMs);
    } catch {
      return false;
    }
  }

  reset(): void {
    this.offsetMsSignal.set(0);
    this.syncedSignal.set(false);
  }
}
