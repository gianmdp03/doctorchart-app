// Capturas reproducibles para la sección /app/help de DoctorChart.
// - Usa Microsoft Edge vía Playwright (sin tocar backend ni bases reales).
// - Datos 100% sintéticos realistas en español argentino.
// - Todas las capturas en 1280x800 (16:10), sin recortes del header sticky.
// Uso: node scripts/capture-help-screenshots.mjs
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..');
const OUT_DIR = path.join(ROOT, 'public', 'help');
const ONLY = new Set((process.env.ONLY || '').split(',').map(s => s.trim()).filter(Boolean));
const shouldRun = (name) => ONLY.size === 0 || ONLY.has(name);
const TURNOS_DIR = path.resolve(ROOT, '..', 'turnosmedicos-app');
const APP_PORT = 4202;
const APP_ORIGIN = `http://127.0.0.1:${APP_PORT}`;
const TURNOS_PORT = 4321;
const TURNOS_MOCK_PORT = 4329;
const TURNOS_ORIGIN = `http://127.0.0.1:${TURNOS_PORT}`;

fs.mkdirSync(OUT_DIR, { recursive: true });

// Load growth fixture + defaults
const defaults = require('../src/app/features/onboarding/testing/default-specialties.json');
const growthSource = path.resolve(ROOT, 'src/app/core/testing/growth.fixture.ts');
const growthModule = { exports: {} };
new Function('exports', 'require', ts.transpileModule(fs.readFileSync(growthSource, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true },
}).outputText)(growthModule.exports, createRequire(growthSource));
const growth = growthModule.exports.patientGrowthFixture(1);

