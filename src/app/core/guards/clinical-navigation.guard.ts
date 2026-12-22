import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from '../services/auth.service';
import { WorkspaceStore } from '../services/workspace.store';
import { ClinicalNavigationId } from '../models/specialty-experience.model';

/** Availability of a specialty screen, independent of patient authorization in backend services. */
export const clinicalNavigationGuard = (entry: ClinicalNavigationId): CanActivateFn => async () => {
  const auth = inject(AuthService);
  const workspace = inject(WorkspaceStore);
  const router = inject(Router);
  await auth.authReady;
  if (!auth.isLoggedIn()) return true;
  if (auth.isSuperAdmin()) return router.createUrlTree(['/app/admin/specialties']);
  try {
    const setup = await workspace.loadSetup();
    if (!setup?.onboardingCompleted) return router.createUrlTree([setup ? '/app/onboarding/setup' : '/app/onboarding/select-specialty']);
    return setup.experience.navigation.includes(entry) ? true : router.createUrlTree(['/app/dashboard']);
  } catch { return false; }
};
