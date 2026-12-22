import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { NgIconComponent, provideIcons } from '@ng-icons/core';
import {
  lucideAlertCircle,
  lucideBuilding2,
  lucideCalendarClock,
  lucideClock,
  lucidePencil,
  lucideVideo,
} from '@ng-icons/lucide';
import { AppointmentModality, Clinic, TeleconsultationSetting, modalityLabel } from '../clinics/clinics.models';
import { ClinicSchedule } from '../schedules/schedules.models';

export interface UnifiedScheduleBlock {
  clinicId: string;
  clinicName: string;
  modality: AppointmentModality;
  specialtyContextId: string;
  specialtyName: string;
  start: string;
  end: string;
  slotMinutes: number;
  inactive: boolean;
  queryParams: Record<string, string>;
}

export interface UnifiedScheduleDay {
  weekday: number;
  label: string;
  shortLabel: string;
  blocks: UnifiedScheduleBlock[];
  totalMinutes: number;
}

export interface MissingScheduleAgenda {
  key: string;
  label: string;
  modality: AppointmentModality;
  specialtyName?: string;
  clinicId: string;
  queryParams: Record<string, string>;
}

const WEEKDAYS = [
  { weekday: 1, label: 'Lunes', shortLabel: 'Lun' },
  { weekday: 2, label: 'Martes', shortLabel: 'Mar' },
  { weekday: 3, label: 'Miércoles', shortLabel: 'Mié' },
  { weekday: 4, label: 'Jueves', shortLabel: 'Jue' },
  { weekday: 5, label: 'Viernes', shortLabel: 'Vie' },
  { weekday: 6, label: 'Sábado', shortLabel: 'Sáb' },
  { weekday: 7, label: 'Domingo', shortLabel: 'Dom' },
] as const;

function toMinutes(time: string): number {
  const [hours, minutes] = time.split(':').map(Number);
  return (Number.isFinite(hours) ? hours : 0) * 60 + (Number.isFinite(minutes) ? minutes : 0);
}

export function summarizeWeeklySchedule(
  schedule: ClinicSchedule | undefined,
  specialtyContextId?: string,
): { summary: string; blockCount: number; daysCount: number } {
  if (!schedule) return { summary: '', blockCount: 0, daysCount: 0 };
  const byDay: { shortLabel: string; ranges: string[] }[] = [];
  let blockCount = 0;
  for (const dayInfo of WEEKDAYS) {
    const day = schedule.weekly.find(entry => entry.weekday === dayInfo.weekday);
    const matching = (day?.ranges ?? []).filter(
      range => !specialtyContextId || String(range.specialtyContextId) === String(specialtyContextId),
    );
    if (!matching.length) continue;
    blockCount += matching.length;
    const sorted = [...matching].sort((a, b) => a.start.localeCompare(b.start));
    byDay.push({
      shortLabel: dayInfo.shortLabel,
      ranges: sorted.map(r => `${r.start}–${r.end}`),
    });
  }
  if (!byDay.length) return { summary: 'Sin horarios cargados', blockCount: 0, daysCount: 0 };
  const firstSignature = byDay[0].ranges.join(', ');
  const sameHours = byDay.every(entry => entry.ranges.join(', ') === firstSignature);
  if (sameHours) {
    return {
      summary: `${byDay.map(entry => entry.shortLabel).join(', ')} · ${firstSignature}`,
      blockCount,
      daysCount: byDay.length,
    };
  }
  const preview = byDay
    .slice(0, 3)
    .map(entry => `${entry.shortLabel} ${entry.ranges[0]}${entry.ranges.length > 1 ? ' (+)' : ''}`)
    .join(' · ');
  const tail = byDay.length > 3 ? ` · +${byDay.length - 3} días` : '';
  return { summary: preview + tail, blockCount, daysCount: byDay.length };
}

