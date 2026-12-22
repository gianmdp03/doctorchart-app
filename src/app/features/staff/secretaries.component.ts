import { PhoneDisplayPipe } from '../../shared/phone-input/phone-display.pipe';
import { AsyncPipe, DOCUMENT } from '@angular/common';
import { PhoneInputComponent } from '../../shared/phone-input/phone-input.component';
import {
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { FormField, email as emailRule, form, maxLength, required } from '@angular/forms/signals';
import { RouterLink } from '@angular/router';
import { CdkMenuModule } from '@angular/cdk/menu';
import { NgIconComponent, provideIcons } from '@ng-icons/core';
import {
  lucideArrowLeft,
  lucideCalendarDays,
  lucideCheck,
  lucideCopy,
  lucideEllipsis,
  lucideLink2,
  lucideMessageCircle,
  lucidePencil,
  lucideRefreshCw,
  lucideShieldCheck,
  lucideUserPlus,
  lucideUsers,
  lucideUserRoundX,
  lucideX,
} from '@ng-icons/lucide';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ClinicsService } from '../clinics/clinics.service';
import { Clinic, formatClinicWithModality } from '../clinics/clinics.models';
import {
  CAPABILITY_GRACE_EXTENSION_MS,
  MAX_SILENT_CAPABILITY_RETRIES,
  capabilityRetryDelayMs,
  computeProactiveRenewalDelayMs,
  hasActivePlanSession,
  isAuthOrDenialCapabilityError,
} from '../clinics/capability-resilience';
import { AuthService } from '../../core/services/auth.service';
import { ServerClockService } from '../../core/services/server-clock.service';
import { WorkspaceStore } from '../../core/services/workspace.store';
import { StaffAccess, StaffPermission, staffError } from './staff.service';
import {
  AGENDA_MUTATION_PERMISSIONS,
  AGENDA_PERMISSIONS,
  CLINICAL_PERMISSIONS,
  STAFF_PERMISSIONS,
  formatPermissionSummary,
  hasAgendaPermissions,
  hasClinicalPermissions,
  normalizeStaffPermissions,
} from './staff-permissions';
import { TurnosReadinessBannerComponent } from '../scheduling/turnos-readiness-banner.component';
import { TurnosSubnavComponent } from '../scheduling/turnos-subnav.component';

interface StaffAccessList {
  serverNow?: string;
  items: StaffAccess[];
  capabilities: { manage: boolean; reason: string | null; validUntil: string | null };
}
interface Invitation {
  url: string;
  phone: string;
  expiresAt: string;
  email: string;
  emailQueued: boolean;
}

type AgendaPreset = 'none' | 'view' | 'manage' | 'custom';
type SidePanelMode = 'invite' | 'edit' | 'renew' | 'revoke' | 'invitation' | null;

@Component({
  selector: 'app-secretaries',
  imports: [
    FormField,
    PhoneDisplayPipe,
    AsyncPipe,
    PhoneInputComponent,
    RouterLink,
    CdkMenuModule,
    NgIconComponent,
    TurnosSubnavComponent,
    TurnosReadinessBannerComponent,
  ],
  providers: [
    provideIcons({
      lucideArrowLeft,
      lucideCalendarDays,
      lucideCheck,
      lucideCopy,
      lucideEllipsis,
      lucideLink2,
      lucideMessageCircle,
      lucidePencil,
      lucideRefreshCw,
      lucideShieldCheck,
      lucideUserPlus,
      lucideUsers,
      lucideUserRoundX,
      lucideX,
    }),
  ],
  host: {
    '(keydown.escape)': 'onEscape()',
  },
  styleUrls: ['./staff.css', './secretaries.component.css'],
  templateUrl: './secretaries.component.html',
})
export class SecretariesComponent {
  readonly embedded = input(false);
  readonly secretariesChanged = output<StaffAccess[]>();
  readonly missingClinicsRequested = output<void>();
  readonly formatClinicWithModality = formatClinicWithModality;

