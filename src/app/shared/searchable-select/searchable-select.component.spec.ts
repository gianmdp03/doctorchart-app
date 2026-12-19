import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormField, form } from '@angular/forms/signals';
import { OverlayContainer } from '@angular/cdk/overlay';
import {
  SearchableSelectComponent,
  SearchableSelectOption,
  normalizeSearchText,
} from './searchable-select.component';

const CITIES: readonly SearchableSelectOption[] = [
  { value: 'Buenos Aires', label: 'Buenos Aires' },
  { value: 'Córdoba', label: 'Córdoba' },
  { value: 'La Matanza', label: 'La Matanza' },
  { value: 'Maipú', label: 'Maipú' },
  { value: 'Mar del Plata', label: 'Mar del Plata' },
  { value: 'Lomas de Zamora', label: 'Lomas de Zamora' },
  { value: 'San Nicolás', label: 'San Nicolás' },
];

@Component({
  imports: [FormField, SearchableSelectComponent],
  template: `
    <app-searchable-select
      inputId="test-city"
      [options]="options()"
      [formField]="cityForm.city"
      emptyOptionLabel="Todas las localidades"
      searchPlaceholder="Buscar localidad…"
    />
  `,
})
class SignalFormHostComponent {
  readonly options = signal<readonly SearchableSelectOption[]>(CITIES);
  readonly model = signal<{ city: string | null }>({ city: '' });
  readonly cityForm = form(this.model);
}

@Component({
  imports: [SearchableSelectComponent],
  template: `
    <app-searchable-select
      [options]="options"
      [emptyValue]="null"
      emptyOptionLabel="Seleccionar"
      [value]="value()"
      (valueChange)="value.set($event)"
    />
  `,
})
class DirectModelHostComponent {
  readonly options = CITIES;
  readonly value = signal<string | null>(null);
}

describe('SearchableSelectComponent', () => {
  let overlayContainer: OverlayContainer;

  beforeEach(async () => {
    Element.prototype.scrollIntoView = vi.fn();
    await TestBed.configureTestingModule({
      imports: [SignalFormHostComponent, DirectModelHostComponent],
    }).compileComponents();
    overlayContainer = TestBed.inject(OverlayContainer);
  });

  afterEach(() => {
    overlayContainer.ngOnDestroy();
  });

  it('normalizes accents and case for Spanish search terms', () => {
    expect(normalizeSearchText('  Córdoba  ')).toBe('cordoba');
    expect(normalizeSearchText('San Nicolás')).toBe('san nicolas');
  });

  it('filters options accent-insensitively and ranks prefix matches first', () => {
    const fixture = TestBed.createComponent(SignalFormHostComponent);
    fixture.detectChanges();

    const trigger = fixture.nativeElement.querySelector('#test-city') as HTMLButtonElement;
    trigger.click();
    fixture.detectChanges();

    const overlayEl = overlayContainer.getContainerElement();
    const searchInput = overlayEl.querySelector('.dc-ss-search-input') as HTMLInputElement;
    expect(searchInput).toBeTruthy();

    searchInput.value = 'ma';
    searchInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    const labels = Array.from(overlayEl.querySelectorAll('.dc-ss-option-label')).map(el =>
      el.textContent?.trim(),
    );
    expect(labels).toEqual(['Maipú', 'Mar del Plata', 'La Matanza', 'Lomas de Zamora']);

    searchInput.value = 'cordoba';
    searchInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    const cordobaLabels = Array.from(overlayEl.querySelectorAll('.dc-ss-option-label')).map(el =>
      el.textContent?.trim(),
    );
    expect(cordobaLabels).toEqual(['Córdoba']);
  });

  it('commits only valid options and never free text when closing', () => {
    const fixture = TestBed.createComponent(SignalFormHostComponent);
    fixture.componentInstance.model.set({ city: 'Córdoba' });
    fixture.detectChanges();

    const trigger = fixture.nativeElement.querySelector('#test-city') as HTMLButtonElement;
    trigger.click();
    fixture.detectChanges();

    const overlayEl = overlayContainer.getContainerElement();
    const searchInput = overlayEl.querySelector('.dc-ss-search-input') as HTMLInputElement;
    searchInput.value = 'ciudad inexistente';
    searchInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    expect(overlayEl.querySelector('.dc-ss-empty')?.textContent).toContain('No se encontraron coincidencias');

    searchInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    fixture.detectChanges();
    expect(fixture.componentInstance.model().city).toBe('Córdoba');

    searchInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    expect(fixture.componentInstance.model().city).toBe('Córdoba');
    expect(trigger.textContent).toContain('Córdoba');
  });

  it('selects filtered option via keyboard Enter and updates Signal Form', () => {
    const fixture = TestBed.createComponent(SignalFormHostComponent);
    fixture.detectChanges();

    const trigger = fixture.nativeElement.querySelector('#test-city') as HTMLButtonElement;
    trigger.click();
    fixture.detectChanges();

    const overlayEl = overlayContainer.getContainerElement();
    const searchInput = overlayEl.querySelector('.dc-ss-search-input') as HTMLInputElement;
    searchInput.value = 'mar plata';
    searchInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    searchInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    fixture.detectChanges();

    expect(fixture.componentInstance.model().city).toBe('Mar del Plata');
    expect(trigger.textContent).toContain('Mar del Plata');
  });

  it('supports direct model binding with null emptyValue', async () => {
    const fixture = TestBed.createComponent(DirectModelHostComponent);
    fixture.detectChanges();
    await fixture.whenStable();

    const trigger = fixture.nativeElement.querySelector('.dc-ss-trigger') as HTMLButtonElement;
    expect(trigger.textContent).toContain('Seleccionar');

    trigger.click();
    fixture.detectChanges();

    const overlayEl = overlayContainer.getContainerElement();
    const options = Array.from(overlayEl.querySelectorAll('.dc-ss-option')) as HTMLButtonElement[];
    const maipu = options.find(btn => btn.textContent?.includes('Maipú'));
    maipu?.click();
    fixture.detectChanges();

    expect(fixture.componentInstance.value()).toBe('Maipú');

    trigger.click();
    fixture.detectChanges();
    const emptyOpt = overlayEl.querySelector('.dc-ss-option.is-empty-option') as HTMLButtonElement;
    emptyOpt.click();
    fixture.detectChanges();

    expect(fixture.componentInstance.value()).toBeNull();
  });

  it('caps large option lists initially and reveals all on demand', () => {
    const fixture = TestBed.createComponent(SignalFormHostComponent);
    const large: SearchableSelectOption[] = Array.from({ length: 500 }, (_, i) => ({
      value: `city-${i}`,
      label: `Localidad ${i}`,
    }));
    fixture.componentInstance.options.set(large);
    fixture.detectChanges();

    const trigger = fixture.nativeElement.querySelector('#test-city') as HTMLButtonElement;
    trigger.click();
    fixture.detectChanges();

    const overlayEl = overlayContainer.getContainerElement();
    expect(overlayEl.querySelectorAll('.dc-ss-option').length).toBe(150);
    const showAllBtn = overlayEl.querySelector('.dc-ss-show-all') as HTMLButtonElement;
    expect(showAllBtn).toBeTruthy();

    showAllBtn.click();
    fixture.detectChanges();
    expect(overlayEl.querySelectorAll('.dc-ss-option').length).toBe(501); // 500 + emptyOptionLabel
  });
});
