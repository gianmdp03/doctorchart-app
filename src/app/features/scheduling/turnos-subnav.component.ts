import { ChangeDetectionStrategy, Component, ElementRef, afterRenderEffect, computed, inject, input } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { NgIconComponent, provideIcons } from '@ng-icons/core';
import {
  lucideArrowLeft,
  lucideCalendarClock,
  lucideChevronRight,
  lucideLayoutGrid,
  lucideListChecks,
} from '@ng-icons/lucide';
import { FEATURE_FLAGS } from '../../core/config/feature-flags';
import { WorkspaceStore } from '../../core/services/workspace.store';
import { TurnosSetupService } from './turnos-setup.service';

export type TurnosSection =
  | 'calendar'
  | 'overview'
  | 'setup'
  | 'clinics'
  | 'schedules'
  | 'publication'
  | 'secretaries';

@Component({
  selector: 'app-turnos-subnav',
  imports: [RouterLink, NgIconComponent],
  providers: [
    provideIcons({
      lucideArrowLeft,
      lucideCalendarClock,
      lucideChevronRight,
      lucideLayoutGrid,
      lucideListChecks,
    }),
  ],
  templateUrl: './turnos-subnav.component.html',
  styleUrl: './turnos-subnav.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TurnosSubnavComponent {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly router = inject(Router);
  private readonly workspace = inject(WorkspaceStore);
  private readonly setup = inject(TurnosSetupService, { optional: true });

  readonly setupIncomplete = computed(
    () => !!this.setup?.loaded() && !this.setup.readiness().initialSetupCompleted,
  );

  readonly setupBadgeLabel = computed(() => {
    if (!this.setupIncomplete() || !this.setup) return 'Pendiente';
    const r = this.setup.readiness();
    if (r.mode === 'first_time') return 'Empezá acá';
    if (r.onlineBookingReadiness === 'paused_by_user') return 'Pausada';
    return 'Pendiente';
  });

  readonly active = input.required<TurnosSection>();
  readonly backUrl = input<string | null>(null);
  readonly backLabel = input<string | null>(null);
  readonly currentTrail = input<string | null>(null);

  readonly isOverviewActive = computed(() => {
    const a = this.active();
    return a === 'overview' || a === 'clinics' || a === 'schedules' || a === 'publication' || a === 'secretaries';
  });

  constructor() {
    afterRenderEffect(() => {
      this.active();
      const tabs = this.host.nativeElement.querySelector<HTMLElement>('.turnos-tabs');
      const activeLink = this.host.nativeElement.querySelector<HTMLElement>('.turnos-tab.is-active');
      if (
        tabs &&
        tabs.scrollWidth > tabs.clientWidth + 1 &&
        activeLink &&
        typeof activeLink.scrollIntoView === 'function'
      ) {
        activeLink.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'instant' });
      }
    });
  }

  readonly staffEnabled = FEATURE_FLAGS.STAFF_ENABLED;
  readonly publicAppointmentsEnabled = FEATURE_FLAGS.PUBLIC_APPOINTMENTS_ENABLED;
  readonly schedulesEnabled = FEATURE_FLAGS.SCHEDULES_ENABLED;
  readonly clinicsEnabled = computed(
    () => this.workspace.clinicsEnabled?.() ?? FEATURE_FLAGS.CLINICS_ENABLED,
  );
  readonly calendarEnabled = computed(
    () => FEATURE_FLAGS.CALENDAR_ENABLED && FEATURE_FLAGS.SCHEDULES_ENABLED && this.clinicsEnabled(),
  );

  navigateBack(event: MouseEvent): void {
    const url = this.backUrl();
    if (!url || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) {
      return;
    }
    event.preventDefault();
    void this.router.navigateByUrl(url);
  }
}