@Component({
  selector: 'app-weekly-schedule-overview',
  imports: [RouterLink, NgIconComponent],
  providers: [
    provideIcons({
      lucideAlertCircle,
      lucideBuilding2,
      lucideCalendarClock,
      lucideClock,
      lucidePencil,
      lucideVideo,
    }),
  ],
  templateUrl: './weekly-schedule-overview.component.html',
  styleUrl: './weekly-schedule-overview.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WeeklyScheduleOverviewComponent {
  readonly clinics = input.required<Clinic[]>();
  readonly teleconsultations = input<TeleconsultationSetting[]>([]);
  readonly schedulesByClinic = input.required<ReadonlyMap<string, ClinicSchedule>>();
  readonly specialties = input<{ id: string; name: string }[]>([]);
  readonly loading = input(false);
  readonly returnTo = input('/app/schedules');
  readonly compact = input(false);
  readonly embedded = input(false);
  readonly interceptEdit = input(false);
  readonly editHintLabel = input('Editar');
  readonly editAgenda = output<{ clinicId: string; teleconsultationContextId?: string }>();

  onAgendaEditClick(event: MouseEvent, clinicId: string, teleconsultationContextId?: string): void {
    if (!this.interceptEdit()) return;
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    this.editAgenda.emit({
      clinicId,
      ...(teleconsultationContextId ? { teleconsultationContextId } : {}),
    });
  }

  readonly modalityFilter = signal<'ALL' | AppointmentModality>('ALL');
  readonly specialtyFilter = signal<string>('ALL');

  readonly modalityLabel = modalityLabel;

  private readonly specialtyNames = computed(() => {
    const map = new Map<string, string>();
    for (const item of this.specialties()) map.set(String(item.id), item.name);
    for (const tc of this.teleconsultations()) map.set(String(tc.specialtyContextId), tc.specialty);
    return map;
  });

  private readonly enabledTeleconsultationSet = computed(() => {
    const set = new Set<string>();
    for (const item of this.teleconsultations()) {
      if (item.enabled) set.add(String(item.specialtyContextId));
    }
    return set;
  });

  readonly allBlocksByWeekday = computed(() => {
    const schedules = this.schedulesByClinic();
    const names = this.specialtyNames();
    const enabledTc = this.enabledTeleconsultationSet();
    const hasTcMeta = this.teleconsultations().length > 0;
    const returnTo = this.returnTo();

    const byWeekday = new Map<number, UnifiedScheduleBlock[]>();
    for (const day of WEEKDAYS) byWeekday.set(day.weekday, []);

    for (const clinic of this.clinics()) {
      if (clinic.status === 'ARCHIVED') continue;
      const schedule = schedules.get(clinic.id);
      if (!schedule) continue;
      const modality: AppointmentModality = clinic.modality === 'TELECONSULTATION' ? 'TELECONSULTATION' : 'IN_PERSON';
      for (const day of schedule.weekly) {
        const bucket = byWeekday.get(day.weekday);
        if (!bucket) continue;
        for (const range of day.ranges) {
          const contextId = String(range.specialtyContextId ?? '');
          const tcDisabled = modality === 'TELECONSULTATION' && hasTcMeta && contextId && !enabledTc.has(contextId);
          const inactive = clinic.status !== 'ACTIVE' || !!tcDisabled;
          const queryParams: Record<string, string> = { returnTo };
          if (modality === 'TELECONSULTATION' && contextId) {
            queryParams['specialtyContextId'] = contextId;
            queryParams['teleconsultationContextId'] = contextId;
          }
          bucket.push({
            clinicId: clinic.id,
            clinicName: modality === 'TELECONSULTATION' ? 'Teleconsulta' : clinic.name,
            modality,
            specialtyContextId: contextId,
            specialtyName: names.get(contextId) ?? '',
            start: range.start,
            end: range.end,
            slotMinutes: range.slotMinutes ?? schedule.slotMinutes ?? 30,
            inactive,
            queryParams,
          });
        }
      }
    }

    for (const list of byWeekday.values()) {
      list.sort((a, b) => a.start.localeCompare(b.start) || a.clinicName.localeCompare(b.clinicName));
    }
    return byWeekday;
  });

  readonly days = computed<UnifiedScheduleDay[]>(() => {
    const mod = this.modalityFilter();
    const spec = this.specialtyFilter();
    const raw = this.allBlocksByWeekday();
    return WEEKDAYS.map(info => {
      const blocks = (raw.get(info.weekday) ?? []).filter(
        block => (mod === 'ALL' || block.modality === mod) && (spec === 'ALL' || block.specialtyContextId === spec),
      );
      const totalMinutes = blocks.reduce((acc, block) => acc + Math.max(0, toMinutes(block.end) - toMinutes(block.start)), 0);
      return { ...info, blocks, totalMinutes };
    });
  });

  readonly stats = computed(() => {
    const raw = this.allBlocksByWeekday();
    let inPersonBlocks = 0;
    let teleconsultationBlocks = 0;
    let totalMinutes = 0;
    let activeDays = 0;
    for (const info of WEEKDAYS) {
      const list = raw.get(info.weekday) ?? [];
      if (list.some(item => !item.inactive)) activeDays++;
      for (const block of list) {
        if (block.modality === 'TELECONSULTATION') teleconsultationBlocks++;
        else inPersonBlocks++;
        if (!block.inactive) totalMinutes += Math.max(0, toMinutes(block.end) - toMinutes(block.start));
      }
    }
    return {
      inPersonBlocks,
      teleconsultationBlocks,
      totalBlocks: inPersonBlocks + teleconsultationBlocks,
      activeDays,
      totalHoursLabel: this.formatDuration(totalMinutes),
    };
  });

  readonly missingAgendas = computed<MissingScheduleAgenda[]>(() => {
    const schedules = this.schedulesByClinic();
    const returnTo = this.returnTo();
    const missing: MissingScheduleAgenda[] = [];

    for (const clinic of this.clinics()) {
      if (clinic.status !== 'ACTIVE' || clinic.modality === 'TELECONSULTATION') continue;
      const schedule = schedules.get(clinic.id);
      if (!schedule) continue;
      const hasAny = schedule.weekly.some(day => day.ranges.length > 0);
      if (!hasAny) {
        missing.push({
          key: `clinic-${clinic.id}`,
          label: clinic.name,
          modality: 'IN_PERSON',
          clinicId: clinic.id,
          queryParams: { returnTo },
        });
      }
    }

    for (const tc of this.teleconsultations()) {
      if (!tc.enabled || !tc.clinicId) continue;
      const schedule = schedules.get(tc.clinicId);
      if (!schedule) continue;
      const hasAny = schedule.weekly.some(day =>
        day.ranges.some(range => String(range.specialtyContextId) === String(tc.specialtyContextId)),
      );
      if (!hasAny) {
        missing.push({
          key: `tc-${tc.specialtyContextId}`,
          label: `Teleconsulta · ${tc.specialty}`,
          modality: 'TELECONSULTATION',
          specialtyName: tc.specialty,
          clinicId: tc.clinicId,
          queryParams: {
            returnTo,
            specialtyContextId: tc.specialtyContextId,
            teleconsultationContextId: tc.specialtyContextId,
          },
        });
      }
    }

    return missing;
  });

  readonly calendarQueryParams = computed(() => {
    const params: Record<string, string> = {};
    if (this.modalityFilter() !== 'ALL') params['modality'] = this.modalityFilter();
    if (this.specialtyFilter() !== 'ALL') params['specialty'] = this.specialtyFilter();
    return params;
  });

  barLeft(start: string): number {
    return Math.max(0, Math.min(100, (toMinutes(start) / 1440) * 100));
  }

  barWidth(start: string, end: string): number {
    const width = ((toMinutes(end) - toMinutes(start)) / 1440) * 100;
    return Math.max(2, Math.min(100, width));
  }

  formatDuration(minutes: number): string {
    if (minutes <= 0) return '0 h';
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    if (h === 0) return `${m} min`;
    return m === 0 ? `${h} h` : `${h} h ${m} min`;
  }
}
