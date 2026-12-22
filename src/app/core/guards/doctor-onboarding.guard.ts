import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from '../services/auth.service';
import { WorkspaceStore } from '../services/workspace.store';

/** The personal editor is for clinicians; administrators configure specialty defaults in their panel. */
export const doctorWizardGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.authReady;
  return auth.isLoggedIn() && auth.isSuperAdmin() ? router.createUrlTree(['/app/admin/specialties']) : true;
};

export const doctorOnboardingGuard: CanActivateFn = async (route) => {
  const auth = inject(AuthService);
  const workspace = inject(WorkspaceStore);
  const router = inject(Router);
  await auth.authReady;
  if (!auth.isLoggedIn()) return true;
  if (auth.isSuperAdmin()) return router.createUrlTree(['/app/admin/specialties']);
  try {
    if(!route.data['clinicalContext'] && (await workspace.loadContexts()).some(c=>c.ready)) return true;
    const setup = await workspace.loadSetup();
    if (setup?.onboardingCompleted && setup.definition) return true;
    return router.createUrlTree([setup ? '/app/onboarding/setup' : workspace.contexts().length?'/app/specialties':'/app/onboarding/select-specialty'],{queryParams:setup?{specialtyContextId:setup.specialtyContextId}:{}});
  } catch {
    return false;
  }
};

export const preventCompletedOnboardingGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const workspace = inject(WorkspaceStore);
  const router = inject(Router);
  await auth.authReady;
  if (!auth.isLoggedIn()) return true;
  if (auth.isSuperAdmin()) return router.createUrlTree(['/app/admin/specialties']);
  try {
    if((await workspace.loadContexts()).length>1)return router.createUrlTree(['/app/specialties']);
    const setup = await workspace.loadSetup();
    return setup?.onboardingCompleted && setup.definition ? router.createUrlTree(['/app/dashboard']) : true;
  } catch {
    return false;
  }
};
