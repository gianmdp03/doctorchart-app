export interface PublicQuestion {
  key: string;
  label: string;
  required: boolean;
}

export interface PublicBookingForm {
  version: string;
  questions: PublicQuestion[];
}

export interface PublicBookingDetails {
  reference: string;
  formVersion: string;
  form: PublicBookingForm;
  answers: Record<string, string>;
  documentCountry: string;
  documentType: string;
  document: string;
  email: string;
}

export interface Publication {
  specialtyContextIds?: string[];
  publicId?: string;
  version: string;
  name: string;
  description: string;
  published: boolean;
  clinics: { clinicId: string; enabled: boolean; address: string }[];
  questions: PublicQuestion[];
}
