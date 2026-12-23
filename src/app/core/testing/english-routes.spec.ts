import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Route, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { routes } from '../../app.routes';

@Component({ standalone: true, template: '<p>Route destination</p>' })
class Destination {}

function mapStubRoutes(list: Route[]): Route[] {
  return list
    .filter(route => route.path !== '**')
    .map(route => {
      if (route.redirectTo) return route;
      if (route.children) {
        return { path: route.path, pathMatch: route.pathMatch, children: mapStubRoutes(route.children) };
      }
      return { path: route.path, component: Destination, pathMatch: route.pathMatch };
    });
}

describe('English canonical application routes', () => {
  afterEach(() => TestBed.resetTestingModule());
  it('retains old bookmarks and query parameters while resolving English URLs', async () => {
    TestBed.configureTestingModule({ providers: [provideRouter(mapStubRoutes(routes))] });
    const harness = await RouterTestingHarness.create();
    const router = TestBed.inject(Router);

    await harness.navigateByUrl('/');
    expect(router.url).toBe('/app/dashboard');

    const appRoute = routes.find(route => route.path === 'app');
    const appAliases = (appRoute?.children ?? []).filter(
      route => typeof route.redirectTo === 'string' && route.path !== '',
    );
    expect(appAliases.length).toBeGreaterThan(0);

    for (const alias of appAliases) {
      const old = '/app/' + alias.path!.replaceAll(':id', '42');
      const target = (alias.redirectTo as string).replaceAll(':id', '42');
      const canonical = target.startsWith('/') ? target : '/app/' + target;
      await harness.navigateByUrl(old + '?source=bookmark#details');
      expect(router.url).toBe(canonical + '?source=bookmark#details');
      await harness.navigateByUrl(canonical + '?source=direct');
      expect(router.url).toBe(canonical + '?source=direct');
    }
  });
  it('keeps application pages behind their existing guards', () => {
    for (const route of routes.filter(route => route.loadComponent && route.path !== '**')) {
      if (['', 'professionals', 'login', 'register', 'register/confirmed', 'pricing', 'forgot-password', 'reset-password', 'email-change-success', 'terms', 'privacy', 'withdrawal'].includes(route.path!)) continue;
      expect(route.canActivate?.length ?? 0, route.path).toBeGreaterThan(0);
      expect(route.path).not.toMatch(/pacientes|consultas|perfil|asistente|sin-plan|especialidades|calculadoras|ficha|vacunacion|editar|nuevo/);
    }
  });
});
