import { AsyncPipe, DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { NgIconComponent, provideIcons } from '@ng-icons/core';
import {
  lucideAlertCircle,
  lucideArrowRight,
  lucideBuilding2,
  lucideCalendarClock,
  lucideCalendarRange,
  lucideCheck,
  lucideCheckCircle2,
  lucideChevronDown,
  lucideClock,
  lucideCopy,
  lucideExternalLink,
  lucideGlobe,
  lucideInfo,
  lucideListChecks,
  lucideMapPin,
  lucideRefreshCw,
  lucideShieldCheck,
  lucideSlidersHorizontal,
  lucideUsers,
  lucideVideo,
} from '@ng-icons/lucide';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FEATURE_FLAGS } from '../../core/config/feature-flags';
import { PhoneDisplayPipe } from '../../shared/phone-input/phone-display.pipe';
import {
  Clinic,
  ClinicStatus,
  ClinicStatusFilter,
  formatClinicWithModality,
} from '../clinics/clinics.models';
import { StaffAccess, StaffPermission } from '../staff/staff.service';
import { TurnosReadinessBannerComponent, ReadinessBannerContext } from './turnos-readiness-banner.component';
import { TurnosSetupStepKey } from './turnos-setup.models';
import { TurnosSetupService } from './turnos-setup.service';
import { TurnosSubnavComponent } from './turnos-subnav.component';
import {
  WeeklyScheduleOverviewComponent,
  summarizeWeeklySchedule,
} from './weekly-schedule-overview.component';

export type TurnosOverviewTab = 'publication' | 'weekly' | 'clinics' | 'secretaries';

const OVERVIEW_TAB_ORDER: readonly TurnosOverviewTab[] = [
  'publication',
  'weekly',
  'clinics',
  'secretaries',
] as const;

function isOverviewTab(value: string | null | undefined): value is TurnosOverviewTab {
  return !!value && (OVERVIEW_TAB_ORDER as readonly string[]).includes(value);
}

const PERMISSION_LABELS: Record<StaffPermission, string> = {
  view: 'Ver agenda',
  create: 'Crear turnos',
  reschedule: 'Reprogramar',
  cancel: 'Cancelar',
  status: 'Cambiar estado',
};

const FIXED_PATIENT_FIELDS = [
  'Nombre y apellido',
  'Teléfono de contacto',
  'DNI',
  'Correo electrónico',
] as const;

