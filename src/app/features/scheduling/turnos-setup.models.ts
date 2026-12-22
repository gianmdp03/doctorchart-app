import type { Publication } from '../../core/models/booking-publication.model';
import { civilDate } from '../calendar/bookings.models';
import type {
  AppointmentModality,
  Clinic,
  ClinicCapabilities,
  TeleconsultationSetting,
} from '../clinics/clinics.models';
import type { ClinicSchedule } from '../schedules/schedules.models';
import type { StaffAccess } from '../staff/staff.service';
import type { GoogleMeetStatus } from '../../core/services/google-meet.service';

export type TurnosSetupStepKey =
  | 'welcome'
  | 'modalities'
  | 'teleconsultation'
  | 'schedules'
  | 'weekly-review'
  | 'publication'
  | 'secretaries'
  | 'summary';

export type TurnosStepStatus =
  | 'pending'
  | 'in_progress'
  | 'completed'
  | 'optional_unconfigured'
  | 'skipped'
  | 'unavailable'
  | 'needs_attention';

export type OnlineBookingReadiness =
  | 'unavailable_in_plan'
  | 'not_configured'
  | 'draft_incomplete'
  | 'paused_by_user'
  | 'published_invalid'
  | 'published_active';

export type TurnosSetupMode = 'first_time' | 'resume_partial' | 'reconfigure';

export interface TurnosSetupProgress {
  lastStep: TurnosSetupStepKey;
  visitedSteps: TurnosSetupStepKey[];
  wantsInPerson: boolean | null;
  wantsTeleconsultation: boolean | null;
  skippedSteps: TurnosSetupStepKey[];
  updatedAt: string;
}

export interface TurnosAgendaSummary {
  key: string;
  clinicId: string;
  name: string;
  modality: AppointmentModality;
  specialtyContextId?: string;
  specialtyName?: string;
  active: boolean;
  hasSchedule: boolean;
  blockCount: number;
  daysCount: number;
  needsGoogleMeet: boolean;
  status: 'ready' | 'missing_hours' | 'inactive' | 'needs_google';
}

export interface TurnosSetupStepMeta {
  key: TurnosSetupStepKey;
  number: number;
  title: string;
  shortTitle: string;
  required: boolean;
  status: TurnosStepStatus;
  statusLabel: string;
  summary: string;
  available: boolean;
  disabledReason?: string;
}

export interface TurnosSetupWarning {
  id: string;
  severity: 'warning' | 'info';
  message: string;
  step: TurnosSetupStepKey;
  actionLabel: string;
}

export interface TurnosOperationalInput {
  clinics: Clinic[];
  capabilities: ClinicCapabilities | null;
  teleconsultations: TeleconsultationSetting[];
  googleMeetStatus: GoogleMeetStatus;
  googleMeetLoaded: boolean;
  schedulesByClinic: ReadonlyMap<string, ClinicSchedule>;
  publication: Publication | null;
  secretaries: StaffAccess[];
  secretariesCanManage: boolean | null;
  readySpecialties: { id: string; name: string }[];
  isBasicPlan: boolean;
  featureFlags: {
    calendarEnabled: boolean;
    schedulesEnabled: boolean;
    publicAppointmentsEnabled: boolean;
    staffEnabled: boolean;
  };
  progress: TurnosSetupProgress | null;
  activeStep?: TurnosSetupStepKey;
}

export interface TurnosReadinessSummary {
  mode: TurnosSetupMode;
  canManageManualAgenda: boolean;
  hasOperationalModality: boolean;
  hasInPersonOperational: boolean;
  hasTeleconsultationOperational: boolean;
  teleconsultationNeedsGoogle: boolean;
  hasConfiguredSchedule: boolean;
  onlineBookingAvailable: boolean;
  onlineBookingReadiness: OnlineBookingReadiness;
  initialSetupCompleted: boolean;
  mandatoryCompletedCount: number;
  mandatoryTotalCount: number;
  progressPercent: number;
  recommendedResumeStep: TurnosSetupStepKey;
  agendas: TurnosAgendaSummary[];
  steps: TurnosSetupStepMeta[];
  warnings: TurnosSetupWarning[];
  missingMandatorySteps: TurnosSetupStepMeta[];
  activeInPersonClinics: Clinic[];
  enabledTeleconsultations: TeleconsultationSetting[];
  activeSecretariesCount: number;
  pendingSecretariesCount: number;
}

