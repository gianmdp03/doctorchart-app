export type StaffPermission =
  | 'view'
  | 'create'
  | 'cancel'
  | 'reschedule'
  | 'status'
  | 'patients_create'
  | 'patients_view'
  | 'patients_edit'
  | 'prescriptions_print'
  | 'summaries_download';

export type StaffPermissionGroup = 'agenda' | 'clinical';

export interface StaffPermissionMeta {
  readonly id: StaffPermission;
  readonly group: StaffPermissionGroup;
  readonly label: string;
  readonly description: string;
  readonly requires?: readonly StaffPermission[];
}

export const STAFF_PERMISSIONS: readonly StaffPermissionMeta[] = [
  { id: 'view', group: 'agenda', label: 'Ver agenda', description: 'Consultar horarios disponibles y turnos agendados' },
  { id: 'create', group: 'agenda', label: 'Crear turnos', description: 'Agendar turnos manuales en los consultorios asignados', requires: ['view'] },
  { id: 'cancel', group: 'agenda', label: 'Cancelar turnos', description: 'Cancelar turnos existentes', requires: ['view'] },
  { id: 'reschedule', group: 'agenda', label: 'Reprogramar turnos', description: 'Mover turnos a otro horario o consultorio asignado', requires: ['view'] },
  { id: 'status', group: 'agenda', label: 'Marcar llegada, ausencia y atención', description: 'Actualizar asistencia y estado del turno', requires: ['view'] },
  { id: 'patients_create', group: 'clinical', label: 'Crear pacientes', description: 'Registrar nuevos pacientes en las especialidades habilitadas' },
  { id: 'patients_view', group: 'clinical', label: 'Ver y buscar pacientes', description: 'Consultar el directorio de pacientes (sin datos clínicos sensibles)' },
  { id: 'patients_edit', group: 'clinical', label: 'Editar datos del paciente', description: 'Actualizar datos de la ficha del paciente con motivo de corrección', requires: ['patients_view'] },
  { id: 'prescriptions_print', group: 'clinical', label: 'Imprimir recetas', description: 'Ver y descargar el PDF de recetas y órdenes ya emitidas', requires: ['patients_view'] },
  { id: 'summaries_download', group: 'clinical', label: 'Descargar resúmenes de HC', description: 'Ver y descargar el PDF de resúmenes de historia clínica emitidos', requires: ['patients_view'] },
];

export const AGENDA_PERMISSIONS: readonly StaffPermission[] = ['view', 'create', 'cancel', 'reschedule', 'status'];
export const AGENDA_MUTATION_PERMISSIONS: readonly StaffPermission[] = ['create', 'cancel', 'reschedule', 'status'];
export const CLINICAL_PERMISSIONS: readonly StaffPermission[] = [
  'patients_create',
  'patients_view',
  'patients_edit',
  'prescriptions_print',
  'summaries_download',
];

export const STAFF_PERMISSION_LABELS: Readonly<Record<StaffPermission, string>> = Object.fromEntries(
  STAFF_PERMISSIONS.map(item => [item.id, item.label]),
) as Record<StaffPermission, string>;

export function hasAgendaPermissions(permissions: readonly StaffPermission[]): boolean {
  return permissions.some(p => AGENDA_PERMISSIONS.includes(p));
}

export function hasClinicalPermissions(permissions: readonly StaffPermission[]): boolean {
  return permissions.some(p => CLINICAL_PERMISSIONS.includes(p));
}

export function normalizeStaffPermissions(permissions: readonly StaffPermission[]): StaffPermission[] {
  const set = new Set<StaffPermission>(permissions);
  if (AGENDA_MUTATION_PERMISSIONS.some(p => set.has(p))) {
    set.add('view');
  }
  if (set.has('patients_edit') || set.has('prescriptions_print') || set.has('summaries_download')) {
    set.add('patients_view');
  }
  return STAFF_PERMISSIONS.map(p => p.id).filter(id => set.has(id));
}

export function formatPermissionSummary(permissions: readonly StaffPermission[]): string {
  const parts: string[] = [];
  const agenda = permissions.filter(p => AGENDA_PERMISSIONS.includes(p));
  if (agenda.length === AGENDA_PERMISSIONS.length) {
    parts.push('Gestionar turnos');
  } else if (agenda.length === 1 && agenda[0] === 'view') {
    parts.push('Solo ver agenda');
  } else if (agenda.length > 0) {
    parts.push(agenda.map(p => STAFF_PERMISSION_LABELS[p]).join(', '));
  }

  const clinical = permissions.filter(p => CLINICAL_PERMISSIONS.includes(p));
  if (clinical.length > 0) {
    parts.push(clinical.map(p => STAFF_PERMISSION_LABELS[p]).join(', '));
  }
  return parts.join(' · ') || 'Sin permisos';
}