@Component({
  selector: 'app-turnos-overview',
  imports: [
    AsyncPipe,
    RouterLink,
    NgIconComponent,
    PhoneDisplayPipe,
    TurnosSubnavComponent,
    TurnosReadinessBannerComponent,
    WeeklyScheduleOverviewComponent,
  ],
  providers: [
    provideIcons({
      lucideAlertCircle,
      lucideArrowRight,
      lucideBuilding2,
      lucideCalendarClock,
      lucideCalendarRange,
      lucideCheck,
      lucideCheckCircle2,
      lucideChevronDown,
      lucideClock,
      lucideCopy,
      lucideExternalLink,
      lucideGlobe,
      lucideInfo,
      lucideListChecks,
      lucideMapPin,
      lucideRefreshCw,
      lucideShieldCheck,
      lucideSlidersHorizontal,
      lucideUsers,
      lucideVideo,
    }),
  ],
  templateUrl: './turnos-overview.component.html',
  styleUrl: './turnos-overview.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TurnosOverviewComponent implements OnInit {
  readonly setup = inject(TurnosSetupService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly document = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);

  readonly staffEnabled = FEATURE_FLAGS.STAFF_ENABLED;
  readonly schedulesEnabled = FEATURE_FLAGS.SCHEDULES_ENABLED;
  readonly publicAppointmentsEnabled = FEATURE_FLAGS.PUBLIC_APPOINTMENTS_ENABLED;
  readonly fixedPatientFields = FIXED_PATIENT_FIELDS;

  readonly activeTab = signal<TurnosOverviewTab>('publication');
  readonly clinicStatusFilter = signal<ClinicStatusFilter>('ALL');
  readonly copiedTarget = signal<string | null>(null);
  readonly copyFeedback = signal<string | null>(null);

  readonly readiness = this.setup.readiness;
  readonly isBasicPlan = this.setup.isBasicPlan;

  readonly availableTabs = computed<
    { key: TurnosOverviewTab; label: string; icon: string; badge: string | null }[]
  >(() => {
    const r = this.readiness();
    const tabs: { key: TurnosOverviewTab; label: string; icon: string; badge: string | null }[] = [];

    if (this.publicAppointmentsEnabled) {
      let badge: string | null = null;
      if (this.setup.loaded()) {
        if (r.onlineBookingReadiness === 'published_active') badge = 'Activa';
        else if (r.onlineBookingReadiness === 'paused_by_user') badge = 'Pausada';
        else if (r.onlineBookingReadiness === 'published_invalid') badge = 'Revisar';
        else if (r.onlineBookingReadiness === 'not_configured') badge = 'Sin publicar';
      }
      tabs.push({ key: 'publication', label: 'Reservas online', icon: 'lucideGlobe', badge });
    }

    if (this.schedulesEnabled) {
      const readyCount = r.agendas.filter(a => a.status === 'ready').length;
      tabs.push({
        key: 'weekly',
        label: 'Mapa semanal',
        icon: 'lucideCalendarRange',
        badge: this.setup.loaded() && readyCount > 0 ? `${readyCount}` : null,
      });
    }

    const activeClinicsCount = r.activeInPersonClinics.length;
    tabs.push({
      key: 'clinics',
      label: 'Consultorios y teleconsulta',
      icon: 'lucideBuilding2',
      badge: this.setup.loaded() ? `${activeClinicsCount}` : null,
    });

    if (this.staffEnabled) {
      const totalStaff = r.activeSecretariesCount + r.pendingSecretariesCount;
      tabs.push({
        key: 'secretaries',
        label: 'Secretaría',
        icon: 'lucideUsers',
        badge: this.setup.loaded() && totalStaff > 0 ? `${totalStaff}` : null,
      });
    }

    return tabs;
  });

  readonly bannerContext = computed<ReadinessBannerContext>(() => {
    switch (this.activeTab()) {
      case 'publication':
        return 'publication';
      case 'weekly':
        return 'schedules';
      case 'secretaries':
        return 'secretaries';
      default:
        return 'clinics';
    }
  });

  readonly activeTabSetupMeta = computed<{
    step: TurnosSetupStepKey;
    ctaLabel: string;
    shortCtaLabel: string;
  }>(() => {
    switch (this.activeTab()) {
      case 'publication':
        return {
          step: 'publication',
          ctaLabel: 'Editar publicación en Configurar turnos',
          shortCtaLabel: 'Configurar publicación',
        };
      case 'weekly':
        return {
          step: 'schedules',
          ctaLabel: 'Editar horarios en Configurar turnos',
          shortCtaLabel: 'Configurar horarios',
        };
      case 'secretaries':
        return {
          step: 'secretaries',
          ctaLabel: 'Gestionar secretaría en Configurar turnos',
          shortCtaLabel: 'Gestionar secretaría',
        };
      default:
        return {
          step: 'modalities',
          ctaLabel: 'Editar consultorios en Configurar turnos',
          shortCtaLabel: 'Configurar consultorios',
        };
    }
  });

  readonly currentOverviewReturnUrl = computed(
    () => `/scheduling/overview?tab=${this.activeTab()}`,
  );

  readonly primarySetupQueryParams = computed(() => ({
    step: this.activeTabSetupMeta().step,
    returnTo: this.currentOverviewReturnUrl(),
  }));

  // --- Publication read-only derived signals ---
  readonly publication = this.setup.publication;

  readonly publicLinkId = computed(() => {
    const pub = this.publication();
    return pub?.published && pub.publicId ? pub.publicId : null;
  });

  readonly publicUrl = computed(() => {
    const id = this.publicLinkId();
    if (!id) return null;
    const origin = this.document.defaultView?.location.origin ?? '';
    return `${origin}/appointments/${encodeURIComponent(id)}`;
  });

  readonly publishedSpecialties = computed(() => {
    const pub = this.publication();
    const ids = new Set((pub?.specialtyContextIds ?? []).map(String));
    return this.setup.readySpecialties().filter(item => ids.has(item.id));
  });

  readonly publishedClinics = computed(() => {
    const pub = this.publication();
    if (!pub) return [];
    const clinicMap = new Map(this.setup.clinics().map(c => [c.id, c]));
    return pub.clinics
      .filter(entry => entry.enabled)
      .map(entry => {
        const clinic = clinicMap.get(entry.clinicId);
        return {
          clinicId: entry.clinicId,
          name: clinic?.modality === 'TELECONSULTATION'
            ? 'Teleconsulta (Google Meet)'
            : (clinic?.name ?? 'Consultorio'),
          isVirtual: clinic?.modality === 'TELECONSULTATION',
          address: entry.address,
          active: clinic?.status === 'ACTIVE',
        };
      });
  });

  readonly publicationStatusInfo = computed<{
    tone: 'positive' | 'caution' | 'neutral';
    label: string;
    description: string;
  }>(() => {
    const r = this.readiness();
    switch (r.onlineBookingReadiness) {
      case 'published_active':
        return {
          tone: 'positive',
          label: 'Reservas activas',
          description:
            'Tu página pública está visible. Tus pacientes pueden consultar disponibilidad real y sacar turno online.',
        };
      case 'paused_by_user':
        return {
          tone: 'caution',
          label: 'Publicación pausada',
          description:
            'Pausaste las reservas online. Los turnos ya otorgados siguen en tu agenda, pero no ingresarán nuevas reservas por internet hasta reactivarla.',
        };
      case 'published_invalid':
        return {
          tone: 'caution',
          label: 'Requiere ajustes',
          description:
            'La publicación está activa pero le faltan datos o una agenda con horarios válidos para mostrar turnos disponibles.',
        };
      case 'unavailable_in_plan':
        return {
          tone: 'neutral',
          label: 'No incluida en tu plan',
          description: 'Las reservas online están disponibles en los planes Pro e Ilimitado.',
        };
      default:
        return {
          tone: 'neutral',
          label: 'Sin publicar',
          description:
            'Todavía no publicaste tu página de reservas. Completá este paso en Configurar turnos para obtener tu enlace.',
        };
    }
  });

  // --- Clinics & Teleconsultation read-only derived signals ---
  readonly inPersonClinics = computed(() =>
    this.setup.clinics().filter(clinic => clinic.modality !== 'TELECONSULTATION'),
  );

  readonly clinicStatusCounts = computed(() => {
    const list = this.inPersonClinics();
    return {
      ALL: list.length,
      ACTIVE: list.filter(c => c.status === 'ACTIVE').length,
      INACTIVE: list.filter(c => c.status === 'INACTIVE').length,
      ARCHIVED: list.filter(c => c.status === 'ARCHIVED').length,
    };
  });

  readonly filteredInPersonClinics = computed(() => {
    const filter = this.clinicStatusFilter();
    const list = this.inPersonClinics();
    return filter === 'ALL' ? list : list.filter(c => c.status === filter);
  });

  readonly clinicQuotaLabel = computed(() => {
    const caps = this.setup.capabilities();
    if (!caps) return null;
    const used = caps.usage.counted;
    const max = caps.entitlements.max_clinics;
    if (max === null || max === undefined || max < 0) {
      return `${used} ${used === 1 ? 'consultorio en cupo' : 'consultorios en cupo'} (sin límite)`;
    }
    return `${used} de ${max} ${max === 1 ? 'consultorio' : 'consultorios'} en cupo`;
  });

  readonly quotaExceeded = computed(() => {
    const caps = this.setup.capabilities();
    const max = caps?.entitlements.max_clinics;
    return max !== null && max !== undefined && max >= 0 && caps!.usage.counted > max;
  });

  readonly googleMeetSummary = computed<{
    tone: 'positive' | 'caution' | 'neutral';
    label: string;
    detail: string;
  }>(() => {
    if (this.isBasicPlan()) {
      return {
        tone: 'neutral',
        label: 'No incluida en tu plan',
        detail: 'Las teleconsultas con Google Meet están disponibles en los planes Pro e Ilimitado.',
      };
    }
    const status = this.setup.googleMeetStatus();
    if (status.connected) {
      return {
        tone: 'positive',
        label: 'Google Meet conectado',
        detail: status.email
          ? `Cuenta vinculada: ${status.email}. Los enlaces de videollamada se crean automáticamente.`
          : 'Tu cuenta de Google está vinculada para generar enlaces de videollamada.',
      };
    }
    if (status.needsReauth) {
      return {
        tone: 'caution',
        label: 'Requiere volver a vincular',
        detail: 'La autorización de Google expiró. Volvé a vincularla desde Configurar turnos para emitir nuevos enlaces.',
      };
    }
    return {
      tone: 'neutral',
      label: 'Sin vincular',
      detail: 'Vinculá tu cuenta de Google en Configurar turnos si querés ofrecer videollamadas.',
    };
  });

  // --- Secretaries read-only derived signals ---
  readonly activeStaffCount = computed(
    () => this.setup.secretaries().filter(s => s.active && s.activated).length,
  );
  readonly pendingStaffCount = computed(
    () => this.setup.secretaries().filter(s => s.active && !s.activated).length,
  );

  private readonly specialtyMap = computed(() => {
    const map = new Map<string, string>();
    for (const spec of this.setup.readySpecialties()) map.set(spec.id, spec.name);
    for (const tc of this.setup.teleconsultations()) map.set(String(tc.specialtyContextId), tc.specialty);
    return map;
  });

  private readonly clinicById = computed(() => {
    const map = new Map<string, Clinic>();
    for (const clinic of this.setup.clinics()) map.set(clinic.id, clinic);
    return map;
  });

  ngOnInit(): void {
    this.syncTabFromRoute();
    this.route.queryParamMap
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.syncTabFromRoute());
    void this.setup.load(true);
  }

  private syncTabFromRoute(): void {
    const queryTab = this.route.snapshot.queryParamMap.get('tab');
    const dataTab = this.route.snapshot.data['defaultTab'] as string | undefined;
    const available = new Set(this.availableTabs().map(t => t.key));

    if (isOverviewTab(queryTab) && available.has(queryTab)) {
      this.activeTab.set(queryTab);
      return;
    }
    if (isOverviewTab(dataTab) && available.has(dataTab)) {
      this.activeTab.set(dataTab);
      return;
    }
    const fallback: TurnosOverviewTab =
      this.publicAppointmentsEnabled && !this.isBasicPlan()
        ? 'publication'
        : available.has('weekly')
          ? 'weekly'
          : 'clinics';
    this.activeTab.set(fallback);
  }

  selectTab(tab: TurnosOverviewTab): void {
    if (this.activeTab() === tab) return;
    this.activeTab.set(tab);
    this.copyFeedback.set(null);
    const currentPath = this.router.url.split(/[?#]/)[0];
    if (currentPath === '/scheduling/overview') {
      void this.router.navigate([], {
        relativeTo: this.route,
        queryParams: { tab },
        queryParamsHandling: 'merge',
        replaceUrl: true,
      });
    }
  }

  onTabKeydown(event: KeyboardEvent, index: number): void {
    const tabs = this.availableTabs();
    if (!tabs.length) return;
    let nextIndex = -1;
    if (event.key === 'ArrowRight') nextIndex = (index + 1) % tabs.length;
    else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + tabs.length) % tabs.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = tabs.length - 1;
    if (nextIndex < 0) return;
    event.preventDefault();
    const target = tabs[nextIndex];
    this.selectTab(target.key);
    this.document.getElementById(`overview-tab-${target.key}`)?.focus();
  }

  async copyPublicLink(specialtyId?: string): Promise<void> {
    const id = this.publicLinkId();
    const win = this.document.defaultView;
    if (!id || !win) return;
    const url = new URL('/appointments/' + encodeURIComponent(id), win.location.origin);
    if (specialtyId) url.searchParams.set('specialtyContextId', specialtyId);
    try {
      await win.navigator.clipboard.writeText(url.href);
      this.copiedTarget.set(specialtyId ?? 'main');
      this.copyFeedback.set(
        specialtyId ? 'Enlace de especialidad copiado.' : 'Enlace público copiado.',
      );
    } catch {
      this.copyFeedback.set('No pudimos copiar automáticamente. Abrí la página para copiar la dirección.');
    }
  }

  goToScheduleInWizard(target: { clinicId: string; teleconsultationContextId?: string }): void {
    void this.router.navigate(['/scheduling/setup'], {
      queryParams: {
        step: 'schedules',
        clinicId: target.clinicId,
        ...(target.teleconsultationContextId
          ? { teleconsultationContextId: target.teleconsultationContextId }
          : {}),
        returnTo: this.currentOverviewReturnUrl(),
      },
    });
  }

  refresh(): void {
    void this.setup.load(true);
  }

  clinicStatusLabel(status: ClinicStatus): string {
    switch (status) {
      case 'ACTIVE':
        return 'Activo';
      case 'INACTIVE':
        return 'Desactivado';
      case 'ARCHIVED':
        return 'Fuera del cupo';
    }
  }

  clinicSpecialtiesLabel(clinic: Clinic): string {
    const ids = clinic.specialtyContextIds ?? [];
    if (!ids.length) return 'Todas tus especialidades';
    const names = ids
      .map(id => this.specialtyMap().get(String(id)))
      .filter((name): name is string => !!name);
    return names.length ? names.join(' · ') : 'Especialidad asignada';
  }

  clinicAddressLabel(clinic: Clinic): string {
    return [clinic.address, clinic.city, clinic.province].filter(Boolean).join(', ');
  }

  clinicScheduleSummary(clinicId: string, specialtyContextId?: string): string {
    const schedule = this.setup.schedulesByClinic().get(clinicId);
    return summarizeWeeklySchedule(schedule, specialtyContextId).summary || 'Sin horarios cargados';
  }

  staffInitials(name: string): string {
    const parts = name.trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return 'S';
    return parts
      .slice(0, 2)
      .map(p => p[0]?.toUpperCase() ?? '')
      .join('');
  }

  staffClinicNames(access: StaffAccess): string {
    const map = this.clinicById();
    const labels = access.clinicIds
      .map(id => map.get(id))
      .filter((clinic): clinic is Clinic => !!clinic)
      .map(clinic => formatClinicWithModality(clinic.name, clinic.modality));
    return labels.length ? labels.join(' · ') : 'Sin agendas asignadas';
  }

  staffPermissionSummary(permissions: StaffPermission[]): string {
    if (!permissions.length) return 'Solo lectura';
    return permissions.map(p => PERMISSION_LABELS[p] ?? p).join(' · ');
  }
}