export const TURNOS_SETUP_STEP_ORDER: readonly TurnosSetupStepKey[] = [
  'welcome',
  'modalities',
  'teleconsultation',
  'schedules',
  'weekly-review',
  'publication',
  'secretaries',
  'summary',
] as const;

export function isTurnosSetupStepKey(raw: string | null | undefined): raw is TurnosSetupStepKey {
  return !!raw && (TURNOS_SETUP_STEP_ORDER as readonly string[]).includes(raw);
}

export function createEmptyProgress(): TurnosSetupProgress {
  return {
    lastStep: 'welcome',
    visitedSteps: ['welcome'],
    wantsInPerson: null,
    wantsTeleconsultation: null,
    skippedSteps: [],
    updatedAt: new Date().toISOString(),
  };
}

export function parseTurnosSetupProgress(raw: string | null): TurnosSetupProgress | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<TurnosSetupProgress> | null;
    if (!parsed || typeof parsed !== 'object') return null;
    const lastStep = isTurnosSetupStepKey(parsed.lastStep) ? parsed.lastStep : 'welcome';
    const visitedSteps: TurnosSetupStepKey[] = Array.isArray(parsed.visitedSteps)
      ? parsed.visitedSteps.filter((step): step is TurnosSetupStepKey => isTurnosSetupStepKey(step))
      : ['welcome'];
    const skippedSteps: TurnosSetupStepKey[] = Array.isArray(parsed.skippedSteps)
      ? parsed.skippedSteps.filter((step): step is TurnosSetupStepKey => isTurnosSetupStepKey(step))
      : [];
    return {
      lastStep,
      visitedSteps: [...new Set(visitedSteps)],
      wantsInPerson: typeof parsed.wantsInPerson === 'boolean' ? parsed.wantsInPerson : null,
      wantsTeleconsultation: typeof parsed.wantsTeleconsultation === 'boolean' ? parsed.wantsTeleconsultation : null,
      skippedSteps: [...new Set(skippedSteps)],
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

function countWeeklyBlocks(
  schedule: ClinicSchedule | undefined,
  specialtyContextId?: string,
): { blockCount: number; daysCount: number; hasValidFutureException: boolean } {
  if (!schedule) return { blockCount: 0, daysCount: 0, hasValidFutureException: false };
  let blockCount = 0;
  let daysCount = 0;
  for (const day of schedule.weekly) {
    const matching = day.ranges.filter(
      range => !specialtyContextId || String(range.specialtyContextId) === String(specialtyContextId),
    );
    if (matching.length > 0) {
      daysCount += 1;
      blockCount += matching.length;
    }
  }
  const today = civilDate(new Date().toISOString(), 'America/Argentina/Buenos_Aires');
  const hasValidFutureException = schedule.exceptions.some(
    ex =>
      ex.through >= today &&
      ex.ranges.some(range => !specialtyContextId || String(range.specialtyContextId) === String(specialtyContextId)),
  );
  return { blockCount, daysCount, hasValidFutureException };
}

function evaluatePublicationValidity(
  publication: Publication | null,
  clinics: Clinic[],
  teleconsultations: TeleconsultationSetting[],
  schedulesByClinic: ReadonlyMap<string, ClinicSchedule>,
  readySpecialties: { id: string; name: string }[],
  googleMeetRequiredAndMissing: boolean,
): {
  hasSpecialties: boolean;
  hasReadyAgenda: boolean;
  hasProfile: boolean;
  teleconsultationBlockedByGoogle: boolean;
  ready: boolean;
} {
  if (!publication) {
    return {
      hasSpecialties: false,
      hasReadyAgenda: false,
      hasProfile: false,
      teleconsultationBlockedByGoogle: false,
      ready: false,
    };
  }
  const readyIds = new Set(readySpecialties.map(s => s.id));
  const selectedSpecs = (publication.specialtyContextIds ?? []).filter(id => readyIds.has(String(id)));
  const hasSpecialties = selectedSpecs.length > 0;

  const clinicMap = new Map(clinics.map(c => [c.id, c]));
  const enabledEntries = publication.clinics.filter(entry => entry.enabled);
  const chosenClinics = enabledEntries
    .map(entry => clinicMap.get(entry.clinicId))
    .filter((clinic): clinic is Clinic => !!clinic && clinic.status === 'ACTIVE');

  let hasReadyAgenda = false;
  let teleconsultationBlockedByGoogle = false;

  for (const clinic of chosenClinics) {
    const isVirtual = clinic.modality === 'TELECONSULTATION';
    if (isVirtual && googleMeetRequiredAndMissing) {
      teleconsultationBlockedByGoogle = true;
      continue;
    }
    const schedule = schedulesByClinic.get(clinic.id);
    if (!schedule) continue;

    for (const specId of selectedSpecs) {
      const assigned = isVirtual
        ? teleconsultations.some(tc => tc.enabled && tc.clinicId === clinic.id && tc.specialtyContextId === specId)
        : !clinic.specialtyContextIds?.length || clinic.specialtyContextIds.map(String).includes(specId);
      if (!assigned) continue;
      const stats = countWeeklyBlocks(schedule, specId);
      if (stats.blockCount > 0 || stats.hasValidFutureException) {
        hasReadyAgenda = true;
        break;
      }
    }
    if (hasReadyAgenda) break;
  }

  const hasProfile =
    !!publication.name.trim() &&
    !enabledEntries.some(entry => {
      const clinic = clinicMap.get(entry.clinicId);
      return clinic && clinic.modality !== 'TELECONSULTATION' && !entry.address.trim();
    });

  return {
    hasSpecialties,
    hasReadyAgenda,
    hasProfile,
    teleconsultationBlockedByGoogle,
    ready: hasSpecialties && hasReadyAgenda && hasProfile && !teleconsultationBlockedByGoogle,
  };
}

export function stepStatusLabel(status: TurnosStepStatus): string {
  switch (status) {
    case 'completed':
      return 'Completado';
    case 'in_progress':
      return 'En progreso';
    case 'optional_unconfigured':
      return 'Opcional';
    case 'skipped':
      return 'Omitido';
    case 'unavailable':
      return 'No disponible en tu plan';
    case 'needs_attention':
      return 'Requiere atención';
    default:
      return 'Pendiente';
  }
}

export function evaluateTurnosReadiness(input: TurnosOperationalInput): TurnosReadinessSummary {
  const {
    clinics,
    capabilities,
    teleconsultations,
    googleMeetStatus,
    googleMeetLoaded,
    schedulesByClinic,
    publication,
    secretaries,
    readySpecialties,
    isBasicPlan,
    featureFlags,
    progress,
    activeStep,
  } = input;

  const activeInPersonClinics = clinics.filter(
    clinic => clinic.modality !== 'TELECONSULTATION' && clinic.status === 'ACTIVE',
  );
  const nonArchivedInPersonClinics = clinics.filter(
    clinic => clinic.modality !== 'TELECONSULTATION' && clinic.status !== 'ARCHIVED',
  );
  const enabledTeleconsultations = teleconsultations.filter(tc => tc.enabled);
  const googleRequiredAndMissing =
    googleMeetLoaded && googleMeetStatus.configured && !googleMeetStatus.connected;
  const teleconsultationNeedsGoogle =
    enabledTeleconsultations.length > 0 && googleRequiredAndMissing;

  const hasInPersonOperational = activeInPersonClinics.length > 0;
  const hasTeleconsultationOperational =
    enabledTeleconsultations.length > 0 && !googleRequiredAndMissing && !isBasicPlan;
  const hasOperationalModality = hasInPersonOperational || hasTeleconsultationOperational;

  const agendas: TurnosAgendaSummary[] = [];

  for (const clinic of nonArchivedInPersonClinics) {
    const schedule = schedulesByClinic.get(clinic.id);
    const stats = countWeeklyBlocks(schedule);
    const hasSchedule = stats.blockCount > 0 || stats.hasValidFutureException;
    agendas.push({
      key: `clinic-${clinic.id}`,
      clinicId: clinic.id,
      name: clinic.name,
      modality: 'IN_PERSON',
      active: clinic.status === 'ACTIVE',
      hasSchedule,
      blockCount: stats.blockCount,
      daysCount: stats.daysCount,
      needsGoogleMeet: false,
      status:
        clinic.status !== 'ACTIVE'
          ? 'inactive'
          : hasSchedule
            ? 'ready'
            : 'missing_hours',
    });
  }

  for (const tc of enabledTeleconsultations) {
    if (!tc.clinicId) continue;
    const schedule = schedulesByClinic.get(tc.clinicId);
    const stats = countWeeklyBlocks(schedule, tc.specialtyContextId);
    const hasSchedule = stats.blockCount > 0 || stats.hasValidFutureException;
    agendas.push({
      key: `tele-${tc.specialtyContextId}`,
      clinicId: tc.clinicId,
      name: `Teleconsulta · ${tc.specialty}`,
      modality: 'TELECONSULTATION',
      specialtyContextId: tc.specialtyContextId,
      specialtyName: tc.specialty,
      active: true,
      hasSchedule,
      blockCount: stats.blockCount,
      daysCount: stats.daysCount,
      needsGoogleMeet: googleRequiredAndMissing,
      status: googleRequiredAndMissing
        ? 'needs_google'
        : hasSchedule
          ? 'ready'
          : 'missing_hours',
    });
  }

  const readyAgendas = agendas.filter(agenda => agenda.status === 'ready');
  const missingHourAgendas = agendas.filter(agenda => agenda.status === 'missing_hours');
  const hasConfiguredSchedule = readyAgendas.length > 0;

  const canManageManualAgenda =
    !isBasicPlan &&
    featureFlags.calendarEnabled &&
    featureFlags.schedulesEnabled &&
    hasOperationalModality &&
    hasConfiguredSchedule;

  const onlineBookingAvailable =
    !isBasicPlan && featureFlags.publicAppointmentsEnabled && capabilities?.entitlements.status !== 'DENIED';

  const pubCheck = evaluatePublicationValidity(
    publication,
    clinics,
    teleconsultations,
    schedulesByClinic,
    readySpecialties,
    googleRequiredAndMissing,
  );

  let onlineBookingReadiness: OnlineBookingReadiness;
  if (!onlineBookingAvailable) {
    onlineBookingReadiness = 'unavailable_in_plan';
  } else if (!publication || publication.version === '0') {
    onlineBookingReadiness = publication?.published ? 'published_invalid' : 'not_configured';
  } else if (!publication.published) {
    onlineBookingReadiness = 'paused_by_user';
  } else if (pubCheck.ready) {
    onlineBookingReadiness = 'published_active';
  } else {
    onlineBookingReadiness = 'published_invalid';
  }

  const initialSetupCompleted =
    hasOperationalModality &&
    hasConfiguredSchedule &&
    !teleconsultationNeedsGoogle &&
    (!onlineBookingAvailable || onlineBookingReadiness === 'published_active');

  const hasAnyExistingServerData =
    nonArchivedInPersonClinics.length > 0 ||
    enabledTeleconsultations.length > 0 ||
    (publication !== null && publication.version !== '0') ||
    secretaries.some(s => s.active);

  const mode: TurnosSetupMode = initialSetupCompleted
    ? 'reconfigure'
    : hasAnyExistingServerData
      ? 'resume_partial'
      : 'first_time';

  const activeSecretaries = secretaries.filter(s => s.active && s.activated);
  const pendingSecretaries = secretaries.filter(s => s.active && !s.activated);

  const visited = new Set<TurnosSetupStepKey>(progress?.visitedSteps ?? []);
  const skipped = new Set<TurnosSetupStepKey>(progress?.skippedSteps ?? []);

  const modalitiesStatus: TurnosStepStatus = hasInPersonOperational
    ? 'completed'
    : progress?.wantsInPerson === false && hasTeleconsultationOperational
      ? 'completed'
      : progress?.wantsInPerson === false && progress?.wantsTeleconsultation === true
        ? 'completed'
        : nonArchivedInPersonClinics.length > 0
          ? 'needs_attention'
          : activeStep === 'modalities'
            ? 'in_progress'
            : 'pending';

  const teleconsultationAvailable = !isBasicPlan && featureFlags.schedulesEnabled;
  let teleconsultationStatus: TurnosStepStatus;
  if (!teleconsultationAvailable) {
    teleconsultationStatus = 'unavailable';
  } else if (teleconsultationNeedsGoogle || googleMeetStatus.needsReauth) {
    teleconsultationStatus = 'needs_attention';
  } else if (hasTeleconsultationOperational) {
    teleconsultationStatus = 'completed';
  } else if (progress?.wantsTeleconsultation === true) {
    teleconsultationStatus = 'in_progress';
  } else if (skipped.has('teleconsultation') || progress?.wantsTeleconsultation === false) {
    teleconsultationStatus = 'skipped';
  } else {
    teleconsultationStatus = 'optional_unconfigured';
  }

  let schedulesStatus: TurnosStepStatus;
  if (!featureFlags.schedulesEnabled) {
    schedulesStatus = 'unavailable';
  } else if (hasConfiguredSchedule && missingHourAgendas.length === 0) {
    schedulesStatus = 'completed';
  } else if (hasConfiguredSchedule && missingHourAgendas.length > 0) {
    schedulesStatus = 'needs_attention';
  } else if (activeStep === 'schedules') {
    schedulesStatus = 'in_progress';
  } else {
    schedulesStatus = 'pending';
  }

  let weeklyReviewStatus: TurnosStepStatus;
  if (!featureFlags.schedulesEnabled) {
    weeklyReviewStatus = 'unavailable';
  } else if (hasConfiguredSchedule && (visited.has('weekly-review') || initialSetupCompleted)) {
    weeklyReviewStatus = missingHourAgendas.length > 0 ? 'needs_attention' : 'completed';
  } else if (activeStep === 'weekly-review') {
    weeklyReviewStatus = 'in_progress';
  } else {
    weeklyReviewStatus = 'pending';
  }

  let publicationStatus: TurnosStepStatus;
  if (!onlineBookingAvailable) {
    publicationStatus = 'unavailable';
  } else if (onlineBookingReadiness === 'published_active') {
    publicationStatus = 'completed';
  } else if (
    onlineBookingReadiness === 'published_invalid' ||
    onlineBookingReadiness === 'paused_by_user'
  ) {
    publicationStatus = 'needs_attention';
  } else if (activeStep === 'publication') {
    publicationStatus = 'in_progress';
  } else {
    publicationStatus = 'pending';
  }

  const secretariesAvailable = featureFlags.staffEnabled && !isBasicPlan;
  let secretariesStatus: TurnosStepStatus;
  if (!secretariesAvailable) {
    secretariesStatus = 'unavailable';
  } else if (activeSecretaries.length > 0 || pendingSecretaries.length > 0) {
    secretariesStatus = 'completed';
  } else if (skipped.has('secretaries')) {
    secretariesStatus = 'skipped';
  } else {
    secretariesStatus = 'optional_unconfigured';
  }

  const summaryStatus: TurnosStepStatus = initialSetupCompleted
    ? 'completed'
    : activeStep === 'summary'
      ? 'in_progress'
      : 'pending';

  const welcomeStatus: TurnosStepStatus =
    mode === 'reconfigure' || visited.size > 1 || hasAnyExistingServerData
      ? 'completed'
      : activeStep === 'welcome'
        ? 'in_progress'
        : 'pending';

  const steps: TurnosSetupStepMeta[] = [
    {
      key: 'welcome',
      number: 1,
      title: 'Cómo funciona Turnos',
      shortTitle: 'Bienvenida',
      required: false,
      status: welcomeStatus,
      statusLabel: stepStatusLabel(welcomeStatus),
      summary:
        mode === 'reconfigure'
          ? 'Sistema en funcionamiento'
          : 'Panorama general del recorrido',
      available: true,
    },
    {
      key: 'modalities',
      number: 2,
      title: 'Modalidades y consultorios',
      shortTitle: 'Consultorios',
      required: true,
      status: modalitiesStatus,
      statusLabel: stepStatusLabel(modalitiesStatus),
      summary: hasInPersonOperational
        ? `${activeInPersonClinics.length} ${activeInPersonClinics.length === 1 ? 'consultorio activo' : 'consultorios activos'}`
        : progress?.wantsInPerson === false
          ? 'Solo atención por teleconsulta'
          : 'Sin consultorios activos',
      available: true,
    },
    {
      key: 'teleconsultation',
      number: 3,
      title: 'Teleconsultas y Google Meet',
      shortTitle: 'Teleconsulta',
      required: !hasInPersonOperational && progress?.wantsInPerson === false,
      status: teleconsultationStatus,
      statusLabel: stepStatusLabel(teleconsultationStatus),
      summary: !teleconsultationAvailable
        ? 'No incluida en tu plan actual'
        : teleconsultationNeedsGoogle
          ? 'Falta vincular cuenta de Google'
          : hasTeleconsultationOperational
            ? `Activa en ${enabledTeleconsultations.length} ${enabledTeleconsultations.length === 1 ? 'especialidad' : 'especialidades'}`
            : 'Opcional · Videollamadas con Meet',
      available: teleconsultationAvailable,
      disabledReason: isBasicPlan
        ? 'Las teleconsultas requieren un plan con Turnos habilitado.'
        : undefined,
    },
    {
      key: 'schedules',
      number: 4,
      title: 'Horarios de atención',
      shortTitle: 'Horarios',
      required: true,
      status: schedulesStatus,
      statusLabel: stepStatusLabel(schedulesStatus),
      summary: hasConfiguredSchedule
        ? missingHourAgendas.length > 0
          ? `${readyAgendas.length} listas · ${missingHourAgendas.length} sin horarios`
          : `${readyAgendas.length} ${readyAgendas.length === 1 ? 'agenda configurada' : 'agendas configuradas'}`
        : 'Cargá días, horas y duración',
      available: featureFlags.schedulesEnabled,
    },
    {
      key: 'weekly-review',
      number: 5,
      title: 'Mapa semanal',
      shortTitle: 'Mapa semanal',
      required: false,
      status: weeklyReviewStatus,
      statusLabel: stepStatusLabel(weeklyReviewStatus),
      summary: hasConfiguredSchedule
        ? 'Revisión visual de tu semana'
        : 'Disponible al cargar horarios',
      available: featureFlags.schedulesEnabled,
    },
    {
      key: 'publication',
      number: 6,
      title: 'Reservas online y publicación',
      shortTitle: 'Reservas online',
      required: onlineBookingAvailable,
      status: publicationStatus,
      statusLabel: stepStatusLabel(publicationStatus),
      summary:
        onlineBookingReadiness === 'unavailable_in_plan'
          ? 'No incluida en tu plan actual'
          : onlineBookingReadiness === 'published_active'
            ? 'Publicada y recibiendo reservas'
            : onlineBookingReadiness === 'paused_by_user'
              ? 'Pausada por vos'
              : onlineBookingReadiness === 'published_invalid'
                ? 'Publicada con ajustes pendientes'
                : 'Paso obligatorio para pacientes',
      available: onlineBookingAvailable,
      disabledReason: isBasicPlan
        ? 'Las reservas online no están incluidas en el Plan Básico.'
        : undefined,
    },
    {
      key: 'secretaries',
      number: 7,
      title: 'Secretaría',
      shortTitle: 'Secretaría',
      required: false,
      status: secretariesStatus,
      statusLabel: stepStatusLabel(secretariesStatus),
      summary: !secretariesAvailable
        ? 'No incluida en tu plan actual'
        : activeSecretaries.length > 0
          ? `${activeSecretaries.length} ${activeSecretaries.length === 1 ? 'cuenta activa' : 'cuentas activas'}`
          : pendingSecretaries.length > 0
            ? `${pendingSecretaries.length} ${pendingSecretaries.length === 1 ? 'invitación pendiente' : 'invitaciones pendientes'}`
            : 'Opcional · Delegá tu agenda',
      available: secretariesAvailable,
      disabledReason: isBasicPlan
        ? 'El acceso de secretaría no está incluido en el Plan Básico.'
        : undefined,
    },
    {
      key: 'summary',
      number: 8,
      title: 'Resumen y finalización',
      shortTitle: 'Resumen',
      required: false,
      status: summaryStatus,
      statusLabel: stepStatusLabel(summaryStatus),
      summary: initialSetupCompleted
        ? 'Todo listo para recibir turnos'
        : 'Revisá lo que falta completar',
      available: true,
    },
  ];

  // Progress counts core mandatory milestones so optional steps never penalize the doctor.
  const mandatoryMilestones: { ok: boolean; step: TurnosSetupStepKey }[] = [
    { ok: hasOperationalModality, step: hasInPersonOperational || progress?.wantsInPerson !== false ? 'modalities' : 'teleconsultation' },
    { ok: hasConfiguredSchedule, step: 'schedules' },
  ];
  if (teleconsultationNeedsGoogle) {
    mandatoryMilestones.push({ ok: false, step: 'teleconsultation' });
  }
  if (onlineBookingAvailable) {
    mandatoryMilestones.push({ ok: onlineBookingReadiness === 'published_active', step: 'publication' });
  }

  const mandatoryCompletedCount = mandatoryMilestones.filter(m => m.ok).length;
  const mandatoryTotalCount = mandatoryMilestones.length;
  const progressPercent =
    mandatoryTotalCount > 0 ? Math.round((mandatoryCompletedCount / mandatoryTotalCount) * 100) : 100;

  let recommendedResumeStep: TurnosSetupStepKey = 'welcome';
  if (initialSetupCompleted) {
    recommendedResumeStep = 'welcome';
  } else if (!hasOperationalModality) {
    recommendedResumeStep =
      progress?.wantsInPerson === false && teleconsultationAvailable ? 'teleconsultation' : 'modalities';
  } else if (teleconsultationNeedsGoogle) {
    recommendedResumeStep = 'teleconsultation';
  } else if (!hasConfiguredSchedule) {
    recommendedResumeStep = 'schedules';
  } else if (onlineBookingAvailable && onlineBookingReadiness !== 'published_active') {
    recommendedResumeStep = 'publication';
  } else {
    recommendedResumeStep = 'summary';
  }

  const warnings: TurnosSetupWarning[] = [];
  if (teleconsultationNeedsGoogle) {
    warnings.push({
      id: 'google-meet-missing',
      severity: 'warning',
      message: googleMeetStatus.needsReauth
        ? 'Tu cuenta de Google requiere volver a vincularse para generar enlaces de teleconsulta.'
        : 'Activaste teleconsultas pero falta vincular una cuenta de Google para crear las salas de Google Meet.',
      step: 'teleconsultation',
      actionLabel: 'Revisar Google Meet',
    });
  }
  if (missingHourAgendas.length > 0) {
    warnings.push({
      id: 'missing-hours',
      severity: 'warning',
      message:
        missingHourAgendas.length === 1
          ? `${missingHourAgendas[0].name} está activa pero todavía no tiene horarios cargados.`
          : `Tenés ${missingHourAgendas.length} agendas activas sin horarios cargados.`,
      step: 'schedules',
      actionLabel: 'Cargar horarios',
    });
  }
  if (onlineBookingReadiness === 'paused_by_user') {
    warnings.push({
      id: 'publication-paused',
      severity: 'warning',
      message: 'Tus reservas online están pausadas. Los pacientes no pueden reservar por internet hasta que las reactives.',
      step: 'publication',
      actionLabel: 'Revisar publicación',
    });
  } else if (onlineBookingReadiness === 'published_invalid') {
    warnings.push({
      id: 'publication-invalid',
      severity: 'warning',
      message: 'Tu publicación está activa pero le faltan datos o una agenda con horarios válidos para recibir reservas.',
      step: 'publication',
      actionLabel: 'Corregir publicación',
    });
  }
  if (pendingSecretaries.length > 0) {
    warnings.push({
      id: 'pending-secretaries',
      severity: 'info',
      message:
        pendingSecretaries.length === 1
          ? 'Tenés 1 invitación de secretaría pendiente de activación.'
          : `Tenés ${pendingSecretaries.length} invitaciones de secretaría pendientes de activación.`,
      step: 'secretaries',
      actionLabel: 'Ver invitaciones',
    });
  }

  const missingMandatorySteps = steps.filter(
    step =>
      step.available &&
      ((step.key === 'modalities' && !hasOperationalModality) ||
        (step.key === 'teleconsultation' && teleconsultationNeedsGoogle) ||
        (step.key === 'schedules' && !hasConfiguredSchedule) ||
        (step.key === 'publication' && onlineBookingAvailable && onlineBookingReadiness !== 'published_active')),
  );

  return {
    mode,
    canManageManualAgenda,
    hasOperationalModality,
    hasInPersonOperational,
    hasTeleconsultationOperational,
    teleconsultationNeedsGoogle,
    hasConfiguredSchedule,
    onlineBookingAvailable,
    onlineBookingReadiness,
    initialSetupCompleted,
    mandatoryCompletedCount,
    mandatoryTotalCount,
    progressPercent,
    recommendedResumeStep,
    agendas,
    steps,
    warnings,
    missingMandatorySteps,
    activeInPersonClinics,
    enabledTeleconsultations,
    activeSecretariesCount: activeSecretaries.length,
    pendingSecretariesCount: pendingSecretaries.length,
  };
}
