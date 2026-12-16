import { clinicalContextInterceptor } from './core/interceptors/clinical-context.interceptor';
import { timeZoneInterceptor } from './core/interceptors/time-zone.interceptor';
import { SeoService } from './core/services/seo.service';
import { ApplicationConfig, inject, provideAppInitializer, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter, withNavigationErrorHandler, withPreloading, RouteReuseStrategy } from '@angular/router';
import { ClinicalReuseStrategy } from './core/routing/clinical-reuse.strategy';
import { handleChunkNavigationError, registerChunkRetryReset } from './core/routing/chunk-error-recovery';
import { routes } from './app.routes';
import { provideClientHydration, withNoIncrementalHydration } from '@angular/platform-browser';
import { provideAnimationsAsync } from '@angular/platform-browser/animations/async';
import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import { provideIcons } from '@ng-icons/core';
import {
  lucideLayoutDashboard,
  lucideUsers,
  lucideCalendarDays,
  lucideSliders,
  lucideSlidersHorizontal,
  lucideChevronLeft,
  lucideChevronRight,
  lucideSearch,
  lucideUser,
  lucideLogOut,
  lucideExternalLink,
  lucideX,
  lucideType,
} from '@ng-icons/lucide';
import { authInterceptor } from './core/interceptors/auth.interceptor';
import { SelectivePreloadingStrategy } from './core/strategies/selective-preloading.strategy';
import { interactionInterceptor } from './core/interceptors/interaction.interceptor';
import { planExpiryInterceptor } from './core/interceptors/plan-expiry.interceptor';
import { serverClockInterceptor } from './core/interceptors/server-clock.interceptor';

export const appConfig: ApplicationConfig = {
  providers: [
    {provide:RouteReuseStrategy,useClass:ClinicalReuseStrategy},
    provideBrowserGlobalErrorListeners(),
    provideAppInitializer(() => inject(SeoService).start()),
    provideAppInitializer(() => registerChunkRetryReset()),
    provideRouter(
      routes,
      withPreloading(SelectivePreloadingStrategy),
      withNavigationErrorHandler(handleChunkNavigationError),
    ),
    provideClientHydration(withNoIncrementalHydration()),
    provideAnimationsAsync(),
    provideHttpClient(withFetch(), withInterceptors([serverClockInterceptor, interactionInterceptor, planExpiryInterceptor, clinicalContextInterceptor, authInterceptor, timeZoneInterceptor])),
    provideIcons({
      lucideLayoutDashboard,
      lucideUsers,
      lucideCalendarDays,
      lucideSliders,
      lucideSlidersHorizontal,
      lucideChevronLeft,
      lucideChevronRight,
      lucideSearch,
      lucideUser,
      lucideLogOut,
      lucideExternalLink,
      lucideX,
      lucideType,
    }),
  ],
};
