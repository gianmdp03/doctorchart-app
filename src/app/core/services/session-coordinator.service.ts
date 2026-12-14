import { DestroyRef, effect, inject, Injectable, untracked } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from './auth.service';
import { ActivePatientService } from './active-patient.service';
import { ClinicalEncounterService } from './clinical-encounter.service';
import { DoctorProfileService } from './doctor-profile.service';
import { WorkspaceStore } from './workspace.store';

@Injectable({ providedIn: 'root' })
export class SessionCoordinatorService {
  readonly authService = inject(AuthService);
  readonly doctorProfileService = inject(DoctorProfileService);
  readonly workspaceStore = inject(WorkspaceStore);
  private readonly router = inject(Router);
  private readonly activePatient = inject(ActivePatientService);
  private readonly clinicalEncounters = inject(ClinicalEncounterService);
  private readonly destroyRef = inject(DestroyRef);
  private identity: string | null = null;
  private adminIdentity = false;
  private planActive = false;
  private entryPath = '/';
  private setupRetryTimer: ReturnType<typeof setTimeout> | null = null;
  private setupRetryCount = 0;
  private readonly onOnlineRetry = () => {
    if (this.setupRetryCount > 0 && this.authService.hasDoctorchartPlan() && !this.authService.isSuperAdmin()) {
      this.clearSetupRetry();
      void this.loadIdentity();
    }
  };
  setEntryPath(path: string): void { this.entryPath = path; }

  private clearSetupRetry(): void {
    if (this.setupRetryTimer !== null) {
      clearTimeout(this.setupRetryTimer);
      this.setupRetryTimer = null;
    }
  }

  private scheduleSetupRetry(identity: string): void {
    if (this.setupRetryCount >= 8) return;
    this.clearSetupRetry();
    const delays = [1_500, 3_000, 5_000, 10_000, 15_000];
    const delay = delays[Math.min(this.setupRetryCount, delays.length - 1)];
    this.setupRetryCount += 1;
    this.setupRetryTimer = setTimeout(() => {
      this.setupRetryTimer = null;
      if (
        this.authService.currentUser()?.id === identity &&
        this.authService.hasDoctorchartPlan() &&
        !this.authService.isSuperAdmin()
      ) {
        void this.loadIdentity();
      }
    }, delay);
  }

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.onOnlineRetry);
    }
    this.destroyRef.onDestroy(() => {
      this.clearSetupRetry();
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', this.onOnlineRetry);
      }
    });
    effect(() => {
      const identity = this.authService.currentUser()?.id ?? null;
      const adminIdentity = this.authService.isSuperAdmin();
      const planActive = this.authService.hasDoctorchartPlan();
      if (identity === this.identity && adminIdentity === this.adminIdentity && planActive === this.planActive) return;
      this.identity = identity;
      this.adminIdentity = adminIdentity;
      this.planActive = planActive;
      untracked(() => {
        this.clearSetupRetry();
        this.setupRetryCount = 0;
        if (adminIdentity || !planActive) this.activePatient.clear();
        this.clinicalEncounters.clear();
        this.doctorProfileService.clearProfile();
        this.workspaceStore.bindSession(identity, adminIdentity, planActive);
        if (identity && adminIdentity) {
          const path = this.router.url.split(/[?#]/)[0];
          const sharedAccount = /^\/(?:account|support|forgot-password|reset-password|email-change-success)(?:\/|$)/.test(path);
          if (!sharedAccount && !['/', '/professionals', '/register', '/register/confirmed', '/pricing', '/terms', '/privacy', '/withdrawal', '/404'].includes(path) && this.router.routerState.snapshot.root.firstChild?.routeConfig?.path !== '**') {
            void this.router.navigate(['/admin/specialties']).catch(() => undefined);
          }
        } else if (identity && planActive) {
          void this.loadIdentity();
          if (this.router.url.startsWith('/admin/')) void this.router.navigate(['/dashboard']).catch(() => undefined);
        }
      });
    });
    effect(() => {
      if (this.authService.currentUser()?.id && this.authService.hasDoctorchartPlan() && !this.authService.isSuperAdmin() && this.workspaceStore.isOnboardingCompleted()
        && !this.workspaceStore.preferences() && !this.workspaceStore.preferencesError()
        && !this.workspaceStore.isLoading()) {
        untracked(() => { void this.workspaceStore.loadPreferences().catch(() => undefined); });
      }
    });
  }

  private async loadIdentity(): Promise<void> {
    const identity = this.authService.currentUser()?.id;
    const results = await Promise.allSettled([
      this.doctorProfileService.loadProfile(),
      this.workspaceStore.loadSetup().then(setup => setup ? this.workspaceStore.loadPreferences() : null),
    ]);
    if (!identity || identity !== this.authService.currentUser()?.id || !this.authService.hasDoctorchartPlan() || this.authService.isSuperAdmin()) {
      return;
    }
    if (results.some(result => result.status === 'rejected')) {
      this.scheduleSetupRetry(identity);
      return;
    }
    this.clearSetupRetry();
    this.setupRetryCount = 0;
    // Resume a cancelled initial navigation without replacing its requested medical route.
    const path = this.router.url.split(/[?#]/)[0];
    const restoringPrivateEntry = path === '/' && !['/', '/professionals', '/login'].includes(this.entryPath)
      && !this.router.lastSuccessfulNavigation();
    if ((path === '/login' || restoringPrivateEntry) && !this.router.currentNavigation()) {
      const requested = this.router.parseUrl(this.router.url).queryParams['returnUrl'];
      const validRequested =
        typeof requested === 'string' &&
        requested.startsWith('/') &&
        !requested.startsWith('//') &&
        !/[\\\u0000-\u001f\u007f]/.test(requested) &&
        !['/', '/login'].includes(requested.split(/[?#]/)[0]);
      const safeEntry =
        this.entryPath.startsWith('/') &&
        !this.entryPath.startsWith('//') &&
        !/[\\\u0000-\u001f\u007f]/.test(this.entryPath) &&
        !['/', '/login'].includes(this.entryPath);
      const target = validRequested ? requested : safeEntry ? this.entryPath : '/dashboard';
      await this.router.navigateByUrl(target).catch(() => undefined);
    }
  }

  retrySetup(): void { if (this.authService.hasDoctorchartPlan() && !this.authService.isSuperAdmin()) void this.loadIdentity(); }
}
