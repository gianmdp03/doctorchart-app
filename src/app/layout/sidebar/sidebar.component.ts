import { environment } from '../../../environments/environment';
import { WorkspaceStore } from '../../core/services/workspace.store';
import { afterNextRender, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import { MatSelectChange, MatSelectModule } from '@angular/material/select';
import { ClinicalNavigationService } from '../../core/services/clinical-navigation.service';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideArrowRight,
  lucideBuilding2,
  lucideBookOpen,
  lucideCalendarDays,
  lucideLayoutDashboard,
  lucideUsers,
  lucideChevronLeft,
  lucideChevronRight,
  lucideSliders,
  lucideStethoscope,
  lucideContact,
  lucideGlobe,
  lucideCalendarClock,
  lucideLayoutGrid,
  lucideListChecks,
  lucideMenu,
  lucideUser,
  lucideX,
} from '@ng-icons/lucide';
import { FEATURE_FLAGS } from '../../core/config/feature-flags';
import { DoctorSpecialtyService } from '../../core/services/doctor-specialty.service';
import { AuthService } from '../../core/services/auth.service';
import { TurnosSetupService } from '../../features/scheduling/turnos-setup.service';

@Component({
  selector: 'app-sidebar',
  imports: [RouterLink, RouterLinkActive, NgIcon, MatSelectModule],
  providers: [
    provideIcons({
      lucideArrowRight,
      lucideBuilding2,
      lucideBookOpen,
      lucideCalendarDays,
      lucideLayoutDashboard,
      lucideUsers,
      lucideChevronLeft,
      lucideChevronRight,
      lucideSliders,
      lucideStethoscope,
      lucideContact,
      lucideGlobe,
      lucideCalendarClock,
      lucideLayoutGrid,
      lucideListChecks,
      lucideMenu,
      lucideUser,
      lucideX,
    }),
  ],
  templateUrl: './sidebar.component.html',
  styleUrl: './sidebar.component.css',
  host: {
    '(window:resize)': 'syncViewport()',
  },
})
export class SidebarComponent {
  readonly logoSrc = environment.assetBasePath + '/brand/dc-glyph-color.svg';
  readonly logoLight = environment.assetBasePath + '/brand/dc-horizontal-color.svg';
  readonly logoDark = environment.assetBasePath + '/brand/dc-horizontal-on-dark.svg';
  readonly glyphLight = environment.assetBasePath + '/brand/dc-glyph-color.svg';
  readonly glyphDark = environment.assetBasePath + '/brand/dc-glyph-on-dark.svg';
  readonly specialtyService = inject(DoctorSpecialtyService);
  readonly authService = inject(AuthService);
  readonly workspace = inject(WorkspaceStore);
  private readonly router = inject(Router);
  private readonly clinicalNavigation = inject(ClinicalNavigationService);
  private readonly turnosSetup = inject(TurnosSetupService, { optional: true });

  async changeSpecialty({ source, value: id }: MatSelectChange): Promise<void> {
    const previous = this.workspace.specialtyContextId();
    const context = this.workspace.contexts().find(c => c.id === id);
    source.value = previous;
    if (!context || id === previous) return;
    const tree = this.router.parseUrl(this.router.url);
    const clinical = /^\/(dashboard|patients|records|encounters|vaccination-calendar|onboarding)(\/|$)/.test(this.router.url.split(/[?#]/)[0]);
    const target = !context.ready ? this.router.createUrlTree(['/app/onboarding/setup']) : clinical ? this.router.createUrlTree(['/app/dashboard']) : tree;
    target.queryParams = { ...target.queryParams, specialtyContextId: id };
    if (!clinical && !await this.clinicalNavigation.canLeaveEditing()) return;
    await this.router.navigateByUrl(target);
  }

  readonly staffEnabled=FEATURE_FLAGS.STAFF_ENABLED;
  readonly schedulesEnabled=FEATURE_FLAGS.SCHEDULES_ENABLED;
  readonly publicAppointmentsEnabled=FEATURE_FLAGS.PUBLIC_APPOINTMENTS_ENABLED;
 readonly calendarEnabled = computed(()=>FEATURE_FLAGS.CALENDAR_ENABLED&&FEATURE_FLAGS.SCHEDULES_ENABLED&&this.clinicsEnabled());
  readonly clinicsEnabled = computed(
    () => this.workspace.clinicsEnabled?.() ?? FEATURE_FLAGS.CLINICS_ENABLED,
  );
  readonly schedulingMenuVisible = computed(() =>
    this.clinicsEnabled() && this.workspace.hasReadyContext(),
  );

  readonly turnosSetupPending = computed(
    () => !!this.turnosSetup?.loaded() && !this.turnosSetup.readiness().initialSetupCompleted,
  );

  readonly turnosSetupProgress = computed(
    () => this.turnosSetup?.readiness().progressPercent ?? 0,
  );

  readonly turnosSetupHint = computed<string | null>(() => {
    if (!this.turnosSetupPending() || !this.turnosSetup) return null;
    const r = this.turnosSetup.readiness();
    if (r.mode === 'first_time') return 'Empezá acá';
    if (
      r.hasOperationalModality &&
      r.hasConfiguredSchedule &&
      r.onlineBookingAvailable &&
      r.onlineBookingReadiness !== 'published_active'
    ) {
      return r.onlineBookingReadiness === 'paused_by_user'
        ? 'Publicación pausada'
        : 'Falta publicar online';
    }
    return `${r.mandatoryCompletedCount} de ${r.mandatoryTotalCount} pasos listos`;
  });

  readonly isCollapsed = signal<boolean>(false);
  narrowViewport = false;
  private desktopCollapsed = false;

  isTurnosOverviewRoute(): boolean {
    const path = this.router.url.split(/[?#]/)[0];
    return (
      path === '/app/scheduling/overview' ||
      path.startsWith('/app/scheduling/overview/') ||
      path === '/app/clinics' ||
      path === '/app/schedules' ||
      path.startsWith('/app/schedules/') ||
      path === '/app/booking-publication' ||
      path === '/app/secretaries'
    );
  }

  constructor() {
    afterNextRender(() => this.syncViewport());
    effect(() => {
      if (this.schedulingMenuVisible() && !this.authService.isSuperAdmin()) {
        untracked(() => void this.turnosSetup?.ensureLoaded());
      }
    });
  }

  syncViewport(): void {
    const narrow = window.innerWidth <= 1024 ||
      (window.innerWidth <= 1200 && window.matchMedia?.('(pointer: coarse)').matches === true);
    if (narrow === this.narrowViewport) return;
    if (narrow) {
      this.desktopCollapsed = this.isCollapsed();
      this.isCollapsed.set(true);
    } else this.isCollapsed.set(this.desktopCollapsed);
    this.narrowViewport = narrow;
  }

  collapseAfterNavigation(event?: MouseEvent, trigger?: HTMLButtonElement): void {
    if (!this.narrowViewport) return;
    if (event && (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || !(event.target instanceof Element) || !event.target.closest('a'))) return;
    this.isCollapsed.set(true);
    if (trigger && event?.detail === 0) trigger.focus();
  }

  closeCompactNavigation(event: Event, trigger: HTMLButtonElement): void {
    if (!this.narrowViewport || this.isCollapsed() || event.defaultPrevented) return;
    event.preventDefault();
    this.isCollapsed.set(true);
    trigger.focus();
  }

  toggleCollapse(): void {
    this.isCollapsed.update((val) => !val);
  }
}
