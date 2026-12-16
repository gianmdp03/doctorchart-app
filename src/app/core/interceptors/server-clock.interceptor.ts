import { HttpErrorResponse, HttpEvent, HttpInterceptorFn, HttpResponse } from '@angular/common/http';
import { inject } from '@angular/core';
import { tap } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ServerClockService } from '../services/server-clock.service';

function isTrustedClockSource(url: string): boolean {
  const apiBase = environment.apiUrl.replace(/\/$/, '');
  if (!apiBase) {
    return url.startsWith('/api/');
  }
  if (url === apiBase || url.startsWith(`${apiBase}/`) || url.startsWith(`${apiBase}?`)) {
    return true;
  }
  try {
    const target = new URL(url, apiBase);
    const trustedOrigin = new URL(apiBase).origin;
    return target.origin === trustedOrigin && target.pathname.startsWith('/api/');
  } catch {
    return false;
  }
}

function extractServerNow(body: unknown): string | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return null;
  }
  const value = (body as { serverNow?: unknown }).serverNow;
  return typeof value === 'string' && value.trim().length > 0 ? value : null;
}

/** Keeps ServerClockService synced from trusted API responses (`serverNow` or HTTP `Date`). */
export const serverClockInterceptor: HttpInterceptorFn = (req, next) => {
  if (!isTrustedClockSource(req.url)) {
    return next(req);
  }
  const serverClock = inject(ServerClockService);
  const syncFrom = (event: HttpEvent<unknown> | HttpErrorResponse): void => {
    if (event instanceof HttpResponse) {
      const serverNow = extractServerNow(event.body);
      if (serverNow && serverClock.syncFromIso(serverNow)) {
        return;
      }
      serverClock.syncFromDateHeader(event.headers.get('Date'));
    } else if (event instanceof HttpErrorResponse) {
      const serverNow = extractServerNow(event.error);
      if (serverNow && serverClock.syncFromIso(serverNow)) {
        return;
      }
      serverClock.syncFromDateHeader(event.headers?.get('Date'));
    }
  };
  return next(req).pipe(
    tap({
      next: (event: HttpEvent<unknown>) => syncFrom(event),
      error: (err: unknown) => {
        if (err instanceof HttpErrorResponse) {
          syncFrom(err);
        }
      },
    }),
  );
};
