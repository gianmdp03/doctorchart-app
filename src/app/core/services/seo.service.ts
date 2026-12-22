import { DOCUMENT } from '@angular/common';
import { DestroyRef, Injectable, inject } from '@angular/core';
import { Meta } from '@angular/platform-browser';
import { NavigationEnd, Router } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { filter } from 'rxjs';

@Injectable({ providedIn: 'root' })
export class SeoService {
  private readonly document = inject(DOCUMENT);
  private readonly router = inject(Router);
  private readonly meta = inject(Meta);
  private readonly destroyRef = inject(DestroyRef);
  private started = false;

  start(): void {
    if (this.started) return;
    this.started = true;
    this.router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(event => this.update(event.urlAfterRedirects));
  }

  private update(url: string): void {
    const pathname = url.split(/[?#]/)[0].replace(/\/$/, '') || '/';
    const strictPrivate =
      pathname === '/app/account/backup' ||
      pathname === '/app/account/plan' ||
      pathname.startsWith('/app/staff') ||
      pathname.startsWith('/app/signatures') ||
      pathname === '/app/clinics/google-callback' ||
      pathname === '/clinics/google-callback';
    this.meta.updateTag({ name: 'robots', content: strictPrivate ? 'noindex, nofollow' : 'noindex, follow' });
    for (const property of ['og:title', 'og:description', 'og:type', 'og:site_name', 'og:locale', 'og:url', 'og:image', 'og:image:width', 'og:image:height', 'og:image:alt']) {
      this.meta.removeTag('property="' + property + '"');
    }
    for (const name of ['twitter:card', 'twitter:title', 'twitter:description', 'twitter:image', 'twitter:image:alt']) {
      this.meta.removeTag('name="' + name + '"');
    }
    this.meta.removeTag('name="description"');
    this.document.head.querySelector('link[rel="canonical"]')?.remove();
    this.document.getElementById('public-page-schema')?.remove();
  }
}
