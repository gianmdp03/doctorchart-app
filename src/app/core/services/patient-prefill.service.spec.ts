import { describe, expect, it } from 'vitest';
import {
  PatientPrefillService,
  applyPrefillCandidateToForm,
  splitArgentineFullName,
} from './patient-prefill.service';
import {
  WizardFormDefinition,
  createSystemPatientProfileCategory,
} from '../models/wizard-definition.model';

describe('patient-prefill helpers and service', () => {
  it('splits Argentine full names including compound surname particles', () => {
    expect(splitArgentineFullName('Lucas Gómez')).toEqual({
      firstName: 'Lucas',
      lastName: 'Gómez',
    });
    expect(splitArgentineFullName('Juan Ignacio Pérez')).toEqual({
      firstName: 'Juan Ignacio',
      lastName: 'Pérez',
    });
    expect(splitArgentineFullName('María del Valle López')).toEqual({
      firstName: 'María del Valle',
      lastName: 'López',
    });
    expect(splitArgentineFullName('Juan de la Cruz')).toEqual({
      firstName: 'Juan',
      lastName: 'de la Cruz',
    });
  });

  it('maps booking contact and custom administrative answers (e.g. Nacionalidad) into patient form fields', () => {
    const definition: WizardFormDefinition = {
      categories: [
        createSystemPatientProfileCategory(),
        {
          key: 'filiatorios_extra',
          title: 'Datos adicionales',
          enabled: true,
          fields: [
            { key: 'custom_nationality', label: 'Nacionalidad', type: 'TEXT', required: false },
            { key: 'address', label: 'Domicilio', type: 'TEXT', required: false },
          ],
        },
      ],
    };

    const { values, filledLabels } = applyPrefillCandidateToForm(
      definition,
      { sys_dni: '34123456' },
      {
        source: 'BOOKING',
        attendeeName: 'Lucas Gómez',
        contactName: 'María Gómez',
        differentPerson: true,
        document: '34123456',
        phone: '+5491155552222',
        email: 'maria@example.test',
        insurance: 'OSDE',
        affiliateNumber: '61002233/01',
        address: 'Av. Santa Fe 1234',
        answers: { q_nac: 'Argentina' },
        questionLabels: { q_nac: 'Nacionalidad' },
      },
      true,
    );

    expect(values).toMatchObject({
      sys_firstName: 'Lucas',
      sys_lastName: 'Gómez',
      sys_dni: '34123456',
      sys_phone: '+5491155552222',
      sys_email: 'maria@example.test',
      sys_insurance: 'OSDE',
      sys_insurance_affiliate: '61002233/01',
      custom_nationality: 'Argentina',
      address: 'Av. Santa Fe 1234',
    });
    expect(filledLabels).toContain('Nacionalidad');
  });

  it('consumes in-memory prefill drafts once and isolates by ownerId', () => {
    const svc = new PatientPrefillService();
    svc.setDraft(
      'doctor-1',
      {
        source: 'BOOKING',
        attendeeName: 'Ana Ruiz',
        contactName: 'Ana Ruiz',
        differentPerson: false,
        document: '30111222',
      },
      101,
    );

    expect(svc.takeDraft('doctor-2')).toBeNull();
    svc.setDraft(
      'doctor-1',
      {
        source: 'BOOKING',
        attendeeName: 'Ana Ruiz',
        contactName: 'Ana Ruiz',
        differentPerson: false,
        document: '30111222',
      },
      101,
    );
    expect(svc.takeDraft('doctor-1')?.candidate.attendeeName).toBe('Ana Ruiz');
    expect(svc.takeDraft('doctor-1')).toBeNull();
  });
});