  private readonly document = inject(DOCUMENT);
  private readonly sidePanel = viewChild<ElementRef<HTMLElement>>('sidePanel');
  private readonly panelHeading = viewChild<ElementRef<HTMLElement>>('panelHeading');
  private readonly http = inject(HttpClient);
  private readonly clinicsApi = inject(ClinicsService);
  private readonly workspace = inject(WorkspaceStore);
  private readonly auth = inject(AuthService, { optional: true });
  private readonly serverClock = inject(ServerClockService);
  private readonly destroy = inject(DestroyRef);
  private readonly base = environment.apiUrl.replace(/\/$/, '') + '/secretaries';

  private epoch = 0;
  private capRenewalTimer: ReturnType<typeof setTimeout> | null = null;
  private capRetryCount = 0;
  private readonly onCapabilitiesResume = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    if (this.capRetryCount > 0 || !this.canManage()) {
      void this.refreshCapabilitiesSilently(0);
    }
  };

  readonly items = signal<StaffAccess[]>([]);
  readonly clinics = signal<Clinic[]>([]);
  readonly availableSpecialties = computed(() => this.workspace.contexts().filter(c => c.ready));
  readonly selected = signal<StaffAccess | null>(null);
  readonly renewing = signal<StaffAccess | null>(null);
  readonly revoking = signal<StaffAccess | null>(null);
  readonly panelMode = signal<SidePanelMode>(null);
  readonly panelOpen = computed(() => this.panelMode() !== null);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly invitation = signal<Invitation | null>(null);
  readonly copied = signal(false);
  readonly capabilities = signal<StaffAccessList['capabilities'] | null>(null);
  readonly now = signal(Date.now());

  readonly activeRowId = computed<string | null>(() => {
    return this.selected()?.id ?? this.renewing()?.id ?? this.revoking()?.id ?? null;
  });

  readonly panelTitle = computed(() => {
    if (this.invitation()) return 'Compartí la invitación';
    if (this.revoking()) return 'Revocar acceso';
    if (this.renewing()) return 'Generar nuevo enlace';
    const sel = this.selected();
    if (sel) return sel.active ? 'Editar acceso' : 'Reactivar acceso';
    return 'Invitar a Secretaría';
  });

  readonly panelSubtitle = computed(() => {
    if (this.invitation()) return 'Enviá este enlace privado para que active su cuenta.';
    const revoking = this.revoking();
    if (revoking) return revoking.email;
    const renewing = this.renewing();
    if (renewing) return renewing.email;
    const sel = this.selected();
    if (sel) return sel.email;
    return 'Elegí consultorios, especialidades y permisos.';
  });

  readonly panelIcon = computed(() => {
    if (this.invitation()) return 'lucideCheck';
    if (this.revoking()) return 'lucideUserRoundX';
    if (this.renewing()) return 'lucideLink2';
    if (this.selected()) return 'lucidePencil';
    return 'lucideUserPlus';
  });

  readonly showFormFooter = computed(() => {
    const mode = this.panelMode();
    return (
      (mode === 'invite' || mode === 'edit') &&
      !!this.capabilities() &&
      (this.clinics().length > 0 || this.availableSpecialties().length > 0)
    );
  });

  readonly agendaMutationOptions = STAFF_PERMISSIONS.filter(p => AGENDA_MUTATION_PERMISSIONS.includes(p.id));
  readonly clinicalPermissionOptions = STAFF_PERMISSIONS.filter(p => p.group === 'clinical');

  readonly formAttempted = signal(false);
  readonly staffFormModel = signal({
    name: '',
    email: '',
    phone: null as string | null,
  });
  readonly staffForm = form(this.staffFormModel, p => {
    required(p.name);
    maxLength(p.name, 160);
    required(p.email, { when: () => !this.selected() });
    emailRule(p.email);
    maxLength(p.email, 254);
  });

  get name(): string {
    return this.staffFormModel().name;
  }
  set name(value: string) {
    this.staffFormModel.update(m => ({ ...m, name: value }));
  }

  get email(): string {
    return this.staffFormModel().email;
  }
  set email(value: string) {
    this.staffFormModel.update(m => ({ ...m, email: value }));
  }

  get phone(): string | null {
    return this.staffFormModel().phone;
  }
  set phone(value: string | null) {
    this.staffFormModel.update(m => ({ ...m, phone: value }));
  }

  clinicIds: string[] = [];
  specialtyContextIds: number[] = [];
  permissions: StaffPermission[] = ['view', 'create', 'cancel', 'reschedule', 'status'];
  private readonly customAgenda = signal(false);

  constructor() {
    void this.workspace.loadContexts().catch(() => undefined);
    void this.load();
    const timer = setInterval(() => this.now.set(Date.now()), 1000);
    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.onCapabilitiesResume);
      window.addEventListener('focus', this.onCapabilitiesResume);
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.onCapabilitiesResume);
    }
    this.destroy.onDestroy(() => {
      clearInterval(timer);
      if (this.capRenewalTimer) clearTimeout(this.capRenewalTimer);
      this.epoch++;
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', this.onCapabilitiesResume);
        window.removeEventListener('focus', this.onCapabilitiesResume);
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', this.onCapabilitiesResume);
      }
    });
  }

  initials(name: string): string {
    return name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map(word => Array.from(word)[0] ?? '')
      .join('')
      .toLocaleUpperCase('es-AR');
  }

  onEscape(): void {
    if (this.panelOpen() && !this.busy()) {
      this.closePanel();
    }
  }

  openInvite(): void {
    this.invitation.set(null);
    this.renewing.set(null);
    this.revoking.set(null);
    this.clear();
    this.openPanel('invite');
  }

  openEdit(access: StaffAccess): void {
    this.invitation.set(null);
    this.renewing.set(null);
    this.revoking.set(null);
    this.edit(access);
    this.openPanel('edit');
  }

  openRenewal(access: StaffAccess): void {
    this.invitation.set(null);
    this.selected.set(null);
    this.revoking.set(null);
    this.renewing.set(access);
    this.openPanel('renew');
  }

  openRevoke(access: StaffAccess): void {
    this.invitation.set(null);
    this.selected.set(null);
    this.renewing.set(null);
    this.revoking.set(access);
    this.openPanel('revoke');
  }

  closePanel(): void {
    if (this.busy()) return;
    this.panelMode.set(null);
    this.clear();
    this.invitation.set(null);
    this.renewing.set(null);
    this.revoking.set(null);
    this.error.set('');
  }

  private openPanel(mode: SidePanelMode): void {
    this.error.set('');
    this.panelMode.set(mode);
    queueMicrotask(() => {
      this.panelHeading()?.nativeElement.focus({ preventScroll: true });
      this.sidePanel()?.nativeElement.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
    });
  }

  private scheduleCapRenewal(delayMs: number, attempt = 0) {
    if (this.capRenewalTimer) clearTimeout(this.capRenewalTimer);
    this.capRenewalTimer = setTimeout(() => {
      this.capRenewalTimer = null;
      void this.refreshCapabilitiesSilently(attempt);
    }, delayMs);
  }

  private applyCapabilities(caps: StaffAccessList['capabilities'] | null, preserveRetry = false) {
    if (this.capRenewalTimer) {
      clearTimeout(this.capRenewalTimer);
      this.capRenewalTimer = null;
    }
    if (!preserveRetry) this.capRetryCount = 0;
    this.capabilities.set(caps);
    if (caps?.manage) {
      const delay = computeProactiveRenewalDelayMs(caps.validUntil, this.serverClock.now());
      if (delay !== null) this.scheduleCapRenewal(delay, this.capRetryCount);
    } else if (caps?.reason === 'ENTITLEMENTS_UNAVAILABLE' && this.capRetryCount < MAX_SILENT_CAPABILITY_RETRIES) {
      this.scheduleCapRenewal(capabilityRetryDelayMs(this.capRetryCount + 1), this.capRetryCount);
    }
  }

  private async refreshCapabilitiesSilently(attempt: number) {
    const generation = this.epoch;
    const previous = this.capabilities();
    try {
      const list = await firstValueFrom(this.http.get<StaffAccessList>(this.base));
      if (generation !== this.epoch) return;
      this.serverClock.syncFromIso(list.serverNow);
      if (list.capabilities?.reason !== 'ENTITLEMENTS_UNAVAILABLE') {
        this.items.set(list.items);
        this.capRetryCount = 0;
        this.applyCapabilities(list.capabilities);
        return;
      }
    } catch (e) {
      if (generation !== this.epoch) return;
      if (isAuthOrDenialCapabilityError(e)) {
        this.capRetryCount = 0;
        this.applyCapabilities({ manage: false, reason: 'SECRETARY_MANAGEMENT_DISABLED', validUntil: null });
        return;
      }
    }
    if (generation !== this.epoch) return;
    const nextAttempt = attempt + 1;
    this.capRetryCount = nextAttempt;
    if (nextAttempt <= MAX_SILENT_CAPABILITY_RETRIES) {
      if (previous?.manage && hasActivePlanSession(this.auth)) {
        this.capabilities.set({
          ...previous,
          validUntil: new Date(this.serverClock.now() + CAPABILITY_GRACE_EXTENSION_MS).toISOString(),
        });
      }
      this.scheduleCapRenewal(capabilityRetryDelayMs(nextAttempt), nextAttempt);
      return;
    }
    this.applyCapabilities({ manage: false, reason: 'ENTITLEMENTS_UNAVAILABLE', validUntil: null }, true);
  }

  canManage() {
    const c = this.capabilities();
    return !!c && c.manage && Date.parse(c.validUntil ?? '') > this.serverClock.now(this.now());
  }

  async load() {
    const generation = ++this.epoch;
    try {
      const [list, first] = await Promise.all([
        firstValueFrom(this.http.get<StaffAccessList>(this.base)),
        firstValueFrom(this.clinicsApi.listClinics({ size: 100, page: 0 })),
      ]);
      let all = first.items;
      for (let page = 1; all.length < first.totalElements; page++) {
        const next = await firstValueFrom(this.clinicsApi.listClinics({ size: 100, page }));
        all = [...all, ...next.items];
        if (!next.items.length) break;
      }
      if (generation !== this.epoch) return;
      this.serverClock.syncFromIso(list.serverNow);
      this.items.set(list.items);
      this.secretariesChanged.emit(list.items);
      this.applyCapabilities(list.capabilities);
      this.error.set('');
      this.clinics.set(all.filter(c => c.status !== 'ARCHIVED'));
      if (!this.selected() && !this.clinicIds.length && this.clinics().length === 1) {
        this.clinicIds = [this.clinics()[0].id];
      }
    } catch (e) {
      if (generation === this.epoch) {
        this.applyCapabilities(null);
        this.error.set(staffError(e));
      }
    }
  }

  edit(a: StaffAccess) {
    if (this.busy()) return;
    this.formAttempted.set(false);
    this.selected.set(a);
    this.name = a.name;
    this.email = a.email;
    this.phone = a.phone || null;
    this.clinicIds = [...a.clinicIds];
    this.specialtyContextIds = [...(a.specialtyContextIds ?? [])];
    this.permissions = normalizeStaffPermissions(a.permissions);
    if (!a.active) {
      if (hasAgendaPermissions(this.permissions) && !this.clinicIds.length && this.clinics().length === 1) {
        this.clinicIds = [this.clinics()[0].id];
      }
      if (hasClinicalPermissions(this.permissions) && !this.specialtyContextIds.length && this.availableSpecialties().length === 1) {
        this.specialtyContextIds = [this.availableSpecialties()[0].id];
      }
    }
    this.customAgenda.set(false);
    this.error.set('');
  }

  async renew(a: StaffAccess) {
    if (this.busy()) return;
    this.selected.set(null);
    this.email = a.email;
    this.name = a.name;
    this.phone = a.phone ?? '';
    this.clinicIds = a.clinicIds.length
      ? [...a.clinicIds]
      : hasAgendaPermissions(a.permissions) && this.clinics().length === 1
        ? [this.clinics()[0].id]
        : [];
    this.specialtyContextIds = (a.specialtyContextIds ?? []).length
      ? [...(a.specialtyContextIds ?? [])]
      : hasClinicalPermissions(a.permissions) && this.availableSpecialties().length === 1
        ? [this.availableSpecialties()[0].id]
        : [];
    this.permissions = normalizeStaffPermissions(a.permissions);
    await this.save();
  }

  clear() {
    if (this.busy()) return;
    this.formAttempted.set(false);
    this.selected.set(null);
    this.name = '';
    this.email = '';
    this.phone = null;
    const hasClinics = this.clinics().length > 0;
    this.clinicIds = this.clinics().length === 1 ? [this.clinics()[0].id] : [];
    this.specialtyContextIds = this.availableSpecialties().length === 1 ? [this.availableSpecialties()[0].id] : [];
    this.permissions = hasClinics ? ['view', 'create', 'cancel', 'reschedule', 'status'] : ['patients_create'];
    this.customAgenda.set(false);
  }

  agendaEnabled(): boolean {
    return hasAgendaPermissions(this.permissions);
  }

  clinicalEnabled(): boolean {
    return hasClinicalPermissions(this.permissions);
  }

  permissionPreset(): AgendaPreset {
    return this.agendaPreset();
  }

  setPermissionPreset(value: AgendaPreset) {
    this.setAgendaPreset(value);
  }

  agendaPreset(): AgendaPreset {
    if (this.customAgenda()) return 'custom';
    const agenda = this.permissions.filter(p => AGENDA_PERMISSIONS.includes(p));
    if (agenda.length === 0) return 'none';
    if (agenda.length === 1 && agenda[0] === 'view') return 'view';
    if (agenda.length === AGENDA_PERMISSIONS.length) return 'manage';
    return 'custom';
  }

  setAgendaPreset(value: AgendaPreset) {
    this.customAgenda.set(value === 'custom');
    const clinicalOnly = this.permissions.filter(p => CLINICAL_PERMISSIONS.includes(p));
    if (value === 'none') {
      this.permissions = clinicalOnly;
      this.clinicIds = [];
      return;
    }
    if (value === 'view') {
      this.permissions = normalizeStaffPermissions(['view', ...clinicalOnly]);
    } else if (value === 'manage') {
      this.permissions = normalizeStaffPermissions([...AGENDA_PERMISSIONS, ...clinicalOnly]);
    } else {
      const currentAgenda = this.permissions.filter(p => AGENDA_PERMISSIONS.includes(p));
      this.permissions = normalizeStaffPermissions([
        ...(currentAgenda.length ? currentAgenda : (['view'] as StaffPermission[])),
        ...clinicalOnly,
      ]);
    }
    if (!this.clinicIds.length && this.clinics().length === 1) {
      this.clinicIds = [this.clinics()[0].id];
    }
  }

  toggleClinic(id: string, on: boolean) {
    this.clinicIds = on ? [...new Set([...this.clinicIds, id])] : this.clinicIds.filter(x => x !== id);
  }

  toggleSpecialty(id: number, on: boolean) {
    this.specialtyContextIds = on
      ? [...new Set([...this.specialtyContextIds, id])]
      : this.specialtyContextIds.filter(x => x !== id);
  }

  togglePermission(p: StaffPermission, on: boolean) {
    let next = on ? [...this.permissions, p] : this.permissions.filter(x => x !== p);
    if (!on && p === 'patients_view') {
      next = next.filter(x => x !== 'patients_edit' && x !== 'prescriptions_print' && x !== 'summaries_download');
    }
    this.permissions = normalizeStaffPermissions(next);
    if (hasClinicalPermissions(this.permissions) && !this.specialtyContextIds.length && this.availableSpecialties().length === 1) {
      this.specialtyContextIds = [this.availableSpecialties()[0].id];
    }
    if (!hasClinicalPermissions(this.permissions)) {
      this.specialtyContextIds = [];
    }
  }

  validationHint(): string {
    if (!this.permissions.length) return 'Elegí al menos un permiso de agenda o de pacientes.';
    if (this.agendaEnabled() && !this.clinicIds.length) return 'Elegí al menos un consultorio para los permisos de agenda.';
    if (this.clinicalEnabled() && !this.specialtyContextIds.length) return 'Elegí al menos una especialidad para los permisos de pacientes.';
    return '';
  }

  canSubmitForm(): boolean {
    return !this.validationHint();
  }

  scopeSummary(a: StaffAccess): string {
    const parts: string[] = [];
    if (a.clinicIds.length) {
      const clinicsText = a.clinicIds
        .map(id => this.clinics().find(c => c.id === id)?.name ?? 'Consultorio')
        .join(', ');
      parts.push(`Agendas: ${clinicsText}`);
    }
    const specs = a.specialtyContextIds ?? [];
    if (specs.length) {
      const specsText = specs
        .map(id => this.availableSpecialties().find(s => s.id === id)?.specialty.name ?? 'Especialidad')
        .join(', ');
      parts.push(`Especialidades: ${specsText}`);
    }
    return parts.join(' · ') || 'Sin alcance asignado';
  }

  permissionSummary(permissions: StaffPermission[]): string {
    return formatPermissionSummary(permissions);
  }

  whatsappUrl(invite: Invitation) {
    return (
      'https://wa.me/' +
      invite.phone.replace(/\D/g, '') +
      '?text=' +
      encodeURIComponent(
        'Te invito a trabajar como secretaría en DoctorChart. Abrí este enlace privado para activar o sumar tu acceso (vence en 6 horas): ' +
          invite.url,
      )
    );
  }

  async copyInvitation() {
    const invite = this.invitation();
    if (!invite) return;
    try {
      const clipboard = this.document.defaultView?.navigator.clipboard;
      if (!clipboard) throw Error('Clipboard unavailable');
      await clipboard.writeText(invite.url);
      this.copied.set(true);
    } catch {
      this.error.set('Seleccioná el enlace y copialo para compartirlo.');
    }
  }

  submitStaffForm(event: Event): void {
    event.preventDefault();
    this.formAttempted.set(true);
    if (this.staffForm().invalid() || !this.canSubmitForm()) return;
    void this.save();
  }

  async save(): Promise<void> {
    if (this.busy() || !this.canManage() || !this.canSubmitForm()) return;
    this.busy.set(true);
    this.error.set('');
    const normalized = normalizeStaffPermissions(this.permissions);
    const access = {
      clinicIds: hasAgendaPermissions(normalized) ? this.clinicIds : [],
      specialtyContextIds: hasClinicalPermissions(normalized) ? this.specialtyContextIds : [],
      permissions: normalized,
    };
    try {
      const selected = this.selected();
      if (selected) {
        await firstValueFrom(
          this.http.put(this.base + '/' + selected.id, {
            ...access,
            name: this.name.trim(),
            phone: this.phone ?? '',
            expectedVersion: selected.version,
          }),
        );
      } else {
        const contact = { email: this.email.trim(), name: this.name.trim(), phone: this.phone ?? '' };
        const result = await firstValueFrom(
          this.http.post<{ invitationCode: string; expiresAt: string; emailQueued?: boolean }>(
            this.base + '/invitations',
            { ...access, ...contact },
          ),
        );
        if (this.destroy.destroyed) return;
        const url = new URL('/app/staff/activate', this.document.location.origin);
        url.hash = new URLSearchParams({ invite: result.invitationCode }).toString();
        this.copied.set(false);
        this.invitation.set({
          url: url.href,
          phone: contact.phone,
          email: contact.email,
          expiresAt: result.expiresAt,
          emailQueued: result.emailQueued === true,
        });
        this.panelMode.set('invitation');
      }
      if (this.destroy.destroyed) return;
      this.busy.set(false);
      if (selected) this.closePanel();
      else {
        this.renewing.set(null);
        this.clear();
      }
      await this.load();
    } catch (error) {
      if (!this.destroy.destroyed) this.error.set(staffError(error));
    } finally {
      if (!this.destroy.destroyed) this.busy.set(false);
    }
  }

  async revoke(a: StaffAccess) {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      await firstValueFrom(this.http.delete(this.base + '/' + a.id));
      this.busy.set(false);
      this.closePanel();
      await this.load();
    } catch (e) {
      this.error.set(staffError(e));
    } finally {
      this.busy.set(false);
    }
  }
}