const ZONE = 'America/Argentina/Buenos_Aires';
const today = new Intl.DateTimeFormat('en-CA', { timeZone: ZONE }).format(new Date());
const addDays = (date, n) => new Date(Date.parse(date + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const tomorrow = addDays(today, 1);
const inThreeDays = addDays(today, 3);
const USER_ID = '11111111-1111-4111-8111-111111111111';
const PUBLIC_ID = '22222222-2222-4222-8222-222222222222';

// Minimal clean SVG assets served as image/svg+xml
const CLINIC_LOGO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="80" viewBox="0 0 240 80">
  <rect width="240" height="80" rx="14" fill="#0c2b2f"/>
  <rect x="20" y="20" width="40" height="40" rx="10" fill="#c8efd9"/>
  <path d="M40 28v24M28 40h24" stroke="#0c2b2f" stroke-width="5" stroke-linecap="round"/>
  <text x="74" y="38" fill="#ffffff" font-family="sans-serif" font-size="16" font-weight="700">Consultorio</text>
  <text x="74" y="57" fill="#9fd0c2" font-family="sans-serif" font-size="14" font-weight="600">Palermo Salud</text>
</svg>`;

const SIG_1_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="110" viewBox="0 0 320 110">
  <path d="M26 78 C42 22, 68 20, 62 66 C58 92, 92 34, 114 48 C126 56, 118 82, 146 60 C168 42, 182 32, 198 62 C210 82, 232 42, 258 58 C272 67, 286 52, 298 49"
    fill="none" stroke="#0f172a" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M36 92 C110 86, 200 84, 284 82" fill="none" stroke="#0f172a" stroke-width="1.6" stroke-linecap="round"/>
</svg>`;

const SIG_2_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="110" viewBox="0 0 320 110">
  <path d="M34 72 C56 18, 76 92, 102 48 C122 18, 138 78, 166 56 C188 38, 212 68, 240 44 C258 28, 272 64, 292 54"
    fill="none" stroke="#103e42" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

const specialties = [
  { id: 1, code: 'pediatrics', name: 'Pediatría' },
  { id: 2, code: 'general_medicine', name: 'Medicina General' },
  { id: 3, code: 'dermatology', name: 'Dermatología' },
];
const baseDef = structuredClone(defaults[0].definition);
baseDef.modulesConfig.AI_ASSISTANT = false;

const contexts = [
  { id: 101, workspaceId: 1, version: 1, specialty: specialties[0], onboardingCompleted: true, ready: true, hasDraft: false },
  { id: 202, workspaceId: 1, version: 1, specialty: specialties[1], onboardingCompleted: true, ready: true, hasDraft: false },
  { id: 303, workspaceId: 1, version: 1, specialty: specialties[2], onboardingCompleted: true, ready: true, hasDraft: false },
];

const contextSpec = (id) => (id === 202 ? specialties[1] : id === 303 ? specialties[2] : specialties[0]);

const setupFor = (id) => ({
  id: 1,
  specialtyContextId: id,
  version: 2,
  specialty: contextSpec(id),
  experience: {
    specialtyId: contextSpec(id).id,
    specialtyVersion: 1,
    navigation: ['DASHBOARD', 'PATIENTS', ...(id === 101 ? ['VACCINATION'] : []), 'WIZARD'],
    patientRecordTabs: ['SUMMARY', 'ENCOUNTERS', 'PRESCRIPTIONS', 'STUDIES', ...(id === 101 ? ['VACCINATION', 'GROWTH'] : [])],
    patientRecordActions: ['EDIT_PATIENT', 'NEW_ENCOUNTER', 'PRINT_DOCUMENT', ...(id === 101 ? ['VIEW_GROWTH'] : [])],
  },
  sourceWizardVersion: 1,
  draftSourceWizardVersion: null,
  onboardingCompleted: true,
  currentStepKey: 'completed',
  definition: { ...baseDef, modulesConfig: { ...baseDef.modulesConfig, GROWTH_CHARTS: id === 101 } },
  draftDefinition: null,
});

const clinicPalermo = {
  id: '103',
  name: 'Consultorio Palermo',
  modality: 'IN_PERSON',
  country: 'Argentina',
  province: 'Ciudad Autónoma de Buenos Aires',
  city: 'Palermo',
  address: 'Av. Santa Fe 3420, Piso 4',
  timezone: ZONE,
  status: 'ACTIVE',
  version: '1',
  createdAt: today,
  updatedAt: today,
  futureBookings: 6,
  specialtyContextIds: ['101', '202'],
};

const clinicBelgrano = {
  id: '105',
  name: 'Centro Médico Belgrano',
  modality: 'IN_PERSON',
  country: 'Argentina',
  province: 'Ciudad Autónoma de Buenos Aires',
  city: 'Belgrano',
  address: 'Cabildo 2180, Piso 2',
  timezone: ZONE,
  status: 'ACTIVE',
  version: '1',
  createdAt: today,
  updatedAt: today,
  futureBookings: 3,
  specialtyContextIds: ['101', '303'],
};

const clinicVirtual = {
  id: '104',
  name: 'Teleconsulta',
  modality: 'TELECONSULTATION',
  country: 'Argentina',
  province: '',
  city: '',
  address: '',
  timezone: ZONE,
  status: 'ACTIVE',
  version: '1',
  createdAt: today,
  updatedAt: today,
  futureBookings: 4,
  specialtyContextIds: ['101', '202'],
};

const historySourceOpt = baseDef.patientForm.categories.flatMap(c => c.fields).find(f => f.key === 'sys_historySource')?.options?.[0]?.value ?? 'PATIENT';

const rawPatients = [
  { id: 1, fullName: 'Mateo Fernández', first: 'Mateo', last: 'Fernández', dni: '54892104', birthDate: growth.birthDate, ageInMonths: 18, ageDisplay: '1 año y 6 meses', ageGroup: 'TODDLER', gender: 'MALE', bloodType: 'O+', phone: '1154829104', email: 'laura.fernandez@ejemplo.test', insurance: 'OSDE 310', affiliate: '41-29384710', allergies: ['Amoxicilina'], conditions: ['Bronquiolitis previa (2025)'], hasPendingVaccine: false, totalEncounters: 6 },
  { id: 2, fullName: 'Valentina Gómez', first: 'Valentina', last: 'Gómez', dni: '56104238', birthDate: '2024-02-14', ageInMonths: 34, ageDisplay: '2 años y 10 meses', ageGroup: 'TODDLER', gender: 'FEMALE', bloodType: 'A+', phone: '1162903412', email: 'martin.gomez@ejemplo.test', insurance: 'Swiss Medical', affiliate: 'SM-88341209', allergies: [], conditions: [], hasPendingVaccine: true, totalEncounters: 4 },
  { id: 3, fullName: 'Benjamín Torres', first: 'Benjamín', last: 'Torres', dni: '51908411', birthDate: '2019-09-20', ageInMonths: 87, ageDisplay: '7 años', ageGroup: 'CHILD', gender: 'MALE', bloodType: 'B+', phone: '1149831120', email: 'carolina.torres@ejemplo.test', insurance: 'Galeno 220', affiliate: 'GL-11029384', allergies: ['Ácaros del polvo'], conditions: ['Rinitis alérgica'], hasPendingVaccine: false, totalEncounters: 8 },
  { id: 4, fullName: 'Olivia Ramírez', first: 'Olivia', last: 'Ramírez', dni: '57412980', birthDate: '2025-11-05', ageInMonths: 13, ageDisplay: '1 año y 1 mes', ageGroup: 'INFANT', gender: 'FEMALE', bloodType: 'O-', phone: '1167329018', email: 'paula.ramirez@ejemplo.test', insurance: 'Medicus', affiliate: 'MD-55410293', allergies: [], conditions: [], hasPendingVaccine: true, totalEncounters: 3 },
  { id: 5, fullName: 'Santiago Acosta', first: 'Santiago', last: 'Acosta', dni: '49328741', birthDate: '2015-05-11', ageInMonths: 139, ageDisplay: '11 años', ageGroup: 'CHILD', gender: 'MALE', bloodType: 'A+', phone: '1150928374', email: 'diego.acosta@ejemplo.test', insurance: 'OMINT', affiliate: 'OM-77482910', allergies: [], conditions: ['Asma leve controlada'], hasPendingVaccine: false, totalEncounters: 11 },
  { id: 6, fullName: 'Camila Herrera', first: 'Camila', last: 'Herrera', dni: '53671829', birthDate: '2021-01-28', ageInMonths: 70, ageDisplay: '5 años', ageGroup: 'CHILD', gender: 'FEMALE', bloodType: 'AB+', phone: '1144129087', email: 'andrea.herrera@ejemplo.test', insurance: 'OSDE 210', affiliate: '21-90837412', allergies: ['Penicilina'], conditions: ['Dermatitis atópica'], hasPendingVaccine: false, totalEncounters: 5 },
];

const makePatient = (raw, ctxId = 101) => ({
  id: raw.id,
  specialtyContextId: ctxId,
  fullName: raw.fullName,
  birthDate: raw.birthDate,
  nationalId: raw.dni,
  gender: raw.gender,
  bloodType: raw.bloodType,
  phone: raw.phone,
  email: raw.email,
  version: 2,
  workspaceVersion: 2,
  ageInMonths: raw.ageInMonths,
  ageDisplay: raw.ageDisplay,
  ageGroup: raw.ageGroup,
  hasPendingVaccine: raw.hasPendingVaccine,
  totalEncounters: raw.totalEncounters,
  lastEncounterDate: today,
  allergies: raw.allergies,
  chronicConditions: raw.conditions,
  insuranceInfo: { providerName: raw.insurance, affiliateNumber: raw.affiliate },
  formValues: {
    sys_firstName: raw.first,
    sys_lastName: raw.last,
    sys_dni: raw.dni,
    sys_dob: raw.birthDate,
    sys_sex: raw.gender,
    sys_phone: raw.phone,
    sys_email: raw.email,
    sys_insurance: raw.insurance,
    address: 'Palermo, CABA',
    sys_allergyStatus: raw.allergies.length ? 'PRESENT' : 'NONE',
    sys_allergies: raw.allergies.join(', '),
    sys_conditionStatus: raw.conditions.length ? 'PRESENT' : 'NONE',
    sys_conditions: raw.conditions.join(', '),
    sys_medicationStatus: 'NONE',
    sys_historySource: historySourceOpt,
    physicalActivity: 'Buen desarrollo y actividad acorde a la edad.',
    smoking: 'No corresponde.',
    familyHistory: 'Sin antecedentes familiares de relevancia.',
  },
  formulaResults: {},
  formulaContext: {},
  formDefinitionSnapshot: baseDef.patientForm,
});

const makeEncounter = (patientRaw, id = 501, date = today, complaint = 'Control pediátrico de seguimiento') => ({
  id,
  patientId: patientRaw.id,
  patientFullName: patientRaw.fullName,
  encounterDate: `${date}T13:30:00Z`,
  specialtyId: 1,
  specialty: specialties[0],
  consultationType: 'FOLLOW_UP',
  chiefComplaint: complaint,
  followUpDate: inThreeDays,
  primaryDiagnosisDescription: 'Buen progreso ponderoestatural',
  formValues: {
    chiefComplaint: complaint,
    presentIllness: 'Paciente en buen estado general, sin fiebre ni síntomas respiratorios en los últimos 10 días. Alimentación variada y descanso adecuado.',
    bloodPressure: '95/60',
    heartRate: 98,
    temperature: 36.4,
    oxygenSaturation: 99,
    weightKg: 11.4,
    heightCm: 82.5,
    physicalExam: 'Mucosas húmedas, buena entrada de aire bilateral, fauces sin lesiones. Desarrollo madurativo acorde.',
    assessment: 'Evolución favorable.',
    diagnosis: 'Control de niño sano — evolución adecuada',
    treatment: 'Continuar alimentación habitual, pautas de alarma y próximo control en 3 meses.',
    followUp: 'Control trimestral',
    followUpDate: inThreeDays,
  },
  formDefinitionSnapshot: baseDef.encounterForm,
});

const bookings = [
  {
    id: '1',
    clinicId: clinicPalermo.id,
    patientId: 1,
    start: `${today}T12:00:00Z`,
    end: `${today}T12:30:00Z`,
    status: 'CONFIRMED',
    version: '1',
    contactName: 'Laura Fernández',
    attendeeName: 'Mateo Fernández',
    contactDocument: '54892104',
    contactPhone: '1154829104',
    contactEmail: 'laura.fernandez@ejemplo.test',
    specialtyContextId: '101',
    specialty: specialties[0],
    clinicSnapshot: { name: clinicPalermo.name, timezone: ZONE, modality: 'IN_PERSON' },
    provenance: { kind: 'SCHEDULE_BLOCK', blockId: '1', slotMinutes: 30 },
  },
  {
    id: '2',
    clinicId: clinicVirtual.id,
    patientId: 2,
    start: `${today}T13:00:00Z`,
    end: `${today}T13:30:00Z`,
    status: 'CONFIRMED',
    version: '1',
    contactName: 'Martín Gómez',
    attendeeName: 'Valentina Gómez',
    contactDocument: '56104238',
    contactPhone: '1162903412',
    contactEmail: 'martin.gomez@ejemplo.test',
    specialtyContextId: '101',
    specialty: specialties[0],
    clinicSnapshot: { name: clinicVirtual.name, timezone: ZONE, modality: 'TELECONSULTATION' },
    provenance: { kind: 'SCHEDULE_BLOCK', blockId: '2', slotMinutes: 30 },
    meeting: {
      bookingId: '2',
      provider: 'GOOGLE_MEET',
      status: 'READY',
      meetingUrl: 'https://meet.google.com/abc-defg-hij',
      meetingCode: 'abc-defg-hij',
    },
  },
  {
    id: '3',
    clinicId: clinicPalermo.id,
    patientId: 3,
    start: `${today}T13:15:00Z`,
    end: `${today}T13:35:00Z`,
    status: 'CHECKED_IN',
    version: '1',
    contactName: 'Carolina Torres',
    attendeeName: 'Benjamín Torres',
    contactDocument: '51908411',
    contactPhone: '1149831120',
    contactEmail: 'carolina.torres@ejemplo.test',
    specialtyContextId: '101',
    specialty: specialties[0],
    clinicSnapshot: { name: clinicPalermo.name, timezone: ZONE, modality: 'IN_PERSON' },
    provenance: { kind: 'OVERBOOKING' },
    isOverbooking: true,
  },
  {
    id: '4',
    clinicId: clinicBelgrano.id,
    patientId: 5,
    start: `${tomorrow}T15:00:00Z`,
    end: `${tomorrow}T15:30:00Z`,
    status: 'CONFIRMED',
    version: '1',
    contactName: 'Diego Acosta',
    attendeeName: 'Santiago Acosta',
    contactDocument: '49328741',
    contactPhone: '1150928374',
    contactEmail: 'diego.acosta@ejemplo.test',
    specialtyContextId: '101',
    specialty: specialties[0],
    clinicSnapshot: { name: clinicBelgrano.name, timezone: ZONE, modality: 'IN_PERSON' },
    provenance: { kind: 'SCHEDULE_BLOCK', blockId: '3', slotMinutes: 30 },
  },
];

const signatures = [
  { id: 1, name: 'Firma principal', stampText: 'Dra. Sofía Morales\nPediatría · MN 148.920', isFavorite: true, width: 320, height: 110, sha256: 'sig1', createdAt: today, updatedAt: today },
  { id: 2, name: 'Firma abreviada', stampText: 'Dra. S. Morales\nMN 148.920', isFavorite: false, width: 320, height: 110, sha256: 'sig2', createdAt: today, updatedAt: today },
];

const summaries = [
  {
    id: 11,
    patientId: 1,
    specialtyContextId: 101,
    authorUserId: USER_ID,
    label: 'Resumen para OSDE 310',
    documentTitle: 'Resumen de Historia Clínica',
    location: 'CABA',
    includePerinatal: true,
    diagnosisText: 'Control pediátrico de niño sano con antecedente de bronquiolitis leve en 2025.\nEvolución clínica favorable.',
    presentIllnessText: 'Asiste a controles periódicos desde el nacimiento. Esquema de vacunación al día y crecimiento en percentilo 50.',
    treatmentText: 'Controles trimestrales de seguimiento.\nPautas de alarma respiratorias entregadas.',
    createdAt: `${today}T12:15:00Z`,
    updatedAt: `${today}T12:15:00Z`,
    version: 1,
  },
];

const whatsappNotes = [
  {
    id: 21,
    patientId: 1,
    specialtyContextId: 101,
    authorUserId: USER_ID,
    consultedAt: `${today}T10:20:00Z`,
    content: 'Mamá consulta por febrícula de 37.6 °C luego de vacuna. Se indican pautas de alarma, hidratación abundante y control en 48 hs si persiste.',
    createdAt: `${today}T10:22:00Z`,
    updatedAt: `${today}T10:22:00Z`,
    version: 1,
  },
  {
    id: 22,
    patientId: 1,
    specialtyContextId: 101,
    authorUserId: USER_ID,
    consultedAt: `${addDays(today, -6)}T18:45:00Z`,
    content: 'Evolución sin fiebre y tolerando bien la alimentación. Se mantiene el turno de control programado.',
    createdAt: `${addDays(today, -6)}T18:47:00Z`,
    updatedAt: `${addDays(today, -6)}T18:47:00Z`,
    version: 1,
  },
];

const prescriptions = [
  {
    id: 31,
    patientId: 1,
    specialtyContextId: 101,
    documentType: 'PRESCRIPTION',
    type: 'PRESCRIPTION',
    title: 'Receta médica',
    medication: 'Ibuprofeno 2% suspensión oral',
    dosage: '5 ml cada 8 hs si hay fiebre > 38 °C',
    indications: 'Controlar evolución durante 48 hs.',
    issuedAt: `${today}T13:40:00Z`,
    createdAt: `${today}T13:40:00Z`,
    signatureId: 1,
    status: 'ISSUED',
    pdfAvailable: true,
    items: [{ name: 'Ibuprofeno 2% suspensión oral', dosage: '5 ml c/8 hs', quantity: '1 frasco' }],
  },
];

const user = {
  id: USER_ID,
  aud: 'authenticated',
  email: 'sofia.morales@ejemplo.test',
  role: 'authenticated',
  app_metadata: {
    role: 'COMPANY',
    app_modules: { doctorchart: { active: true, tier: 'PRO', expires_at: '2027-06-30T00:00:00Z' } },
  },
  user_metadata: { full_name: 'Dra. Sofía Morales', professional_license: 'MN 148.920' },
};

const token = 'eyJhbGciOiJIUzI1NiJ9.' + Buffer.from(JSON.stringify({ sub: USER_ID, exp: 4070908800, role: 'authenticated' })).toString('base64url') + '.synthetic';
const paged = (content, size = 20) => ({ content, totalElements: content.length, totalPages: 1, size, number: 0, page: { totalElements: content.length, totalPages: 1, size, number: 0 } });

async function installDoctorRoutes(context, { authenticated = true, staffSession = false } = {}) {
  if (authenticated) {
    await context.addInitScript((session) => {
      try {
        localStorage.setItem('sb-localhost-auth-token', JSON.stringify(session));
        localStorage.setItem('doctorchart_theme', 'light');
      } catch {}
    }, { access_token: token, refresh_token: 'synthetic', token_type: 'bearer', expires_in: 3600, expires_at: 4070908800, user });
  } else {
    await context.addInitScript(() => {
      try { localStorage.setItem('doctorchart_theme', 'light'); } catch {}
    });
  }

  const slots = (date) => [12, 13, 14, 15, 16, 17].flatMap((h) => [0, 30].map((m) => ({
    start: `${date}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00Z`,
    end: `${date}T${String(h).padStart(2, '0')}:${String(m + 29).padStart(2, '0')}:00Z`,
    specialtyContextId: '101',
    specialty: specialties[0],
    provenance: { kind: 'SCHEDULE_BLOCK', blockId: '1', slotMinutes: 30 },
  })));

  await context.route('**/*', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const p = url.pathname;
    const method = req.method();
    if (url.origin === APP_ORIGIN && !p.startsWith('/api/')) return route.continue();
    if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') return route.abort();

    const id = Number(url.searchParams.get('specialtyContextId')) || 101;
    const headers = {
      'access-control-allow-origin': APP_ORIGIN,
      'access-control-allow-credentials': 'true',
      'access-control-allow-headers': req.headers()['access-control-request-headers'] || '*',
    };
    const json = (data, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data), headers });
    const svg = (body) => route.fulfill({ status: 200, contentType: 'image/svg+xml', body, headers });

    if (method === 'OPTIONS') return json({});
    if (p.startsWith('/auth/v1/')) return json(p.endsWith('/user') ? user : { user, access_token: token, refresh_token: 'synthetic', expires_in: 3600 });

    // Integrations & identity
    if (p.endsWith('/integrations/google')) return json({ configured: true, connected: true, status: 'ACTIVE', email: 'sofia.morales@ejemplo.test', connectedAt: `${addDays(today, -12)}T14:00:00Z`, needsReauth: false });
    if (p.endsWith('/workspace/print-identity/logo')) return svg(CLINIC_LOGO_SVG);
    if (p.endsWith('/workspace/print-identity')) return json({ professionalLicense: 'MN 148.920', licenseConfigured: true, hasLogo: false, logoSha256: null, logoContentType: null });
    if (/\/workspace\/signatures\/1\/image/.test(p)) return svg(SIG_1_SVG);
    if (/\/workspace\/signatures\/2\/image/.test(p)) return svg(SIG_2_SVG);
    if (p.endsWith('/workspace/signatures')) return json({ items: signatures });

    // Account, billing, support
    if (p.endsWith('/account/profile')) return json({ fullName: 'Dra. Sofía Morales', email: 'sofia.morales@ejemplo.test', phone: '+54 9 11 5482-9104', hasAvatar: false });
    if (p.endsWith('/billing/account/doctorchart/payment')) return json({
      amount: 34900,
      currency: 'ARS',
      tier: 'PRO',
      days: 30,
      paidAt: `${today}T10:00:00Z`,
      upgrade: false,
    });
    if (p.endsWith('/billing/plans/contextual') || p.endsWith('/billing/plans')) return json([
      { code: 'basic', name: 'Básico', tier: 'BASIC', monthlyPrice: 19900, currency: 'ARS', active: true },
      { code: 'pro', name: 'Pro', tier: 'PRO', monthlyPrice: 34900, currency: 'ARS', active: true },
      { code: 'unlimited', name: 'Ilimitado', tier: 'UNLIMITED', monthlyPrice: 59900, currency: 'ARS', active: true },
    ]);
    if (p.includes('/support/')) {
      if (p.endsWith('/tickets')) return json({ items: [] });
      return json({ items: [] });
    }
    if (p.endsWith('/exports')) return json({ message: 'Sin copias previas' }, 404);
    if (p.endsWith('/workspace/export/preview') || p.endsWith('/practice-export/preview')) return json({ patients: 6, encounters: 37, prescriptions: 14, files: 19, estimatedBytes: 4200000 });

    // Doctor profile & workspace
    if (p.endsWith('/doctor/profile')) return json({ id: 1, userId: USER_ID, specialty: null, isSpecialtyLocked: true, fullName: 'Dra. Sofía Morales', email: 'sofia.morales@ejemplo.test', professionalLicense: 'MN 148.920' });
    if (p.endsWith('/workspace/contexts')) return json(contexts);
    if (p.endsWith('/workspace')) return json(setupFor(id));
    if (p.endsWith('/workspace/encounter-templates')) return json({
      specialtyContextId: id,
      specialty: contextSpec(id),
      archivedTemplates: [],
      systemDefaults: [{ code: 'control-sano', name: 'Control de niño sano' }, { code: 'guardia-ped', name: 'Consulta aguda' }],
      templates: [
        { id: 1, workspaceId: 1, specialtyContextId: id, name: 'Control pediátrico habitual', formDefinition: baseDef.encounterForm, sourceDefaultCode: 'control-sano', displayOrder: 1, isDefault: true, version: 1, archivedAt: null, createdAt: today, updatedAt: today },
        { id: 2, workspaceId: 1, specialtyContextId: id, name: 'Consulta respiratoria aguda', formDefinition: baseDef.encounterForm, sourceDefaultCode: 'guardia-ped', displayOrder: 2, isDefault: false, version: 1, archivedAt: null, createdAt: today, updatedAt: today },
      ],
    });
    if (p.endsWith('/workspace/preferences')) return json({ version: 1, patientColumnsConfig: {}, quickNotes: 'Recordar revisar carnets de vacunación al inicio del ciclo escolar.' });
    if (p.endsWith('/workspace/quick-notes')) return json({ version: 2, patientColumnsConfig: {}, quickNotes: '' });
    if (p.endsWith('/specialties')) return json(specialties);

    // Dashboard
    if (p.endsWith('/encounters/dashboard')) {
      const [year, month] = today.split('-').map(Number);
      const monthlyPatients = [18, 24, 31, 28, 36, 42].map((count, i) => ({
        month: new Date(Date.UTC(year, month - 6 + i, 1)).toISOString().slice(0, 7),
        patients: count,
      }));
      return json({
        totalPatients: 42,
        asOfDate: today,
        encountersThisMonth: 58,
        encountersToday: 4,
        recentEncounters: [
          { encounter: makeEncounter(rawPatients[0], 501, today, 'Control pediátrico'), patientAgeLabel: '1 año y 6 meses', patientNationalId: '54892104', encounterLocalDate: today },
          { encounter: makeEncounter(rawPatients[2], 502, today, 'Control de rinitis alérgica'), patientAgeLabel: '7 años', patientNationalId: '51908411', encounterLocalDate: today },
          { encounter: makeEncounter(rawPatients[4], 503, addDays(today, -1), 'Renovación de control'), patientAgeLabel: '11 años', patientNationalId: '49328741', encounterLocalDate: addDays(today, -1) },
        ],
        upcomingFollowUps: [
          { encounterId: 501, patientId: 1, patientFullName: 'Mateo Fernández', followUpDate: inThreeDays },
        ],
        patientActivity: {
          monthlyPatients,
          firstVisitsThisMonth: 7,
          withoutEncounters: 0,
          patientsWithoutEncounter: [],
        },
      });
    }

    // Patients & clinical record
    if (p.endsWith('/patients/archived')) return json({ items: [] });
    if (p.endsWith('/workspace/clinical-access')) return json({ items: [
      { id: 1, action: 'VIEW_RECORD', actorEmail: 'sofia.morales@ejemplo.test', actorRole: 'DOCTOR', patientName: 'Mateo Fernández', occurredAt: `${today}T12:10:00Z` },
    ] });
    if (p.endsWith('/patients') && method === 'GET') return json(paged(rawPatients.map(r => makePatient(r, id))));
    if (/\/patients\/\d+$/.test(p)) {
      const pid = Number(p.split('/').at(-1));
      const raw = rawPatients.find(x => x.id === pid) ?? rawPatients[0];
      return json(makePatient(raw, id));
    }
    if (p.endsWith('/encounters')) return json(paged([makeEncounter(rawPatients[0], 501)]));
    if (/\/encounters\/patient\/\d+$/.test(p)) return json([makeEncounter(rawPatients[0], 501), makeEncounter(rawPatients[0], 499, addDays(today, -35), 'Episodio febril')]);
    if (p.endsWith('/clinical-summary')) return json({
      patientId: 1, patientVersion: 2, asOfDate: today,
      profile: { entries: [{ id: 'a1', kind: 'ALLERGY', text: 'Amoxicilina', details: 'Reacción cutánea leve (2025)', date: today, certainty: 'REPORTED', status: 'ACTIVE', recordedAt: today, authorUserId: USER_ID }] },
      historical: [],
      lastEncounter: { id: 501, date: today, complaint: 'Control pediátrico de seguimiento', diagnosis: 'Buen progreso ponderoestatural', followUp: 'Control trimestral', followUpDate: inThreeDays },
      vaccinations: null,
      recentMedications: [{ name: 'Ibuprofeno 2%', dosage: '5 ml c/8 hs' }],
      recordedDiagnoses: [{ label: 'Control de niño sano', date: today }],
      history: { ALLERGY: { status: 'PRESENT', items: ['Amoxicilina'], certainty: 'REPORTED', date: today, source: 'PATIENT', sourceId: 1 } },
    });
    if (p.endsWith('/clinical-summaries')) return json(summaries);
    if (p.endsWith('/whatsapp-consultations')) return json(whatsappNotes);
    if (p.endsWith('/prescriptions')) return json(prescriptions);
    if (p.endsWith('/studies')) return json([]);
    if (p.endsWith('/medications')) return json([]);
    if (p.endsWith('/vaccinations')) return json({ patientId: 1, patientVersion: 2, calendarId: '2026', asOfDate: today, ageInMonths: 18, ageLabel: '1 año y 6 meses', doses: [] });
    if (p.endsWith('/growth')) return json(growth);
    if (p.endsWith('/follow-ups')) return json({ items: [] });

    // Clinics, schedule, bookings, publication
    if (p.endsWith('/clinics/capabilities')) return json({
      entitlements: { status: 'VERIFIED', revision: 'fixture', validUntil: '2027-06-30T00:00:00Z', clinicManagement: true, max_clinics: 5 },
      usage: { counted: 2 },
      actions: { create: true, edit: true, activate: true, deactivate: true, archive: true, restore: true },
      reason: null,
    });
    if (p.endsWith('/teleconsultations')) return json([
      { specialtyContextId: '101', specialty: 'Pediatría', clinicId: clinicVirtual.id, enabled: true },
      { specialtyContextId: '202', specialty: 'Medicina General', clinicId: clinicVirtual.id, enabled: true },
      { specialtyContextId: '303', specialty: 'Dermatología', clinicId: clinicVirtual.id, enabled: false },
    ]);
    if (/\/clinics\/103$/.test(p)) return json(clinicPalermo);
    if (/\/clinics\/104$/.test(p)) return json(clinicVirtual);
    if (/\/clinics\/105$/.test(p)) return json(clinicBelgrano);
    if (p.endsWith('/clinics')) return json({ items: [clinicPalermo, clinicBelgrano, clinicVirtual], page: 0, size: 20, totalElements: 3 });
    if (p.endsWith('/schedule/occupied')) return json({ timezone: ZONE, items: [] });
    if (p.endsWith('/schedule')) {
      const isVirtual = p.includes('/104/');
      return json({
        clinicId: isVirtual ? '104' : '103',
        version: '1',
        configured: true,
        minNoticeMinutes: 120,
        maxAdvanceDays: 45,
        weekly: isVirtual
          ? [
              { weekday: 2, ranges: [{ id: 'v2', specialtyContextId: '101', start: '14:00', end: '17:00', slotMinutes: 30 }] },
              { weekday: 4, ranges: [{ id: 'v4', specialtyContextId: '101', start: '14:00', end: '17:00', slotMinutes: 30 }] },
            ]
          : [
              { weekday: 1, ranges: [{ id: 'm1', specialtyContextId: '101', start: '09:00', end: '13:00', slotMinutes: 30 }] },
              { weekday: 3, ranges: [{ id: 'm3', specialtyContextId: '101', start: '09:00', end: '13:00', slotMinutes: 30 }] },
              { weekday: 5, ranges: [{ id: 'm5', specialtyContextId: '101', start: '09:00', end: '12:30', slotMinutes: 30 }] },
            ],
        exceptions: [{ id: 'ex1', startDate: addDays(today, 14), endDate: addDays(today, 14), reason: 'Feriado nacional', ranges: [] }],
      });
    }
    if (p.endsWith('/booking-publication')) return json({
      version: '2',
      name: 'Dra. Sofía Morales — Pediatría',
      description: 'Atención presencial en Palermo y Belgrano, y teleconsultas por Google Meet.',
      published: true,
      publicId: PUBLIC_ID,
      specialtyContextIds: ['101', '202'],
      clinics: [
        { clinicId: clinicPalermo.id, enabled: true, address: clinicPalermo.address },
        { clinicId: clinicBelgrano.id, enabled: true, address: clinicBelgrano.address },
        { clinicId: clinicVirtual.id, enabled: true, address: '' },
      ],
      questions: [{ key: 'insurance', label: 'Obra social o prepaga', required: false }],
    });
    if (p.endsWith('/availability')) {
      const from = url.searchParams.get('from') || today;
      const days = Number(url.searchParams.get('days')) || 7;
      return json({ clinicId: '103', timezone: ZONE, days: Array.from({ length: days }, (_, i) => ({ date: addDays(from, i), slots: slots(addDays(from, i)) })) });
    }
    if (p.endsWith('/bookings/form') || p.endsWith('/booking-form')) return json({ version: '1', questions: [{ key: 'insurance', label: 'Obra social o prepaga', required: false }] });
    if (/\/bookings\/\d+\/meeting/.test(p)) return json(bookings[1].meeting);
    if (/\/bookings\/\d+$/.test(p)) return json(bookings.find(b => b.id === p.split('/').at(-1)) ?? bookings[0]);
    if (p.endsWith('/bookings')) return json({ items: bookings, totalElements: bookings.length, hasMore: false });
    if (p.endsWith('/events')) return json({ items: [] });

    // Secretaries & Staff portal
    if (p.endsWith('/secretaries')) return json({
      items: [
        {
          id: '10',
          email: 'lucia.secretaria@ejemplo.test',
          name: 'Lucía Paredes',
          phone: '1158832019',
          version: '2',
          active: true,
          activated: true,
          permissions: ['view', 'create', 'cancel', 'reschedule', 'status', 'patients_view', 'patients_create', 'prescriptions_print', 'summaries_download'],
          clinicIds: [clinicPalermo.id, clinicVirtual.id],
          specialtyContextIds: [101],
        },
        {
          id: '11',
          email: 'agustin.recepcion@ejemplo.test',
          name: 'Agustín Navarro',
          phone: '1142098871',
          version: '1',
          active: true,
          activated: false,
          inviteExpiresAt: `${tomorrow}T18:00:00Z`,
          permissions: ['view', 'create', 'status'],
          clinicIds: [clinicBelgrano.id],
          specialtyContextIds: [],
        },
      ],
      capabilities: { manage: true, reason: null, validUntil: '2027-06-30T00:00:00Z' },
    });
    if (p.endsWith('/staff/session')) {
      return staffSession
        ? json({ email: 'lucia.secretaria@ejemplo.test', name: 'Lucía Paredes', csrfToken: 'synthetic', expiresAt: '2027-06-30T00:00:00Z' })
        : json({ code: 'UNAUTHORIZED' }, 401);
    }
    if (p.endsWith('/staff/assignments')) return json({
      items: [
        { ownerId: USER_ID, accessId: '10', clinicId: clinicPalermo.id, clinicName: clinicPalermo.name, doctorName: 'Dra. Sofía Morales', modality: 'IN_PERSON', timezone: ZONE, permissions: ['view', 'create', 'cancel', 'reschedule', 'status', 'patients_view', 'patients_create', 'prescriptions_print', 'summaries_download'], validUntil: '2027-06-30T00:00:00Z' },
        { ownerId: USER_ID, accessId: '10', clinicId: clinicVirtual.id, clinicName: clinicVirtual.name, doctorName: 'Dra. Sofía Morales', modality: 'TELECONSULTATION', timezone: ZONE, permissions: ['view', 'create', 'cancel', 'reschedule', 'status', 'patients_view', 'patients_create', 'prescriptions_print', 'summaries_download'], validUntil: '2027-06-30T00:00:00Z' },
      ],
      doctors: [
        {
          ownerId: USER_ID,
          accessId: '10',
          doctorName: 'Dra. Sofía Morales',
          permissions: ['view', 'create', 'cancel', 'reschedule', 'status', 'patients_view', 'patients_create', 'prescriptions_print', 'summaries_download'],
          validUntil: '2027-06-30T00:00:00Z',
          clinics: [
            { clinicId: clinicPalermo.id, clinicName: clinicPalermo.name, timezone: ZONE, modality: 'IN_PERSON' },
            { clinicId: clinicVirtual.id, clinicName: clinicVirtual.name, timezone: ZONE, modality: 'TELECONSULTATION' },
          ],
          specialties: [{ id: 101, specialtyId: 1, code: 'pediatrics', name: 'Pediatría' }],
        },
      ],
      pendingInvitations: [],
      unavailable: [],
    });
    if (p.endsWith('/staff/invites/preview') || p.includes('/invites/')) return json({
      doctorName: 'Dra. Sofía Morales',
      email: 'lucia.secretaria@ejemplo.test',
      name: 'Lucía Paredes',
      agendas: ['Consultorio Palermo', 'Teleconsulta'],
      specialties: ['Pediatría'],
      existingAccount: false,
      expiresAt: `${tomorrow}T18:00:00Z`,
    });

    return json({ items: [] });
  });
}

