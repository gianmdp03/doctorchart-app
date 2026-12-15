import { PhoneDisplayPipe } from '../../shared/phone-input/phone-display.pipe';
import { AsyncPipe, DOCUMENT } from '@angular/common';
import { PhoneInputComponent } from '../../shared/phone-input/phone-input.component';
import { Component, computed, DestroyRef, ElementRef, inject, input, output, signal, viewChild } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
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

@Component({
  selector: 'app-secretaries',
  imports: [
    FormsModule,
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
    }),
  ],
  styleUrl: './staff.css',
  template: `
<div class="staff-page secretaries" [class.is-embedded]="embedded()">
  @if (!embedded()) {
    <app-turnos-subnav active="secretaries" />
    @if (capabilities() && !clinics().length && !availableSpecialties().length) {
      <app-turnos-readiness-banner context="secretaries" />
    }
    <header class="page-heading secretaries-heading">
      <div class="team-heading-copy">
        <span class="team-icon"><ng-icon name="lucideUsers" aria-hidden="true" /></span>
        <div>
          <h1>Secretaría</h1>
          <p>Invitá a tu equipo administrativo y elegí exactamente qué agendas, especialidades y permisos puede usar.</p>
        </div>
      </div>
      <button type="button" class="dc-button dc-button--primary primary" (click)="openInvite()" [disabled]="busy() || !canManage()">
        <ng-icon name="lucideUserPlus" aria-hidden="true" /> Invitar a Secretaría
      </button>
    </header>
  }
  @if (error() && !accessDialog.open) { <p role="alert" class="notice error">{{error()}}</p> }
  @if (capabilities() && !canManage()) { <p class="notice">La administración requiere permisos comerciales vigentes. Podés revocar accesos existentes.</p> }
  <section class="team-list" aria-labelledby="staff-assigned">
    <header class="team-list-header">
      <h2 id="staff-assigned">Personas asignadas</h2>
      <div class="team-list-header-actions">
        @if (embedded()) {
          <button type="button" class="dc-button dc-button--primary primary" (click)="openInvite()" [disabled]="busy() || !canManage()">
            <ng-icon name="lucideUserPlus" aria-hidden="true" /> Invitar a Secretaría
          </button>
        }
        <button type="button" class="dc-button dc-button--quiet team-menu-trigger" (click)="load()" [disabled]="busy()" aria-label="Actualizar asignaciones" title="Actualizar asignaciones">
          <ng-icon name="lucideRefreshCw" aria-hidden="true" />
        </button>
      </div>
    </header>
    @if (items().length) {
      <div class="team-columns" aria-hidden="true"><span>Persona</span><span>Alcance y permisos</span><span>Estado</span><span>Acciones</span></div>
    }
    @for (a of items(); track a.id) {
      <article class="team-row" [attr.aria-labelledby]="'staff-person-' + a.id">
        <div class="team-person">
          <span class="team-avatar" aria-hidden="true">{{initials(a.name)}}</span>
          <div>
            <h3 [id]="'staff-person-' + a.id">{{a.name}}</h3>
            <p class="muted">{{a.email}} @if (a.phone) { · {{(a.phone | phoneDisplay | async) || a.phone}} }</p>
          </div>
        </div>
        <div class="team-agendas">
          <ng-icon name="lucideCalendarDays" aria-hidden="true" />
          <div>
            <p class="assignment-agendas">{{scopeSummary(a)}}</p>
            <p class="muted">{{permissionSummary(a.permissions)}}</p>
          </div>
        </div>
        <div class="team-state">
          <span class="access-status" [class.access-active]="a.active && a.activated" [class.access-pending]="a.active && !a.activated">{{!a.active ? 'Acceso revocado' : a.activated ? 'Cuenta activada' : 'Invitación pendiente'}}</span>
        </div>
        <div class="team-actions">
          @if (!a.active) {
            @if (a.activated) {
              <button type="button" class="dc-button dc-button--secondary" (click)="openEdit(a)" [disabled]="busy() || !canManage()">
                <ng-icon name="lucideRefreshCw" aria-hidden="true" /> Reactivar acceso
              </button>
            } @else {
              <button type="button" class="dc-button dc-button--secondary" (click)="openRenewal(a)" [disabled]="busy() || !canManage()">
                <ng-icon name="lucideLink2" aria-hidden="true" /> Reenviar invitación
              </button>
            }
          } @else {
            @if (!a.activated) {
              <button type="button" class="dc-button dc-button--secondary" (click)="openRenewal(a)" [disabled]="busy() || !canManage()"><ng-icon name="lucideLink2" aria-hidden="true" /> Nuevo enlace</button>
            } @else {
              <button type="button" class="dc-button dc-button--secondary" (click)="openEdit(a)" [disabled]="busy() || !canManage()"><ng-icon name="lucidePencil" aria-hidden="true" /> Editar acceso</button>
            }
            <button type="button" class="dc-button dc-button--quiet team-menu-trigger" [cdkMenuTriggerFor]="accessOptions"
              [attr.aria-label]="'Más opciones de ' + a.name" title="Más opciones" [disabled]="busy()"><ng-icon name="lucideEllipsis" aria-hidden="true" /></button>
            <ng-template #accessOptions>
              <div cdkMenu class="team-menu">
                @if (!a.activated && canManage()) { <button type="button" cdkMenuItem (cdkMenuItemTriggered)="openEdit(a)"><ng-icon name="lucidePencil" aria-hidden="true" /> Editar acceso</button> }
                <button type="button" cdkMenuItem class="team-revoke" (cdkMenuItemTriggered)="openRevoke(a)"><ng-icon name="lucideUserRoundX" aria-hidden="true" /> Revocar acceso</button>
              </div>
            </ng-template>
          }
        </div>
      </article>
    } @empty {
      @if (capabilities()) {
        <div class="team-empty">
          <span class="team-icon"><ng-icon name="lucideUsers" aria-hidden="true" /></span>
          <h3>Todavía no asignaste personas</h3>
          <p>Invitá a tu secretaria para delegar la agenda o el alta de pacientes sin compartir tu cuenta.</p>
          @if (canManage()) {
            <button type="button" class="dc-button dc-button--primary primary" (click)="openInvite()" [disabled]="busy()">
              <ng-icon name="lucideUserPlus" aria-hidden="true" /> Invitar a Secretaría
            </button>
          }
        </div>
      } @else if (!error()) {
        <p class="team-empty" role="status">Cargando accesos…</p>
      }
    }
  </section>
  <dialog #accessDialog class="staff-dialog" aria-labelledby="access-dialog-title" (cancel)="busy() && $event.preventDefault()"
    (close)="clear(); invitation.set(null); renewing.set(null); revoking.set(null); error.set('')">
    <header class="staff-dialog-header">
      <h2 id="access-dialog-title">{{ invitation() ? 'Compartí la invitación' : revoking() ? 'Revocar acceso' : renewing() ? 'Generar nuevo enlace' : selected() ? (selected()!.active ? 'Editar acceso' : 'Reactivar acceso') : 'Invitar a Secretaría' }}</h2>
      <button type="button" (click)="closeDialog()" [disabled]="busy()">Cerrar</button>
    </header>
    <div class="staff-dialog-body">
      @if (error()) { <p role="alert" class="notice error">{{error()}}</p> }
      @if (invitation(); as invite) {
        <section class="invite-result">
          <h3>Invitación creada</h3>
          <p>El enlace es privado, vence en 6 horas y se puede usar una sola vez.</p>
          @if (invite.emailQueued) { <p>El correo quedó en cola para <strong>{{invite.email}}</strong>.</p> }
          @else { <p>Copiá el enlace y compartilo en privado con <strong>{{invite.email}}</strong>.</p> }
          <label>Enlace de invitación<input readonly [value]="invite.url" (click)="$any($event.target).select()" /></label>
          <div class="actions">
            <button type="button" class="primary" (click)="copyInvitation()">
              <ng-icon [name]="copied() ? 'lucideCheck' : 'lucideCopy'" aria-hidden="true" />
              {{copied() ? 'Enlace copiado' : 'Copiar enlace'}}
            </button>
            @if (invite.phone) {
              <a class="dc-button dc-button--secondary" [href]="whatsappUrl(invite)" target="_blank" rel="noopener noreferrer">
                <ng-icon name="lucideMessageCircle" aria-hidden="true" /> Compartir por WhatsApp
              </a>
            }
          </div>
        </section>
      } @else if (revoking(); as access) {
        <p>{{access.name}} perderá el acceso inmediatamente. Podrás reactivarlo más adelante desde esta lista.</p>
        <button type="button" (click)="revoke(access)" [disabled]="busy()">Confirmar revocación</button>
      } @else if (renewing(); as access) {
        <p>El enlace anterior de {{access.name}} dejará de funcionar y se generará uno nuevo.</p>
        <button type="button" class="primary" (click)="renew(access)" [disabled]="busy() || !canManage()">Generar enlace</button>
      } @else {
        @if (!capabilities()) {
          <p class="muted">{{error() ? 'Reintentá desde Actualizar asignaciones.' : 'Cargando consultorios, especialidades y permisos…'}}</p>
        } @else if (!clinics().length && !availableSpecialties().length) {
          <div class="empty-state">
            <h3>Configurá un consultorio o especialidad primero</h3>
            <p class="muted">Necesitás al menos un consultorio activo o una especialidad configurada para asignar permisos.</p>
            @if (embedded()) {
              <button type="button" class="dc-button dc-button--primary primary" (click)="closeDialog(); missingClinicsRequested.emit()">Ir a configurar consultorios</button>
            } @else {
              <a routerLink="/clinics" [queryParams]="{ returnTo: '/secretaries' }">Ir a Consultorios y horarios →</a>
            }
          </div>
        } @else {
          <form ngNativeValidate (ngSubmit)="form.valid && canSubmitForm() && save()" #form="ngForm">
            <fieldset [disabled]="busy() || !canManage()">
              <legend class="sr-only">Datos y permisos</legend>
              <label>Nombre<input name="name" autocomplete="name" [(ngModel)]="name" required maxlength="160" /></label>
              @if (!selected()) {
                <label>Correo electrónico<input type="email" name="email" [(ngModel)]="email" required maxlength="254" /></label>
              } @else {
                <label>Correo electrónico<input type="email" name="email" [value]="selected()!.email" readonly disabled /></label>
              }
              <div class="picker-field">
                <label for="staff-invitation-phone">Teléfono para WhatsApp (opcional)</label>
                <app-phone-input inputId="staff-invitation-phone" name="phone" [(ngModel)]="phone" [minimumE164Length]="9" [showErrors]="form.submitted" />
              </div>

              @if (clinics().length) {
                <div class="form-group" role="group" aria-labelledby="staff-agenda-permissions">
                  <h3 id="staff-agenda-permissions">Agenda y turnos</h3>
                  <label class="permission-choice">
                    <input type="radio" name="agendaPreset" value="none" [ngModel]="agendaPreset()" (ngModelChange)="setAgendaPreset($event)" />
                    <span><strong>Sin acceso a agenda</strong><small>No verá consultorios ni turnos.</small></span>
                  </label>
                  <label class="permission-choice">
                    <input type="radio" name="agendaPreset" value="view" [ngModel]="agendaPreset()" (ngModelChange)="setAgendaPreset($event)" />
                    <span><strong>Solo ver agenda</strong><small>Puede consultar horarios y turnos.</small></span>
                  </label>
                  <label class="permission-choice">
                    <input type="radio" name="agendaPreset" value="manage" [ngModel]="agendaPreset()" (ngModelChange)="setAgendaPreset($event)" />
                    <span><strong>Gestionar turnos</strong><small>Puede crear, reprogramar, cancelar y cambiar estados.</small></span>
                  </label>
                  @if (agendaPreset() !== 'custom') {
                    <button type="button" (click)="setAgendaPreset('custom')">Personalizar permisos de agenda</button>
                  }
                  @if (agendaPreset() === 'custom') {
                    @for (p of agendaMutationOptions; track p.id) {
                      <label class="check">
                        <input type="checkbox" [checked]="permissions.includes(p.id)" (change)="togglePermission(p.id, $any($event.target).checked)" />
                        {{p.label}}
                      </label>
                    }
                  }
                  @if (agendaEnabled()) {
                    <div class="form-subgroup" role="group" aria-labelledby="staff-clinics">
                      <h4 id="staff-clinics">Consultorios habilitados</h4>
                      @for (c of clinics(); track c.id) {
                        <label class="check">
                          <input type="checkbox" [checked]="clinicIds.includes(c.id)" (change)="toggleClinic(c.id, $any($event.target).checked)" />
                          {{formatClinicWithModality(c.name, c.modality)}}
                        </label>
                      }
                    </div>
                  }
                </div>
              }

              @if (availableSpecialties().length) {
                <div class="form-group" role="group" aria-labelledby="staff-clinical-permissions">
                  <h3 id="staff-clinical-permissions">Pacientes y documentos</h3>
                  <p class="muted">Elegí qué acciones puede hacer en Historia Clínica. Las consultas médicas, estudios y la confección de recetas quedan siempre reservadas al profesional.</p>
                  @for (p of clinicalPermissionOptions; track p.id) {
                    <label class="check">
                      <input type="checkbox" [checked]="permissions.includes(p.id)" (change)="togglePermission(p.id, $any($event.target).checked)" />
                      <span><strong>{{p.label}}</strong> — {{p.description}}</span>
                    </label>
                  }
                  @if (clinicalEnabled()) {
                    <div class="form-subgroup" role="group" aria-labelledby="staff-specialties">
                      <h4 id="staff-specialties">Especialidades habilitadas</h4>
                      @for (spec of availableSpecialties(); track spec.id) {
                        <label class="check">
                          <input type="checkbox" [checked]="specialtyContextIds.includes(spec.id)" (change)="toggleSpecialty(spec.id, $any($event.target).checked)" />
                          {{spec.specialty.name}}
                        </label>
                      }
                    </div>
                  }
                </div>
              }

              <div class="actions form-actions">
                @if (validationHint(); as hint) { <p class="muted">{{hint}}</p> }
                <button type="submit" [disabled]="busy() || !canSubmitForm() || !canManage()">
                  {{busy() ? 'Guardando…' : selected() ? (selected()!.active ? 'Guardar cambios' : 'Reactivar y guardar') : 'Crear invitación'}}
                </button>
              </div>
            </fieldset>
          </form>
        }
      }
    </div>
  </dialog>
</div>`,
})
export class SecretariesComponent {
  readonly embedded = input(false);
  readonly secretariesChanged = output<StaffAccess[]>();
  readonly missingClinicsRequested = output<void>();
  readonly formatClinicWithModality = formatClinicWithModality;

