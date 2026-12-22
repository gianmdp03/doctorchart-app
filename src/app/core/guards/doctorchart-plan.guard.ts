import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from '../services/auth.service';
import { ServerClockService } from '../services/server-clock.service';

export const doctorchartPlanGuard: CanActivateFn = async (route, state) => {
  const authService = inject(AuthService);
  const router = inject(Router);
  const serverClock = inject(ServerClockService, { optional: true });

  await authService.authReady;

  if (!authService.isLoggedIn()) {
    return router.createUrlTree(['/app/login'], { queryParams: { reason: 'auth_required', returnUrl: state.url } });
  }

  if (authService.hasDoctorchartPlan()) {
    return true;
  }

  // If metadata says the plan is active and only failed against an unsynced local clock,
  // refresh once against the server before blocking access.
  const mod = authService.doctorchartModule?.();
  if (mod?.active && !mod.notExpired && serverClock && !serverClock.synced() && typeof authService.refreshPlan === 'function') {
    await authService.refreshPlan(false).catch(() => undefined);
    if (authService.hasDoctorchartPlan()) {
      return true;
    }
  }

  return router.createUrlTree(['/app/plan-required'], { queryParams: { returnUrl: state.url } });
};

export const doctorchartNoPlanGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.authReady;
  if (!auth.isLoggedIn()) return router.createUrlTree(['/app/login']);
  return auth.hasDoctorchartPlan() ? router.createUrlTree(['/app/dashboard']) : true;
};
