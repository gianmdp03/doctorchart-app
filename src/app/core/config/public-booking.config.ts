import site from './site.config.json';

export const TURNOS_MEDICOS_URL = site.turnosMedicosUrl;

export function buildPublicBookingUrl(publicId: string, specialtyContextId?: string): string {
  const url = new URL('/appointments/' + encodeURIComponent(publicId), TURNOS_MEDICOS_URL);
  if (specialtyContextId) {
    url.searchParams.set('specialtyContextId', specialtyContextId);
  }
  return url.href;
}
