import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { Router } from '@angular/router';
import { ServerClockService } from '../../core/services/server-clock.service';
import {
  CAPABILITY_GRACE_EXTENSION_MS,
  CAPABILITY_RENEWAL_LEAD_MS,
  MAX_SILENT_CAPABILITY_RETRIES,
  capabilityRetryDelayMs,
  computeProactiveRenewalDelayMs,
} from '../clinics/capability-resilience';
import {
  Assignment,
  StaffDoctorAssignment,
  StaffPendingInvitation,
  StaffPermission,
  StaffService,
  StaffSpecialtyAssignment,
  StaffUnavailableDoctor,
  staffError,
} from './staff.service';

@Injectable({ providedIn: 'root' })
export class StaffPortalService {
  readonly api = inject(StaffService);
  private readonly router = inject(Router);
  private readonly serverClock = inject(ServerClockService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly doctors = signal<StaffDoctorAssignment[]>([]);
  readonly assignments = signal<Assignment[]>([]);
  readonly unavailable = signal<StaffUnavailableDoctor[]>([]);
  readonly pendingInvitations = signal<StaffPendingInvitation[]>([]);
  readonly acceptingInvitationId = signal<string | null>(null);
  readonly loading = signal(false);
  readonly loaded = signal(false);
  readonly error = signal('');
  readonly busy = signal(false);

  readonly doctorId = signal('');
  readonly selectedClinicKey = signal('');
  readonly selectedSpecialtyId = signal<number | null>(null);

  // Clock offset (clientNow - serverNow) in ms so validUntil comparisons are immune to local clock skew.
  private readonly serverClockOffsetMs = signal(0);
  private readonly lastClinicByDoctor = new Map<string, string>();
  private readonly lastSpecialtyByDoctor = new Map<string, number>();
  private preferredDoctorId: string | null = null;
  private inFlight: Promise<void> | null = null;
  private inFlightForeground = false;
  private renewalTimer: ReturnType<typeof setTimeout> | null = null;
  private expiryTimer: ReturnType<typeof setTimeout> | null = null;
  private retryCount = 0;
  private epoch = 0;
  private readonly onResume = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    if (!this.loaded()) return;
    if (typeof this.api.session === 'function' && !this.api.session()) return;
    if (this.retryCount > 0 || this.isNearLeaseExpiry()) {
      void this.load(true);
    }
  };

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.onResume);
      window.addEventListener('focus', this.onResume);
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.onResume);
    }
    this.destroyRef.onDestroy(() => {
      this.epoch++;
      this.clearLeaseTimers();
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', this.onResume);
        window.removeEventListener('focus', this.onResume);
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', this.onResume);
      }
    });
  }

  readonly doctorOptions = computed(() => {
    const list = this.doctors();
    return list.map((doc, index) => {
      const cleanName = doc.doctorName && doc.doctorName !== 'Profesional asignado' ? doc.doctorName : '';
      const unique = cleanName && list.filter(other => other.doctorName === cleanName).length === 1;
      const hint = doc.clinics[0]?.clinicName || doc.specialties[0]?.name || '';
      return {
        id: doc.ownerId,
        label: unique ? cleanName : `${cleanName || 'Profesional'} ${index + 1}${hint ? ' · ' + hint : ''}`,
      };
    });
  });

  readonly activeDoctor = computed<StaffDoctorAssignment | null>(
    () => this.doctors().find(d => d.ownerId === this.doctorId()) ?? null,
  );

  readonly doctorClinicAssignments = computed<Assignment[]>(() =>
    this.assignments().filter(item => item.ownerId === this.doctorId()),
  );

  readonly activeClinicAssignment = computed<Assignment | null>(
    () => this.doctorClinicAssignments().find(item => this.clinicKey(item) === this.selectedClinicKey()) ?? null,
  );

  readonly doctorSpecialties = computed<StaffSpecialtyAssignment[]>(
    () => this.activeDoctor()?.specialties ?? [],
  );

  readonly activeSpecialty = computed<StaffSpecialtyAssignment | null>(() => {
    const id = this.selectedSpecialtyId();
    return this.doctorSpecialties().find(s => s.id === id) ?? null;
  });

  clinicKey(item: Pick<Assignment, 'ownerId' | 'clinicId'>): string {
    return `${item.ownerId}|${item.clinicId}`;
  }

  private serverNow(clientNow = Date.now()): number {
    return clientNow - this.serverClockOffsetMs();
  }

  private clearLeaseTimers(): void {
    if (this.renewalTimer) {
      clearTimeout(this.renewalTimer);
      this.renewalTimer = null;
    }
    if (this.expiryTimer) {
      clearTimeout(this.expiryTimer);
      this.expiryTimer = null;
    }
  }

  private scheduleRenewal(delayMs: number, epoch: number): void {
    if (this.renewalTimer) clearTimeout(this.renewalTimer);
    this.renewalTimer = setTimeout(() => {
      this.renewalTimer = null;
      if (epoch !== this.epoch) return;
      void this.load(true);
    }, delayMs);
  }

  private earliestValidUntilMs(): number | null {
    let earliest: number | null = null;
    const inspect = (iso: string | null | undefined) => {
      if (typeof iso !== 'string' || !iso.trim()) return;
      const ms = Date.parse(iso);
      if (!Number.isFinite(ms)) return;
      if (earliest === null || ms < earliest) earliest = ms;
    };
    for (const doc of this.doctors()) inspect(doc.validUntil);
    for (const item of this.assignments()) inspect(item.validUntil);
    return earliest;
  }

  private isNearLeaseExpiry(now = this.serverNow()): boolean {
    const earliest = this.earliestValidUntilMs();
    return earliest !== null && earliest - now <= CAPABILITY_RENEWAL_LEAD_MS;
  }

  private extendLeaseGrace(now = this.serverNow()): void {
    const threshold = now + 5_000;
    const graceIso = new Date(now + CAPABILITY_GRACE_EXTENSION_MS).toISOString();
    const shouldExtend = (iso: string | null | undefined) => {
      if (typeof iso !== 'string' || !iso.trim()) return false;
      const ms = Date.parse(iso);
      return Number.isFinite(ms) && ms <= threshold;
    };
    this.doctors.update(list =>
      list.some(doc => shouldExtend(doc.validUntil))
        ? list.map(doc => (shouldExtend(doc.validUntil) ? { ...doc, validUntil: graceIso } : doc))
        : list,
    );
    this.assignments.update(list =>
      list.some(item => shouldExtend(item.validUntil))
        ? list.map(item => (shouldExtend(item.validUntil) ? { ...item, validUntil: graceIso } : item))
        : list,
    );
  }

  private scheduleLeaseTimers(epoch: number): void {
    this.clearLeaseTimers();
    const earliest = this.earliestValidUntilMs();
    if (earliest === null) {
      this.retryCount = 0;
      return;
    }
    const now = this.serverNow();
    const remaining = earliest - now;
    if (remaining <= 0) {
      if (this.retryCount < MAX_SILENT_CAPABILITY_RETRIES) {
        this.retryCount += 1;
        this.extendLeaseGrace(now);
        this.scheduleRenewal(capabilityRetryDelayMs(this.retryCount), epoch);
      }
      return;
    }
    this.retryCount = 0;
    const proactive = computeProactiveRenewalDelayMs(new Date(earliest).toISOString(), now);
    if (proactive !== null) {
      this.scheduleRenewal(proactive, epoch);
    }
    this.expiryTimer = setTimeout(() => {
      this.expiryTimer = null;
      if (epoch !== this.epoch) return;
      if (
        this.retryCount < MAX_SILENT_CAPABILITY_RETRIES &&
        (this.doctors().length > 0 || this.assignments().length > 0)
      ) {
        this.retryCount += 1;
        this.extendLeaseGrace();
        if (!this.inFlight && !this.renewalTimer) {
          void this.load(true);
        }
      }
    }, Math.min(remaining + 5, 2_147_483_647));
  }

  load(background = false): Promise<void> {
    if (this.inFlight) {
      if (!background) this.inFlightForeground = true;
      return this.inFlight;
    }
    const epoch = this.epoch;
    this.inFlightForeground = !background;
    if (!background) {
      this.loading.set(true);
      this.error.set('');
    }
    const run = this.api
      .assignments()
      .then(res => {
        if (epoch !== this.epoch) return;
        const clientNow = Date.now();
        const serverNowMs = res.serverNow ? Date.parse(res.serverNow) : Number.NaN;
        this.serverClockOffsetMs.set(Number.isFinite(serverNowMs) ? clientNow - serverNowMs : 0);
        if (Number.isFinite(serverNowMs)) {
          this.serverClock?.sync(serverNowMs, clientNow);
        }
        const doctors = this.normalizeDoctors(res.doctors, res.items ?? []);
        this.doctors.set(doctors);
        this.assignments.set(res.items ?? []);
        this.unavailable.set(res.unavailable ?? []);
        this.pendingInvitations.set(res.pendingInvitations ?? []);
        this.loaded.set(true);
        this.error.set('');
        this.reconcileSelection();
        this.scheduleLeaseTimers(epoch);
      })
      .catch(err => {
        if (epoch !== this.epoch) return;
        const status = (err as { status?: number })?.status ?? 0;
        if (status === 401) {
          this.invalidateSession();
          return;
        }
        if (status === 403) {
          this.clearLeaseTimers();
          this.retryCount = 0;
          this.doctors.set([]);
          this.assignments.set([]);
          this.reconcileSelection();
          this.error.set(staffError(err));
          return;
        }
        const hadActive = this.doctors().length > 0 || this.assignments().length > 0;
        if (hadActive && this.retryCount < MAX_SILENT_CAPABILITY_RETRIES) {
          this.retryCount += 1;
          this.extendLeaseGrace();
          this.clearLeaseTimers();
          this.scheduleRenewal(capabilityRetryDelayMs(this.retryCount), epoch);
          return;
        }
        if (this.inFlightForeground || !hadActive) {
          this.error.set(staffError(err));
        }
      })
      .finally(() => {
        if (!background) {
          this.loading.set(false);
        }
        if (this.inFlight === run) {
          this.inFlight = null;
          this.inFlightForeground = false;
        }
      });
    this.inFlight = run;
    return run;
  }

  private normalizeDoctors(
    doctors: StaffDoctorAssignment[] | undefined,
    items: Assignment[],
  ): StaffDoctorAssignment[] {
    if (doctors && doctors.length > 0) {
      return doctors;
    }
    const grouped = new Map<string, StaffDoctorAssignment>();
    for (const item of items) {
      let entry = grouped.get(item.ownerId);
      if (!entry) {
        entry = {
          ownerId: item.ownerId,
          accessId: item.accessId,
          doctorName: item.doctorName || 'Profesional asignado',
          permissions: item.permissions,
          validUntil: item.validUntil,
          clinics: [],
          specialties: [],
        };
        grouped.set(item.ownerId, entry);
      }
      entry.clinics.push({
        clinicId: item.clinicId,
        clinicName: item.clinicName,
        timezone: item.timezone,
        modality: item.modality,
      });
    }
    return [...grouped.values()];
  }

  setPreferredDoctor(ownerId: string | null | undefined): void {
    this.preferredDoctorId = ownerId?.trim() || null;
  }

  async acceptInvitation(accessId: string): Promise<{ accessId: string; ownerId: string; doctorName: string } | null> {
    if (!accessId || this.acceptingInvitationId() || this.busy()) return null;
    this.acceptingInvitationId.set(accessId);
    this.error.set('');
    try {
      const accepted = await this.api.acceptPendingInvitation(accessId);
      this.setPreferredDoctor(accepted.ownerId);
      await this.load();
      return accepted;
    } catch (err) {
      const status = (err as { status?: number })?.status ?? 0;
      if (status === 401) {
        this.invalidateSession();
        return null;
      }
      this.error.set(
        status === 404
          ? 'La invitación venció, fue revocada o ya fue aceptada. Pedile al profesional un nuevo enlace.'
          : staffError(err),
      );
      void this.load(true);
      return null;
    } finally {
      this.acceptingInvitationId.set(null);
    }
  }

  private reconcileSelection(): void {
    const docs = this.doctors();
    if (!docs.length) {
      this.doctorId.set('');
      this.selectedClinicKey.set('');
      this.selectedSpecialtyId.set(null);
      return;
    }
    if (this.preferredDoctorId) {
      const preferred = docs.find(d => d.ownerId === this.preferredDoctorId);
      this.preferredDoctorId = null;
      if (preferred) {
        this.selectDoctor(preferred.ownerId);
        return;
      }
    }
    const currentDoctor = docs.find(d => d.ownerId === this.doctorId());
    if (!currentDoctor) {
      this.selectDoctor(docs[0].ownerId);
      return;
    }
    this.reconcileDoctorScopes(currentDoctor);
  }

  private reconcileDoctorScopes(doc: StaffDoctorAssignment): void {
    const clinicAssignments = this.assignments().filter(a => a.ownerId === doc.ownerId);
    const preferredClinic = this.lastClinicByDoctor.get(doc.ownerId);
    if (clinicAssignments.some(a => this.clinicKey(a) === this.selectedClinicKey())) {
      // Keep current selection
    } else if (preferredClinic && clinicAssignments.some(a => this.clinicKey(a) === preferredClinic)) {
      this.selectedClinicKey.set(preferredClinic);
    } else if (clinicAssignments.length >= 1) {
      const firstKey = this.clinicKey(clinicAssignments[0]);
      this.selectedClinicKey.set(firstKey);
      this.lastClinicByDoctor.set(doc.ownerId, firstKey);
    } else {
      this.selectedClinicKey.set('');
    }

    const specs = doc.specialties ?? [];
    const preferredSpec = this.lastSpecialtyByDoctor.get(doc.ownerId);
    if (specs.some(s => s.id === this.selectedSpecialtyId())) {
      // Keep current specialty
    } else if (preferredSpec && specs.some(s => s.id === preferredSpec)) {
      this.selectedSpecialtyId.set(preferredSpec);
    } else if (specs.length >= 1) {
      this.selectedSpecialtyId.set(specs[0].id);
      this.lastSpecialtyByDoctor.set(doc.ownerId, specs[0].id);
    } else {
      this.selectedSpecialtyId.set(null);
    }
  }

  selectDoctor(ownerId: string): void {
    const doc = this.doctors().find(d => d.ownerId === ownerId);
    if (!doc) {
      this.doctorId.set('');
      this.selectedClinicKey.set('');
      this.selectedSpecialtyId.set(null);
      return;
    }
    this.doctorId.set(doc.ownerId);
    this.reconcileDoctorScopes(doc);
  }

  selectClinic(key: string): void {
    const valid = this.doctorClinicAssignments().some(item => this.clinicKey(item) === key);
    this.selectedClinicKey.set(valid ? key : '');
    if (valid && this.doctorId()) {
      this.lastClinicByDoctor.set(this.doctorId(), key);
    }
  }

  selectSpecialty(specialtyContextId: number): void {
    const valid = this.doctorSpecialties().some(s => s.id === specialtyContextId);
    this.selectedSpecialtyId.set(valid ? specialtyContextId : null);
    if (valid && this.doctorId()) {
      this.lastSpecialtyByDoctor.set(this.doctorId(), specialtyContextId);
    }
  }

  hasPermission(permission: StaffPermission, now = Date.now()): boolean {
    const doc = this.activeDoctor();
    if (!doc || !doc.permissions.includes(permission)) return false;
    const validUntil = Date.parse(doc.validUntil);
    if (!Number.isFinite(validUntil)) return true;
    return validUntil > now - this.serverClockOffsetMs();
  }

  canAgenda(permission: StaffPermission, now = Date.now()): boolean {
    const item = this.activeClinicAssignment();
    if (!item || !item.permissions.includes(permission)) return false;
    const validUntil = Date.parse(item.validUntil);
    if (!Number.isFinite(validUntil)) return true;
    return validUntil > now - this.serverClockOffsetMs();
  }

  canClinical(permission: StaffPermission, now = Date.now()): boolean {
    return !!this.activeSpecialty() && this.hasPermission(permission, now);
  }

  firstAllowedRoute(): string {
    if (this.hasPermission('view') && this.doctorClinicAssignments().length > 0) {
      return '/app/staff/calendar';
    }
    if (this.hasPermission('patients_view') && this.doctorSpecialties().length > 0) {
      return '/app/staff/patients';
    }
    if (this.hasPermission('patients_create') && this.doctorSpecialties().length > 0) {
      return '/app/staff/patients/new';
    }
    return '/app/staff/calendar';
  }

  reset(): void {
    this.epoch++;
    this.clearLeaseTimers();
    this.retryCount = 0;
    this.inFlight = null;
    this.inFlightForeground = false;
    this.doctors.set([]);
    this.assignments.set([]);
    this.unavailable.set([]);
    this.pendingInvitations.set([]);
    this.acceptingInvitationId.set(null);
    this.loaded.set(false);
    this.error.set('');
    this.doctorId.set('');
    this.selectedClinicKey.set('');
    this.selectedSpecialtyId.set(null);
    this.serverClockOffsetMs.set(0);
    this.lastClinicByDoctor.clear();
    this.lastSpecialtyByDoctor.clear();
    this.preferredDoctorId = null;
  }

  invalidateSession(): void {
    this.api.session.set(null);
    this.reset();
    void this.router.navigateByUrl('/app/staff/login');
  }
}
