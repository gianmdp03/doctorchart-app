import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, throwError } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AuthService } from '../services/auth.service';

/** Refreshes session claims immediately when the backend reports an expired/missing plan. */
export const planExpiryInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthService);
  const apiBase = environment.apiUrl.replace(/\/$/, '');
  const isStaffApi = req.url.startsWith(`${apiBase}/staff`) || req.url.includes('/api/doctorchart/staff');
  const isClinicalApi = !isStaffApi && (req.url === apiBase || req.url.startsWith(`${apiBase}/`) || req.url.startsWith(`${apiBase}?`));

  return next(req).pipe(
    catchError((error: unknown) => {
      if (isClinicalApi && error instanceof HttpErrorResponse && error.status === 403) {
        const code = (error.error as { code?: unknown } | null)?.code;
        if (code === 'DOCTORCHART_PLAN_REQUIRED') {
          void auth.refreshPlan().catch(() => undefined);
        }
      }
      return throwError(() => error);
    }),
  );
};