async function waitForUrl(url, timeoutMs = 60000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok || res.status === 404) return;
    } catch {}
    await new Promise(r => setTimeout(r, 600));
  }
  throw new Error(`Timeout waiting for ${url}`);
}

async function snap(page, filename, { waitSelector, scrollToSelector, before, keepScroll = false } = {}) {
  if (!shouldRun(filename)) return;
  if (waitSelector) {
    await page.locator(waitSelector).first().waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});
  }
  await page.evaluate(async (skipScroll) => {
    await document.fonts?.ready;
    if (!skipScroll) window.scrollTo(0, 0);
  }, keepScroll);
  if (before) await before();
  await page.waitForTimeout(350);
  if (scrollToSelector) {
    await page.evaluate((sel) => {
      const el = document.querySelector(sel);
      if (!el) return;
      const header = document.querySelector('.top-app-header, .staff-top-header');
      const offset = (header ? header.getBoundingClientRect().height : 64) + 16;
      const y = el.getBoundingClientRect().top + window.scrollY - offset;
      window.scrollTo({ top: Math.max(0, y), behavior: 'instant' });
    }, scrollToSelector);
    await page.waitForTimeout(250);
  }
  await page.screenshot({
    path: path.join(OUT_DIR, `${filename}.jpg`),
    type: 'jpeg',
    quality: 88,
    fullPage: false,
    scale: 'css',
    animations: 'disabled',
  });
  console.log(`Captured ${filename}.jpg`);
}

