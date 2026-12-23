import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { createPreview } from './preview-server.mjs';
import site from '../src/app/core/config/site.config.json' with { type: 'json' };

test('static hosting serves /app/* and /pricing routes, aliases, /app/* assets and real 404s', async () => {
  const directory = resolve(process.env.STATIC_SMOKE_DIRECTORY || 'dist/doctorchart-frontend/browser');
  const server = createPreview({ directory, ...site });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  try {
    for (const path of ['/app/account/security', '/app/account/backup', '/app/account/plan', '/app/support/tickets/123', '/app/reset-password', '/app/email-change-success']) {
      const response = await fetch(origin + path);
      assert.equal(response.status, 200, path);
      assert.equal(response.headers.get('cache-control'), 'no-store', path);
      assert.equal(response.headers.get('referrer-policy'), 'no-referrer', path);
      assert.equal(response.headers.get('x-robots-tag'), 'noindex, nofollow', path);
      const csp = response.headers.get('content-security-policy') ?? '';
      assert.match(csp, /(?:^|; )script-src 'self' https:\/\/static\.cloudflareinsights\.com;/);
      assert.doesNotMatch(csp, /script-src[^;]*'unsafe-inline'/);
      assert.match(csp, /(?:^|; )frame-src 'self' blob:;/);
      assert.match(csp, /(?:^|; )frame-ancestors 'none';/);
      assert.match(csp, /(?:^|; )connect-src 'self' https?:\/\//);
    }
    for (const path of [
      '/pricing', '/staff/activate', '/clinics/google-callback', '/app',
      '/app/help', '/app/help/appointments', '/app/help/secretaries', '/app/help/clinical', '/app/help/account',
      '/app/specialties', '/app/staff/login', '/app/staff/activate', '/app/staff/recover', '/app/staff/calendar', '/app/staff/help',
      '/app/secretaries', '/app/booking-publication', '/app/scheduling/overview', '/app/scheduling/setup',
      '/app/calendar', '/app/clinics/103/schedule', '/app/register', '/app/register/confirmed', '/app/login',
      '/app/patients/123', '/app/patients/access-audit', '/app/patients/archived', '/app/records/123/edit',
      '/app/clinics', '/app/clinics/new', '/app/clinics/google-callback', '/app/clinics/103/edit',
      '/app/admin/specialties', '/app/plan-required', '/app/profile', '/app/encounters/77', '/app/vaccination-calendar',
      '/app/pacientes/123', '/app/ficha/123/editar',
    ]) {
      const response = await fetch(origin + path + '?source=test');
      assert.equal(response.status, 200, path);
      assert.match(await response.text(), /<app-root\b[^>]*>\s*<\/app-root>/);
      assert.match(response.headers.get('x-robots-tag'), /noindex/);
    }
    for (const [from, to] of Object.entries(site.redirects)) {
      const response = await fetch(origin + from + '?x=1', { redirect: 'manual' });
      assert.equal(response.status, 301);
      assert.equal(response.headers.get('location'), to + '?x=1');
    }
    for (const path of ['/not-a-real-page', '/appointments', '/appointments/confirmation', '/terms', '/privacy', '/withdrawal', '/missing.js', '/app/missing.css']) {
      const response = await fetch(origin + path);
      assert.equal(response.status, 404, path);
    }
    const html = readFileSync(resolve(directory, 'index.csr.html'), 'utf8');
    const script = html.match(/<script[^>]+src="([^"]+)"/g)?.map(x => x.match(/src="([^"]+)"/)[1]).find(x => /(?:main|chunk)-/.test(x));
    assert.ok(script, 'Expected main/chunk script in index.csr.html');
    assert.ok(script.startsWith('/app/'), 'Expected deployUrl /app/ prefix on script: ' + script);
    const response = await fetch(new URL(script, origin));
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /javascript/);
    assert.match(response.headers.get('cache-control'), /immutable/);
    assert.equal(response.headers.get('content-encoding'), 'gzip');
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
