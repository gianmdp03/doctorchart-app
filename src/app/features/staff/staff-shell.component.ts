import { ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject, OnInit, signal } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { MatSelectChange, MatSelectModule } from '@angular/material/select';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideBookOpen,
  lucideCalendarClock,
  lucideChevronLeft,
  lucideChevronRight,
  lucideMenu,
  lucideType,
  lucideUserPlus,
  lucideUsers,
  lucideX,
} from '@ng-icons/lucide';
import { AccessibilityService } from '../../core/services/accessibility.service';
import { InteractionStatusService } from '../../core/services/interaction-status.service';
import { ThemeToggleComponent } from '../../shared/components/theme-toggle/theme-toggle.component';
import { StaffAccountComponent } from './staff-account.component';
import { StaffPortalService } from './staff-portal.service';
import type { StaffPendingInvitation } from './staff.service';

@Component({
  selector: 'app-staff-shell',
  imports: [
    MatSelectModule,
    RouterLink,
    RouterLinkActive,
    RouterOutlet,
    NgIcon,
    ThemeToggleComponent,
    StaffAccountComponent,
  ],
  providers: [
    provideIcons({
      lucideBookOpen,
      lucideCalendarClock,
      lucideChevronLeft,
      lucideChevronRight,
      lucideMenu,
      lucideType,
      lucideUserPlus,
      lucideUsers,
      lucideX,
    }),
  ],
  templateUrl: './staff-shell.component.html',
  styleUrl: './staff-shell.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StaffShellComponent implements OnInit {
  readonly portal = inject(StaffPortalService);
  readonly accessibilityService = inject(AccessibilityService);
  private readonly interaction = inject(InteractionStatusService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  private readonly compactQuery =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(max-width: 1024px), (max-width: 1200px) and (pointer: coarse)')
      : null;

  narrowViewport = this.compactQuery?.matches ?? false;
  readonly isCollapsed = signal(this.narrowViewport);

  readonly showAgendaTab = computed(
    () => this.portal.hasPermission('view') && this.portal.doctorClinicAssignments().length > 0,
  );
  readonly showPatientsTab = computed(
    () => this.portal.hasPermission('patients_view') && this.portal.doctorSpecialties().length > 0,
  );
  readonly showNewPatientTab = computed(
    () => this.portal.hasPermission('patients_create') && this.portal.doctorSpecialties().length > 0,
  );
  readonly showClinicalGroup = computed(() => this.showPatientsTab() || this.showNewPatientTab());
  readonly showSpecialtySelector = computed(() => this.portal.doctorSpecialties().length > 1);
  readonly activeSpecialtyName = computed(() => this.portal.activeSpecialty()?.name ?? '');

  readonly activeDoctorLabel = computed(() => {
    const raw = this.portal.activeDoctor()?.doctorName?.trim() ?? '';
    return this.formatDisplayName(raw);
  });

  readonly doctorSelectOptions = computed(() =>
    this.portal.doctorOptions().map(d => ({
      id: d.id,
      label: this.formatDisplayName(d.label),
    })),
  );

  constructor() {
    if (this.compactQuery) {
      const listener = (event: MediaQueryListEvent) => {
        this.narrowViewport = event.matches;
        this.isCollapsed.set(event.matches);
      };
      this.compactQuery.addEventListener('change', listener);
      this.destroyRef.onDestroy(() => this.compactQuery?.removeEventListener('change', listener));
    }

    effect(() => {
      if (!this.portal.loaded()) return;
      const doc = this.portal.activeDoctor();
      if (!doc) return;
      const url = this.router.url.split(/[?#]/)[0];
      const onAgenda = url === '/app/staff/calendar';
      const onPatientsList = url === '/app/staff/patients';
      const onNewPatient = url === '/app/staff/patients/new';
      const onEditPatient = /^\/app\/staff\/patients\/\d+\/edit$/.test(url);
      const onPatientDetail = /^\/app\/staff\/patients\/\d+$/.test(url);

      if (url === '/app/staff' || url === '/app/staff/') {
        void this.router.navigateByUrl(this.portal.firstAllowedRoute(), { replaceUrl: true });
        return;
      }
      if (onAgenda && !this.showAgendaTab()) {
        const target = this.portal.firstAllowedRoute();
        if (target !== '/app/staff/calendar') void this.router.navigateByUrl(target, { replaceUrl: true });
      } else if (onPatientsList && !this.showPatientsTab()) {
        void this.router.navigateByUrl(this.portal.firstAllowedRoute(), { replaceUrl: true });
      } else if (onNewPatient && !this.showNewPatientTab()) {
        void this.router.navigateByUrl(this.portal.firstAllowedRoute(), { replaceUrl: true });
      } else if (onEditPatient && !this.portal.canClinical('patients_edit')) {
        void this.router.navigateByUrl(this.portal.firstAllowedRoute(), { replaceUrl: true });
      } else if (
        onPatientDetail &&
        !(
          this.portal.canClinical('patients_view') &&
          (this.portal.canClinical('prescriptions_print') || this.portal.canClinical('summaries_download'))
        )
      ) {
        void this.router.navigateByUrl(this.portal.firstAllowedRoute(), { replaceUrl: true });
      }
    });
  }

  ngOnInit(): void {
    void this.portal.load();
    const timer = setInterval(() => {
      if (!this.portal.busy()) {
        void this.portal.load(true);
      }
    }, 25_000);
    this.destroyRef.onDestroy(() => clearInterval(timer));
  }

  toggleCollapse(): void {
    this.isCollapsed.update(v => !v);
  }

  collapseAfterNavigation(event: MouseEvent, toggle?: HTMLButtonElement): void {
    if (!this.narrowViewport) return;
    if ((event.target as HTMLElement | null)?.closest('a')) {
      this.isCollapsed.set(true);
      toggle?.focus();
    }
  }

  closeCompactNavigation(event: Event, toggle?: HTMLButtonElement): void {
    if (!this.narrowViewport || this.isCollapsed()) return;
    event.stopPropagation();
    this.isCollapsed.set(true);
    toggle?.focus();
  }

  onDoctorSelectChange(event: MatSelectChange): void {
    const ownerId = String(event.value ?? '');
    if (!ownerId || this.portal.busy()) return;
    this.portal.selectDoctor(ownerId);
    const url = this.router.url.split(/[?#]/)[0];
    if (url.startsWith('/app/staff/patients/') && url !== '/app/staff/patients/new') {
      void this.router.navigateByUrl(this.portal.firstAllowedRoute());
    }
  }

  onSpecialtySelectChange(event: MatSelectChange): void {
    const id = Number(event.value);
    if (!Number.isInteger(id) || id <= 0 || this.portal.busy()) return;
    this.portal.selectSpecialty(id);
    const url = this.router.url.split(/[?#]/)[0];
    if (/^\/staff\/patients\/\d+/.test(url)) {
      void this.router.navigateByUrl(this.showPatientsTab() ? '/app/staff/patients' : this.portal.firstAllowedRoute());
    }
  }

  async acceptPendingInvitation(invitation: StaffPendingInvitation): Promise<void> {
    const accepted = await this.portal.acceptInvitation(invitation.accessId);
    if (!accepted) return;
    const doctor = this.formatDisplayName(accepted.doctorName || invitation.doctorName || 'el profesional');
    this.interaction.notifySuccess(`Sumaste el acceso de ${doctor} a tu cuenta.`);
    const url = this.router.url.split(/[?#]/)[0];
    if (url.startsWith('/app/staff/patients/') && url !== '/app/staff/patients/new') {
      void this.router.navigateByUrl(this.portal.firstAllowedRoute());
    }
  }

  pendingScopeSummary(invitation: StaffPendingInvitation): string {
    const parts: string[] = [];
    if (invitation.agendas?.length) {
      parts.push(`Agenda: ${invitation.agendas.join(', ')}`);
    }
    if (invitation.specialties?.length) {
      parts.push(`Especialidad: ${invitation.specialties.join(', ')}`);
    }
    return parts.join(' · ');
  }

  formatDoctorName(name: string): string {
    return this.formatDisplayName(name);
  }

  private formatDisplayName(name: string): string {
    if (!name) return '';
    // Only normalize all-lowercase names (e.g. "dante rognoni" -> "Dante Rognoni"); keep intentional casing.
    if (name === name.toLocaleLowerCase('es-AR')) {
      return name
        .split(/\s+/)
        .map(word => (word ? word[0].toLocaleUpperCase('es-AR') + word.slice(1) : ''))
        .join(' ');
    }
    return name;
  }
}