function startProc(cmd, args, cwd, extraEnv = {}) {
  return spawn(cmd, args, {
    cwd,
    env: { ...process.env, ...extraEnv },
    shell: process.platform === 'win32',
    stdio: 'pipe',
  });
}

(async () => {
  const processes = [];
  let browser;
  try {
    console.log('Starting DoctorChart dev server...');
    processes.push(startProc('npx', ['ng', 'serve', '--port', String(APP_PORT), '--host', '127.0.0.1'], ROOT));
    await waitForUrl(APP_ORIGIN, 90000);

    browser = await chromium.launch({ channel: 'msedge', headless: true });

    // --- DOCTOR CONTEXT ---
    const doctorCtx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2, reducedMotion: 'reduce' });
    doctorCtx.setDefaultTimeout(45000);
    await installDoctorRoutes(doctorCtx, { authenticated: true, staffSession: false });
    const p = await doctorCtx.newPage();
    p.on('pageerror', (err) => console.log('[doctor pageerror]', err.message));
    p.on('console', (msg) => { if (msg.type() === 'error') console.log('[doctor console.error]', msg.text()); });
    p.on('response', (res) => { if (res.status() >= 400) console.log('[doctor http]', res.status(), res.url()); });

    // Clínica & Cuenta
    await p.goto(`${APP_ORIGIN}/app/dashboard`);
    await snap(p, 'clinical-dashboard', { waitSelector: 'main' });

    await p.goto(`${APP_ORIGIN}/app/specialties`);
    await snap(p, 'clinical-specialties', { waitSelector: 'main' });

    await p.goto(`${APP_ORIGIN}/app/onboarding/setup`);
    await snap(p, 'clinical-wizard-templates', { waitSelector: 'main' });

    await p.goto(`${APP_ORIGIN}/app/patients`);
    await snap(p, 'clinical-patients', { waitSelector: 'table, .patient-card, .patients-list, main' });

    await p.goto(`${APP_ORIGIN}/app/patients/new`);
    await snap(p, 'clinical-patient-form', { waitSelector: 'form, main' });

    // Ensure fresh record state for each tab capture
    if (shouldRun('clinical-encounter')) {
      await p.goto(`${APP_ORIGIN}/app/patients/1`, { waitUntil: 'domcontentloaded' });
      await p.locator('button').filter({ hasText: /Nueva historia clínica/i }).first().waitFor({ timeout: 25000 });
      await p.locator('button').filter({ hasText: /Nueva historia clínica/i }).first().click();
      await p.waitForTimeout(800);
      await snap(p, 'clinical-encounter', { waitSelector: 'main' });
    }

    if (shouldRun('clinical-summaries')) {
      await p.goto(`${APP_ORIGIN}/app/patients/1`, { waitUntil: 'domcontentloaded' });
      const tab = p.locator('.flattened-tabs-nav button, [role="tab"], button').filter({ hasText: /8\.\s*Resumen de HC|Resumen de HC/i }).first();
      await tab.waitFor({ timeout: 25000 });
      await tab.click();
      await p.locator('app-patient-clinical-summaries').first().waitFor({ timeout: 15000 }).catch(() => {});
      await p.waitForTimeout(600);
      await snap(p, 'clinical-summaries', { scrollToSelector: 'app-patient-clinical-summaries' });
    }

    if (shouldRun('clinical-whatsapp')) {
      await p.goto(`${APP_ORIGIN}/app/patients/1`, { waitUntil: 'domcontentloaded' });
      const tab = p.locator('.flattened-tabs-nav button, [role="tab"], button').filter({ hasText: /7\.\s*Consultas por WhatsApp|Consultas por WhatsApp/i }).first();
      await tab.waitFor({ timeout: 25000 });
      await tab.click();
      await p.locator('app-patient-whatsapp-consultations').first().waitFor({ timeout: 15000 }).catch(() => {});
      await p.waitForTimeout(600);
      await snap(p, 'clinical-whatsapp', { scrollToSelector: 'app-patient-whatsapp-consultations' });
    }

    if (shouldRun('clinical-growth')) {
      await p.goto(`${APP_ORIGIN}/app/patients/1`, { waitUntil: 'domcontentloaded' });
      const tab = p.locator('.flattened-tabs-nav button, [role="tab"], button').filter({ hasText: /6\.\s*Evolución y Curvas|Evolución y Curvas/i }).first();
      await tab.waitFor({ timeout: 25000 });
      await tab.click();
      await p.locator('app-patient-growth').first().waitFor({ timeout: 15000 }).catch(() => {});
      await p.waitForTimeout(800);
      await snap(p, 'clinical-growth', { scrollToSelector: 'app-patient-growth' });
    }

    await p.goto(`${APP_ORIGIN}/app/patients/1`);
    await p.locator('button').filter({ hasText: /Más opciones/i }).first().waitFor({ timeout: 20000 }).catch(() => {});
    await snap(p, 'clinical-record-tools', {
      before: async () => {
        const more = p.locator('button').filter({ hasText: /Más opciones/i }).first();
        if (await more.count()) { await more.click(); await p.waitForTimeout(550); }
      },
    });

    // Turnos
    await p.goto(`${APP_ORIGIN}/app/scheduling/setup`);
    await snap(p, 'turnos-setup-welcome', { waitSelector: 'main' });

    await p.goto(`${APP_ORIGIN}/app/scheduling/setup?step=modalities`);
    await snap(p, 'turnos-setup-modalities', { waitSelector: 'main' });

    await p.goto(`${APP_ORIGIN}/app/scheduling/setup?step=teleconsultation`);
    await snap(p, 'turnos-setup-google-meet', { waitSelector: 'main' });

    await p.goto(`${APP_ORIGIN}/app/scheduling/setup?step=schedules`);
    await snap(p, 'turnos-setup-schedules', { waitSelector: 'main' });

    await p.goto(`${APP_ORIGIN}/app/scheduling/overview?tab=weekly`);
    await snap(p, 'turnos-weekly-map', { waitSelector: 'main' });

    await p.goto(`${APP_ORIGIN}/app/scheduling/overview?tab=publication`);
    await snap(p, 'turnos-publication', { waitSelector: 'main' });

    if (shouldRun('turnos-calendar-overview') || shouldRun('turnos-booking-detail') || shouldRun('turnos-reschedule') || shouldRun('turnos-manual-overbooking')) {
      await p.goto(`${APP_ORIGIN}/app/calendar`, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await p.locator('main').first().waitFor({ timeout: 25000 }).catch(() => {});
      await p.waitForTimeout(900);
      await snap(p, 'turnos-calendar-overview', { waitSelector: 'main' });

      if (shouldRun('turnos-booking-detail') || shouldRun('turnos-reschedule')) {
        const dayBtn = p.getByRole('button', { name: /^Día$/i }).first();
        if (await dayBtn.count()) { await dayBtn.click(); await p.waitForTimeout(700); }
        const valentinaRow = p.locator('button, [role="button"], li, article').filter({ hasText: /Valentina Gómez/i }).first();
        if (await valentinaRow.count()) { await valentinaRow.click(); await p.waitForTimeout(800); }
        await p.evaluate(() => {
          const btn = [...document.querySelectorAll('button')].find(el => /Recargar detalle vigente/i.test(el.textContent || ''));
          const card = btn ? (btn.closest('section, article, .detail-card, .booking-detail') || btn.parentElement?.parentElement) : null;
          if (card) {
            const header = document.querySelector('.top-app-header');
            const offset = (header ? header.getBoundingClientRect().height : 64) + 16;
            window.scrollTo({ top: Math.max(0, card.getBoundingClientRect().top + window.scrollY - offset), behavior: 'instant' });
          }
        });
        await p.waitForTimeout(350);
        await snap(p, 'turnos-booking-detail', { waitSelector: 'main', keepScroll: true });

        if (shouldRun('turnos-reschedule')) {
          const btn = p.getByRole('button', { name: /^Reprogramar/i }).first();
          await btn.waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
          if (await btn.count()) {
            await btn.click();
            await p.locator('button').filter({ hasText: /Confirmar reprogramación/i }).first().waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
            await p.waitForTimeout(500);
            await p.evaluate(() => {
              const btn2 = [...document.querySelectorAll('button')].find(el => /Confirmar reprogramación/i.test(el.textContent || ''));
              const section = btn2 ? (btn2.closest('form, section, article, .reschedule-panel') || btn2.parentElement?.parentElement) : null;
              if (section) {
                const header = document.querySelector('.top-app-header');
                const offset = (header ? header.getBoundingClientRect().height : 64) + 16;
                window.scrollTo({ top: Math.max(0, section.getBoundingClientRect().top + window.scrollY - offset), behavior: 'instant' });
              }
            });
            await p.waitForTimeout(350);
            await snap(p, 'turnos-reschedule', { waitSelector: 'main', keepScroll: true });
          } else {
            console.log('NOTE: Reprogramar button not visible for turnos-reschedule');
          }
        }
      }

      if (shouldRun('turnos-manual-overbooking')) {
        await p.goto(`${APP_ORIGIN}/app/calendar`, { waitUntil: 'domcontentloaded', timeout: 60000 });
        await p.waitForTimeout(900);
        const btn = p.getByRole('button', { name: /Agregar sobreturno/i }).first();
        if (await btn.count()) {
          await btn.click();
          await p.waitForTimeout(850);
          await p.evaluate(() => {
            const h = [...document.querySelectorAll('h2, h3, h4')].find(el => /Nuevo sobreturno|Sobreturno/i.test(el.textContent || ''));
            if (h) {
              const header = document.querySelector('.top-app-header');
              const offset = (header ? header.getBoundingClientRect().height : 64) + 18;
              const y = h.getBoundingClientRect().top + window.scrollY - offset;
              window.scrollTo({ top: Math.max(0, y), behavior: 'instant' });
            }
          });
          await p.waitForTimeout(350);
        }
        await snap(p, 'turnos-manual-overbooking', { waitSelector: 'main', keepScroll: true });
      }
    }

    // Secretaría (vista médico)
    if (shouldRun('secretaries-list') || shouldRun('secretaries-invite')) {
      await p.goto(`${APP_ORIGIN}/app/secretaries`, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await p.locator('main').first().waitFor({ timeout: 25000 }).catch(() => {});
      await p.waitForTimeout(750);
      await snap(p, 'secretaries-list', { waitSelector: 'main' });

      if (shouldRun('secretaries-invite')) {
        const btn = p.locator('button').filter({ hasText: /Invitar a Secretar/i }).first();
        if (await btn.count()) { await btn.click(); await p.waitForTimeout(750); }
        await snap(p, 'secretaries-invite', { waitSelector: 'main' });
      }
    }

    // Cuenta, firmas, respaldo, plan, soporte
    if (shouldRun('profile-letterhead')) {
      await p.goto(`${APP_ORIGIN}/app/profile`, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await snap(p, 'profile-letterhead', { waitSelector: 'main' });
    }
    if (shouldRun('signatures-manager')) {
      await p.goto(`${APP_ORIGIN}/app/signatures`, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await snap(p, 'signatures-manager', { waitSelector: 'main' });
    }
    if (shouldRun('account-overview')) {
      await p.goto(`${APP_ORIGIN}/app/account`, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await snap(p, 'account-overview', { waitSelector: 'main' });
    }
    if (shouldRun('account-backup')) {
      await p.goto(`${APP_ORIGIN}/app/account/backup`, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await snap(p, 'account-backup', { waitSelector: 'main' });
    }
    if (shouldRun('account-plan')) {
      await p.goto(`${APP_ORIGIN}/app/account/plan`, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await snap(p, 'account-plan', { waitSelector: 'main' });
    }
    if (shouldRun('support-ticket')) {
      await p.goto(`${APP_ORIGIN}/app/support/new`, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await snap(p, 'support-ticket', { waitSelector: 'main' });
    }

    await doctorCtx.close();

    // --- STAFF CONTEXT ---
    if (shouldRun('staff-activate') || shouldRun('staff-calendar') || shouldRun('staff-patients')) {
      const staffCtx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2, reducedMotion: 'reduce' });
      staffCtx.setDefaultTimeout(45000);
      await installDoctorRoutes(staffCtx, { authenticated: false, staffSession: true });
      const sp = await staffCtx.newPage();

      if (shouldRun('staff-activate')) {
        await sp.goto(`${APP_ORIGIN}/app/staff/activate#invite=ejemplo-sintetico`, { waitUntil: 'domcontentloaded', timeout: 60000 });
        await snap(sp, 'staff-activate', { waitSelector: 'main, form' });
      }
      if (shouldRun('staff-calendar')) {
        await sp.goto(`${APP_ORIGIN}/app/staff/calendar`, { waitUntil: 'domcontentloaded', timeout: 60000 });
        await snap(sp, 'staff-calendar', { waitSelector: '.staff-layout-shell' });
      }
      if (shouldRun('staff-patients')) {
        await sp.goto(`${APP_ORIGIN}/app/staff/patients`, { waitUntil: 'domcontentloaded', timeout: 60000 });
        await sp.waitForTimeout(900);
        await snap(sp, 'staff-patients', { waitSelector: '.staff-layout-shell' });
      }
      await staffCtx.close();
    }

    // --- TURNOSMEDICOS CONTEXT (existing mock-api + astro preview) ---
    if (fs.existsSync(TURNOS_DIR) && (shouldRun('turnosmedicos-booking') || shouldRun('turnosmedicos-my-bookings'))) {
      console.log('Starting TurnosMedicos mock API & astro preview...');
      const { startMockApiServer } = await import(`file:///${TURNOS_DIR.replace(/\\/g, '/')}/tests/e2e/mock-api.mjs`);
      const mockServer = await startMockApiServer(TURNOS_MOCK_PORT);
      const tmEnv = {
        PUBLIC_SITE_URL: TURNOS_ORIGIN,
        PUBLIC_API_GATEWAY_ORIGIN: `http://127.0.0.1:${TURNOS_MOCK_PORT}`,
        PUBLIC_NOTIFICATIONS_ENABLED: 'true',
        PUBLIC_STAFF_ENABLED: 'true',
      };
      await new Promise((resolve, reject) => {
        const b = startProc('npm', ['run', 'build'], TURNOS_DIR, tmEnv);
        b.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`turnosmedicos build exit ${code}`))));
        b.on('error', reject);
      });
      const tmProc = startProc('npx', ['astro', 'preview', '--host', '127.0.0.1', '--port', String(TURNOS_PORT)], TURNOS_DIR, tmEnv);
      processes.push(tmProc);
      try {
        await waitForUrl(TURNOS_ORIGIN, 60000);
        const tmCtx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2, reducedMotion: 'reduce' });
        const tp = await tmCtx.newPage();

        if (shouldRun('turnosmedicos-booking')) {
          await tp.goto(`${TURNOS_ORIGIN}/appointments/11111111-2222-4333-8444-555555555555`, { waitUntil: 'networkidle' }).catch(() => {});
          await snap(tp, 'turnosmedicos-booking', { waitSelector: 'main' });
        }

        if (shouldRun('turnosmedicos-my-bookings')) {
          await tp.goto(`${TURNOS_ORIGIN}/appointments/confirmation`, { waitUntil: 'networkidle' }).catch(() => {});
          await snap(tp, 'turnosmedicos-my-bookings', { waitSelector: 'main' });
        }

        await tmCtx.close();
      } finally {
        mockServer.close();
      }
    }

    console.log('All DoctorChart help screenshots captured successfully!');
  } finally {
    if (browser) await browser.close();
    for (const proc of processes) {
      try {
        if (process.platform === 'win32') {
          spawn('taskkill', ['/pid', String(proc.pid), '/T', '/F']);
        } else {
          proc.kill('SIGTERM');
        }
      } catch {}
    }
  }
})();