  private readonly document = inject(DOCUMENT);
  private readonly accessDialog = viewChild<ElementRef<HTMLDialogElement>>('accessDialog');
  private readonly http = inject(HttpClient);
  private readonly clinicsApi = inject(ClinicsService);
  private readonly workspace = inject(WorkspaceStore);
  private readonly auth = inject(AuthService, { optional: true });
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
  readonly busy = signal(false);
  readonly error = signal('');
  readonly invitation = signal<Invitation | null>(null);
  readonly copied = signal(false);
  readonly capabilities = signal<StaffAccessList['capabilities'] | null>(null);
  readonly now = signal(Date.now());

  readonly agendaMutationOptions = STAFF_PERMISSIONS.filter(p => AGENDA_MUTATION_PERMISSIONS.includes(p.id));
  readonly clinicalPermissionOptions = STAFF_PERMISSIONS.filter(p => p.group === 'clinical');

  name = '';
  email = '';
  phone: string | null = null;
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

  openInvite(): void {
    this.clear();
    this.showDialog();
  }
  openEdit(access: StaffAccess): void {
    this.edit(access);
    this.showDialog();
  }
  openRenewal(access: StaffAccess): void {
    this.renewing.set(access);
    this.showDialog();
  }
  openRevoke(access: StaffAccess): void {
    this.revoking.set(access);
    this.showDialog();
  }
  closeDialog(): void {
    this.accessDialog()?.nativeElement.close();
  }
  private showDialog(): void {
    this.error.set('');
    this.accessDialog()?.nativeElement.showModal();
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
      const delay = computeProactiveRenewalDelayMs(caps.validUntil, Date.now());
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
          validUntil: new Date(Date.now() + CAPABILITY_GRACE_EXTENSION_MS).toISOString(),
        });
      }
      this.scheduleCapRenewal(capabilityRetryDelayMs(nextAttempt), nextAttempt);
      return;
    }
    this.applyCapabilities({ manage: false, reason: 'ENTITLEMENTS_UNAVAILABLE', validUntil: null }, true);
  }

  canManage() {
    const c = this.capabilities();
    return !!c && c.manage && Date.parse(c.validUntil ?? '') > this.now();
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
    this.selected.set(a);
    this.name = a.name;
    this.email = a.email;
    this.phone = a.phone || null;
    this.clinicIds = [...a.clinicIds];
    this.specialtyContextIds = [...(a.specialtyContextIds ?? [])];
    this.permissions = normalizeStaffPermissions(a.permissions);
    // If reactivating a revoked secretary whose clinics/specialties were cleared on revoke, auto-select defaults when unique.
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
        'Te invito a trabajar como secretaría en DoctorChart. Abrí este enlace privado y creá tu acceso (vence en 6 horas): ' +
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
        const url = new URL('/staff/activate', this.document.location.origin);
        url.hash = new URLSearchParams({ invite: result.invitationCode }).toString();
        this.copied.set(false);
        this.invitation.set({
          url: url.href,
          phone: contact.phone,
          email: contact.email,
          expiresAt: result.expiresAt,
          emailQueued: result.emailQueued === true,
        });
      }
      if (this.destroy.destroyed) return;
      this.busy.set(false);
      if (selected) this.closeDialog();
      else this.renewing.set(null);
      this.clear();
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
      this.closeDialog();
      await this.load();
    } catch (e) {
      this.error.set(staffError(e));
    } finally {
      this.busy.set(false);
    }
  }
}
