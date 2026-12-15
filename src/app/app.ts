import { afterNextRender, Component, computed, DestroyRef, effect, ElementRef, EnvironmentInjector, inject, PendingTasks, untracked } from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterOutlet } from '@angular/router';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { filter, map } from 'rxjs';
import { AuthService } from './core/services/auth.service';
import { ThemeService } from './core/services/theme.service';
import { ScrollToTopComponent } from './components/scroll-to-top/scroll-to-top.component';
import { PrivateShellComponent } from './layout/private-shell/private-shell.component';
import { InteractionStatusComponent } from './components/interaction-status.component';
import { FEATURE_FLAGS } from './core/config/feature-flags';
import { ThemeToggleComponent } from './shared/components/theme-toggle/theme-toggle.component';

// The prerendered root is anonymous; a restored browser session can select a
// different layout before hydration claims its views. Recreate this boundary
// instead of leaving unclaimed public DOM alongside the private workspace.
@Component({ selector: 'app-root', host: { ngSkipHydration: 'true' }, imports: [RouterLink, RouterOutlet, ScrollToTopComponent, PrivateShellComponent, InteractionStatusComponent, ThemeToggleComponent], templateUrl: './app.html', styleUrl: './app.css' })
export class App {
  private readonly theme = inject(ThemeService);
  readonly authService = inject(AuthService);
  private readonly router = inject(Router);
  private readonly injector = inject(EnvironmentInjector);
  private readonly pendingTasks = inject(PendingTasks);
  private readonly destroyRef = inject(DestroyRef);
  private readonly entryPath = typeof window === 'undefined' ? '/' : window.location.pathname+window.location.search+window.location.hash;
  private coordinatorLoading = false;
  // Recreate the routed view only when the account or administrative role changes.
  readonly sessionViews = computed(() => [{
    key: JSON.stringify([this.authService.currentUser()?.id ?? null, this.authService.isSuperAdmin()]),
  }]);
  private readonly pageUrl = toSignal(this.router.events.pipe(filter((event): event is NavigationEnd => event instanceof NavigationEnd), map(event => event.urlAfterRedirects)), { initialValue: this.entryPath, equal: () => false });
  readonly isStaffPage = computed(() => {
    const path = this.pageUrl().split(/[?#]/)[0];
    return path === '/staff' || path.startsWith('/staff/');
  });
  readonly isCustomerAccount = computed(() => /^\/(?:account|support|forgot-password|reset-password|email-change-success)(?:[/?#]|$)/.test(this.pageUrl()));
 readonly isPublicAppointmentsPage=computed(()=>{
   const path=this.pageUrl().split(/[?#]/)[0];
   return (FEATURE_FLAGS.PUBLIC_APPOINTMENTS_ENABLED && path==='/') || /^\/appointments(?:\/[^/]+)?$/.test(path);
 });
 readonly isPublicPage = computed(() => this.isPublicAppointmentsPage() || ['/', '/professionals', '/login', '/register', '/register/confirmed', '/pricing', '/terms', '/privacy', '/withdrawal', '/404'].includes(this.pageUrl().split(/[?#]/)[0]) || this.router.routerState.snapshot.root.firstChild?.routeConfig?.path === '**');
  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef);
    this.router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(event => {
      const previous = this.router.lastSuccessfulNavigation()?.previousNavigation?.finalUrl;
      const next = this.router.parseUrl(event.urlAfterRedirects);
      if (!previous || next.fragment) return;
      const previousPath = previous.toString().split(/[?#]/)[0];
      const nextPath = event.urlAfterRedirects.split(/[?#]/)[0];
      if (previousPath === nextPath && previous.queryParams['specialtyContextId'] === next.queryParams['specialtyContextId']) return;
      afterNextRender(() => {
        const main = host.nativeElement.querySelector<HTMLElement>('main');
        if (!main) return;
        const target = main.querySelector<HTMLElement>('h1') ?? main;
        target.tabIndex = -1;
        target.focus();
      }, { injector: this.injector });
    });
    effect(() => {
      if (this.isCustomerAccount() || this.isStaffPage() || this.isPublicAppointmentsPage() || !this.authService.currentUser() || this.coordinatorLoading) return;
      this.coordinatorLoading = true;
      untracked(() => this.pendingTasks.run(async () => {
        try {
          const { SessionCoordinatorService } = await import('./core/services/session-coordinator.service');
          if (!this.destroyRef.destroyed) this.injector.get(SessionCoordinatorService).setEntryPath(this.entryPath);
        } catch { this.coordinatorLoading = false; }
      }));
    });
  }
}
