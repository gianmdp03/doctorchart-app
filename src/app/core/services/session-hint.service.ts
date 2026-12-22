import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { Injectable, PLATFORM_ID, inject } from '@angular/core';

export type SessionHintValue = 'doctor' | 'staff' | 'admin';

export const SESSION_HINT_COOKIE = 'dc_session_hint';
const VALID_HINTS = new Set<SessionHintValue>(['doctor', 'staff', 'admin']);
const HINT_MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 days (purely indicative; never authoritative)

/**
 * Manages the host-only, non-sensitive `dc_session_hint` cookie used by the Edge Router
 * to redirect signed-in users from the commercial landing page to `/app/*`.
 *
 * Security invariants:
 * - Never contains JWTs, credentials, or PII (only 'doctor' | 'staff' | 'admin').
 * - Host-only (no `Domain` attribute), `Path=/`, `SameSite=Lax`, `Secure` on HTTPS.
 * - Never used for authorization; guards and backend enforce real auth.
 *
 * Dual-session precedence: `admin` > `doctor` > `staff`.
 * Checking or clearing one auth mechanism never erases an active hint belonging to the other.
 */
@Injectable({ providedIn: 'root' })
export class SessionHintService {
  private readonly document = inject(DOCUMENT);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  private doctorHint: 'admin' | 'doctor' | null = null;
  private staffActive: boolean | null = null;

  readHint(): SessionHintValue | null {
    if (!this.isBrowser) return null;
    const raw = this.document.cookie || '';
    for (const part of raw.split(';')) {
      const [key, ...rest] = part.trim().split('=');
      if (key === SESSION_HINT_COOKIE) {
        const value = decodeURIComponent(rest.join('=').trim()) as SessionHintValue;
        return VALID_HINTS.has(value) ? value : null;
      }
    }
    return null;
  }

  syncDoctorSession(role: 'admin' | 'doctor' | null): void {
    this.doctorHint = role;
    if (role) {
      this.writeCookie(role);
      return;
    }
    if (this.staffActive === true) {
      this.writeCookie('staff');
      return;
    }
    // Preserve an existing staff hint when Supabase has no doctor session in this browser.
    const existing = this.readHint();
    if (existing === 'doctor' || existing === 'admin') {
      this.clearCookie();
    }
  }

  syncStaffSession(active: boolean): void {
    this.staffActive = active;
    if (this.doctorHint) {
      // Doctor/admin takes precedence when both sessions coexist in the same browser.
      this.writeCookie(this.doctorHint);
      return;
    }
    if (active) {
      this.writeCookie('staff');
      return;
    }
    // Only clear if the current hint belongs to staff; never wipe a doctor/admin hint.
    if (this.readHint() === 'staff') {
      this.clearCookie();
    }
  }

  private writeCookie(value: SessionHintValue): void {
    if (!this.isBrowser) return;
    const secure = this.document.location?.protocol === 'https:' ? '; Secure' : '';
    this.document.cookie = `${SESSION_HINT_COOKIE}=${value}; Path=/; Max-Age=${HINT_MAX_AGE_SECONDS}; SameSite=Lax${secure}`;
  }

  private clearCookie(): void {
    if (!this.isBrowser) return;
    const secure = this.document.location?.protocol === 'https:' ? '; Secure' : '';
    this.document.cookie = `${SESSION_HINT_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax${secure}`;
  }
}
