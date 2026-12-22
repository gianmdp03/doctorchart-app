import { afterNextRender, Component, computed, DestroyRef, effect, ElementRef, EnvironmentInjector, inject, PendingTasks, untracked } from '@angular/core';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { filter, map } from 'rxjs';
import { AuthService } from './core/services/auth.service';
import { ThemeService } from './core/services/theme.service';
import { ScrollToTopComponent } from './components/scroll-to-top/scroll-to-top.component';
import { PrivateShellComponent } from './layout/private-shell/private-shell.component';
import { InteractionStatusComponent } from './components/interaction-status.component';
import { ThemeToggleComponent } from './shared/components/theme-toggle/theme-toggle.component';

@Component({
  selector: 'app-root',
  host: { ngSkipHydration: 'true' },
  imports: [RouterOutlet, ScrollToTopComponent, PrivateShellComponent, InteractionStatusComponent, ThemeToggleComponent],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  readonly authService = inject(AuthService);
  private readonly router = inject(Router);
  private readonly injector = inject(EnvironmentInjector);
  private readonly pendingTasks = inject(PendingTasks);
  private readonly destroyRef = inject(DestroyRef);
  private readonly entryPath =
    typeof window === 'undefined'
      ? '/app/dashboard'
      : window.location.pathname + window.location.search + window.location.hash;
  private coordinatorLoading = false;

  readonly sessionViews = computed(() => [{
    key: JSON.stringify([this.authService.currentUser()?.id ?? null, this.authService.isSuperAdmin()]),
  }]);

  private readonly pageUrl = toSignal(
    this.router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      map(event => event.urlAfterRedirects),
    ),
    { initialValue: this.entryPath, equal: () => false },
  );

  readonly isStaffPage = computed(() => {
    const path = this.pageUrl().split(/[?#]/)[0];
    return path === '/app/staff' || path.startsWith('/app/staff/') || path === '/staff/activate';
  });

  readonly isCustomerAccount = computed(() =>
    /^\/app\/(?:account|support|forgot-password|reset-password|email-change-success)(?:[/?#]|$)/.test(this.pageUrl()),
  );

  readonly isPublicPage = computed(() => {
    const path = this.pageUrl().split(/[?#]/)[0];
    return (
      ['/app/login', '/app/register', '/app/register/confirmed', '/pricing', '/404'].includes(path) ||
      this.router.routerState.snapshot.root.firstChild?.routeConfig?.path === '**'
    );
  });

  constructor() {
    inject(ThemeService);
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
      if (this.isCustomerAccount() || this.isStaffPage() || !this.authService.currentUser() || this.coordinatorLoading) return;
      this.coordinatorLoading = true;
      untracked(() => this.pendingTasks.run(async () => {
        try {
          const { SessionCoordinatorService } = await import('./core/services/session-coordinator.service');
          if (!this.destroyRef.destroyed) this.injector.get(SessionCoordinatorService).setEntryPath(this.entryPath);
        } catch {
          this.coordinatorLoading = false;
        }
      }));
    });
  }
}
