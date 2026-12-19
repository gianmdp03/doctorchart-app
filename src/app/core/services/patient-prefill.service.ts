import { Injectable } from '@angular/core';
import {
  WizardFieldDefinition,
  WizardFormDefinition,
  WizardFormValues,
} from '../models/wizard-definition.model';

export interface PatientPrefillCandidate {
  source: 'BOOKING' | 'PATIENT';
  attendeeName: string;
  contactName: string;
  differentPerson: boolean;
  document: string;
  phone?: string;
  email?: string;
  insurance?: string;
  plan?: string;
  affiliateNumber?: string;
  address?: string;
  answers?: Record<string, string>;
  questionLabels?: Record<string, string>;
  lastBookingStart?: string;
}

export interface PatientPrefillDraft {
  ownerId: string;
  specialtyContextId: number | null;
  candidate: PatientPrefillCandidate;
  expiresAt: number;
}

const SURNAME_PARTICLES = new Set([
  'de',
  'del',
  'la',
  'las',
  'los',
  'san',
  'santa',
  'von',
  'van',
  'da',
  'di',
  'do',
  'dos',
]);

export function foldFieldLabel(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function formatArgentineDni(raw: string): string {
  const clean = raw.trim();
  if (!/^[0-9]{6,8}$/.test(clean)) return clean;
  return clean.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

export function splitArgentineFullName(raw: string): { firstName: string; lastName: string } {
  const words = raw.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return { firstName: '', lastName: '' };
  if (words.length === 1) return { firstName: words[0], lastName: '' };
  if (words.length === 2) return { firstName: words[0], lastName: words[1] };

  let splitAt = words.length - 1;
  while (splitAt > 1 && SURNAME_PARTICLES.has(foldFieldLabel(words[splitAt - 1]))) {
    splitAt--;
  }
  return {
    firstName: words.slice(0, splitAt).join(' '),
    lastName: words.slice(splitAt).join(' '),
  };
}

function isEmptyWizardValue(val: unknown): boolean {
  if (val === null || val === undefined) return true;
  if (typeof val === 'string') return val.trim().length === 0;
  return false;
}

const FIRST_NAME_KEYS = new Set(['sys_firstName', 'firstName', 'patient.firstName']);
const LAST_NAME_KEYS = new Set(['sys_lastName', 'lastName', 'patient.lastName']);
const FULL_NAME_KEYS = new Set(['patient.fullName', 'fullName', 'sys_fullName', 'sys_full_name']);
const DNI_KEYS = new Set(['sys_dni', 'patient.nationalId', 'nationalId']);
const PHONE_KEYS = new Set(['sys_phone', 'patient.phone', 'phone']);
const EMAIL_KEYS = new Set(['sys_email', 'patient.email', 'email']);
const INSURANCE_KEYS = new Set(['sys_insurance', 'insuranceInfo', 'patient.insurance', 'insuranceProvider', 'cobertura']);
const PLAN_KEYS = new Set(['insurancePlan', 'planName', 'patient.insurance.plan', 'sys_insurance_plan']);
const AFFILIATE_KEYS = new Set([
  'sys_insurance_affiliate',
  'sys_affiliate',
  'affiliateNumber',
  'insuranceMemberNumber',
  'nroAfiliado',
  'numeroAfiliado',
  'afiliado',
  'patient.insurance.affiliate',
]);
const ADDRESS_KEYS = new Set(['address', 'sys_address', 'patient.address', 'domicilio']);
const GUARDIAN_NAME_KEYS = new Set(['primaryGuardian', 'guardianName']);
const GUARDIAN_PHONE_KEYS = new Set(['primaryContactPhone', 'guardianPhone']);

function matchSelectOption(field: WizardFieldDefinition, rawValue: string): string | null {
  if (!field.options?.length) return null;
  const target = foldFieldLabel(rawValue);
  if (!target) return null;
  const match = field.options.find(
    opt => foldFieldLabel(opt.value) === target || foldFieldLabel(opt.label) === target,
  );
  return match ? match.value : null;
}

export function applyPrefillCandidateToForm(
  definition: WizardFormDefinition,
  currentValues: WizardFormValues,
  candidate: PatientPrefillCandidate,
  overwriteExisting = false,
): { values: WizardFormValues; filledLabels: string[] } {
  const next: WizardFormValues = structuredClone(currentValues);
  const filledLabels: string[] = [];
  const allFields = definition.categories
    .filter(cat => cat.enabled !== false && cat.key !== 'sys_clinical_history')
    .flatMap(cat => cat.fields);

  const setField = (field: WizardFieldDefinition, rawValue: string | undefined) => {
    const trimmed = rawValue?.trim() ?? '';
    if (!trimmed) return;
    if (!overwriteExisting && !isEmptyWizardValue(next[field.key])) return;
    if (field.type === 'TEXT' || field.type === 'TEXTAREA') {
      if (next[field.key] !== trimmed) {
        next[field.key] = trimmed;
        filledLabels.push(field.label);
      }
    } else if (field.type === 'SELECT') {
      const matched = matchSelectOption(field, trimmed);
      if (matched && next[field.key] !== matched) {
        next[field.key] = matched;
        filledLabels.push(field.label);
      }
    }
  };

  const targetName = (candidate.attendeeName || candidate.contactName || '').trim();
  const { firstName, lastName } = splitArgentineFullName(targetName);
  const validDni = /^[0-9]{6,8}$/.test(candidate.document?.trim() ?? '') ? candidate.document.trim() : '';

  const customAnswerEntries: Array<{ folded: string; value: string }> = [];
  for (const [key, val] of Object.entries(candidate.answers ?? {})) {
    const cleanVal = val?.trim();
    if (!cleanVal) continue;
    const label = candidate.questionLabels?.[key] ?? '';
    if (label) customAnswerEntries.push({ folded: foldFieldLabel(label), value: cleanVal });
    customAnswerEntries.push({ folded: foldFieldLabel(key), value: cleanVal });
  }

  for (const field of allFields) {
    if (DNI_KEYS.has(field.key)) {
      setField(field, validDni);
      continue;
    }
    if (FIRST_NAME_KEYS.has(field.key)) {
      setField(field, firstName);
      continue;
    }
    if (LAST_NAME_KEYS.has(field.key)) {
      setField(field, lastName);
      continue;
    }
    if (FULL_NAME_KEYS.has(field.key)) {
      setField(field, targetName);
      continue;
    }
    if (PHONE_KEYS.has(field.key)) {
      setField(field, candidate.phone);
      continue;
    }
    if (EMAIL_KEYS.has(field.key)) {
      setField(field, candidate.email);
      continue;
    }
    if (INSURANCE_KEYS.has(field.key)) {
      setField(field, candidate.insurance);
      continue;
    }
    if (PLAN_KEYS.has(field.key)) {
      setField(field, candidate.plan);
      continue;
    }
    if (AFFILIATE_KEYS.has(field.key)) {
      setField(field, candidate.affiliateNumber);
      continue;
    }
    if (ADDRESS_KEYS.has(field.key)) {
      setField(field, candidate.address);
      continue;
    }
    if (candidate.differentPerson && GUARDIAN_NAME_KEYS.has(field.key)) {
      setField(field, candidate.contactName);
      continue;
    }
    if (candidate.differentPerson && GUARDIAN_PHONE_KEYS.has(field.key)) {
      setField(field, candidate.phone);
      continue;
    }

    if (field.system || field.type === 'FORMULA' || field.type === 'DATE' || field.type === 'NUMBER' || field.type === 'BOOLEAN') {
      continue;
    }
    const foldedFieldLabel = foldFieldLabel(field.label);
    const foldedFieldKey = foldFieldLabel(field.key);
    const matchedAnswer = customAnswerEntries.find(
      entry =>
        entry.folded.length >= 3 &&
        (entry.folded === foldedFieldLabel || entry.folded === foldedFieldKey),
    );
    if (matchedAnswer) {
      setField(field, matchedAnswer.value);
    }
  }

  return { values: next, filledLabels };
}

@Injectable({ providedIn: 'root' })
export class PatientPrefillService {
  private draft: PatientPrefillDraft | null = null;

  setDraft(ownerId: string, candidate: PatientPrefillCandidate, specialtyContextId: number | null = null): void {
    if (!ownerId) return;
    this.draft = {
      ownerId,
      specialtyContextId,
      candidate: structuredClone(candidate),
      expiresAt: Date.now() + 120_000,
    };
  }

  takeDraft(ownerId: string): { candidate: PatientPrefillCandidate; specialtyContextId: number | null } | null {
    const current = this.draft;
    this.draft = null;
    if (!current || current.ownerId !== ownerId || current.expiresAt <= Date.now()) {
      return null;
    }
    return {
      candidate: structuredClone(current.candidate),
      specialtyContextId: current.specialtyContextId,
    };
  }

  clear(): void {
    this.draft = null;
  }
}
