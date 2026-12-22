# UI conventions

- Las rutas y anclas de la web se escriben en inglés; la interfaz sigue en español.
  Las rutas anteriores en español son solo redirecciones de compatibilidad.
  Actualizar juntos router, enlaces, guards, hosting y headers noindex. Conservar
  contratos de API.

- All date inputs and date selectors must use the shared `app-date-picker` Angular Material component. Do not add native HTML `<input type="date">` controls.
- Dates displayed or entered by users use Argentine format `dd/MM/aaaa`. Convert to the ISO format `YYYY-MM-DD` only at the application/data boundary.

# Feature Flags y Módulos Temporales

## Operación del VPS compartido

Antes de preparar comandos o cambios para el VPS, leer
[docs/vps-operations.md](docs/vps-operations.md). Contiene el mapa de servicios,
rutas reales, uso de .env.production, construcción por servicio, comprobaciones
posteriores y reinicialización acotada de bases cuando el propietario la autoriza.
Leer esta guía no autoriza commits, pushes, despliegues ni wipes. Preservar las
políticas de esquema y los cambios locales de este repositorio.

## Formularios obligatorios: Signal Forms (sin excepción)

- **Todos los formularios que se creen o modifiquen en este repositorio, sin excepción, deben implementarse con Signal Forms (`@angular/forms/signals`).**
- No usar `ReactiveFormsModule` (`FormGroup`, `FormControl`, `FormBuilder`, `FormArray`) ni `FormsModule` (`ngModel`) en formularios nuevos o editados.
- **No inventar ni alucinar la API de Signal Forms.** Antes de implementar o modificar cualquier formulario, consultar obligatoriamente la documentación real ya disponible:
  1. **Skill `angular-developer`**: [`.agents/skills/angular-developer/SKILL.md`](.agents/skills/angular-developer/SKILL.md) y su guía completa [`.agents/skills/angular-developer/references/signal-forms.md`](.agents/skills/angular-developer/references/signal-forms.md).
  2. **Context7**: usar el MCP de Context7 (`resolve-library-id` + `query-docs` para Angular) para confirmar firmas, validadores y patrones exactos de `@angular/forms/signals` en la versión instalada del proyecto.

## Uso coordinado de skills (`.agents/skills`)

Las reglas de este `AGENTS.md` (Angular 22+
standalone/signals, Signal Forms `@angular/forms/signals`, `app-date-picker`
de Angular Material obligatorio, formato `dd/MM/aaaa` y feature flags) tienen
prioridad absoluta sobre cualquier skill. Usar las 3 skills en equipo sin
superponerlas:

1. **`ui-ux-pro-max`** — *Criterio visual, estilo, UX y gráficos*: úsala
   activamente al diseñar pantallas, jerarquía visual, formularios,
   accesibilidad (WCAG), áreas táctiles y visualización de datos (`chart.js` /
   `d3`), respetando Angular Material y las convenciones locales.
2. **`angular-design-excellence`** — *Estructura Angular y flujos clínicos*:
   úsala junto con `ui-ux-pro-max` para implementar en Angular 22 (standalone,
   signals, Signal Forms `@angular/forms/signals`, Angular Material, primitivas
   propias y Tailwind v4) cuidando estados reales, móvil y los módulos clínicos
   existentes. No reintroducir Spartan UI.
3. **`impeccable`** — *Auditoría, pulido y verificación visual*: úsala para
   auditar (`critique`, `audit`), pulir (`polish`, `harden`, `clarify`, `adapt`,
   `optimize`) y verificar capturas en claro/oscuro y móvil sin alterar
   componentes clínicos protegidos.

## Principios permanentes de diseño clínico, continuidad y calidad («Precisión Clínica»)

Todo cambio visual o de interfaz en `doctorchart-app` debe cumplir sin excepción las directivas siguientes:

1. **Transformación visual con continuidad funcional absoluta:** preservar íntegramente flujos clínicos, ubicación relativa de acciones habituales, rutas (`/app/*`, `/pricing` y redirecciones heredadas), terminología médica, campos, unidades, atajos de teclado, validaciones, permisos por rol (médicos, administradores y secretarias), generación de PDFs, contratos de API y compatibilidad con `DemoChart`. No incorporar pasos adicionales ni ocultar acciones clínicas frecuentes por motivos estéticos.
2. **Identidad unificada con DoctorChart Landing («Precisión Clínica»):** utilizar exclusivamente los tokens de `src/design-tokens.css` — superficies minerales limpias (`#f4f8f7` / `#ffffff` / `#eaf2f1` en claro; `#071316` / `#0d1f24` / `#132a30` en oscuro), bandas arquitectónicas de contraste en petrol profundo (`--dc-contrast-bg` `#0c2b2f` / `#0b2428`), CTA principal (`--dc-cta-bg`: petrol `#103e42` en claro, menta luminosa `#c8efd9` en oscuro), acento clínico teal (`--dc-brand`), controles tonales sin bordes wireframe (`--dc-tonal-btn`, `--dc-tonal-field`), logotipos SVG oficiales en `public/brand/` con intercambio `.dc-img-light`/`.dc-img-dark`, y tipografía geométrica autoalojada **`Google Sans`**. Prohibido reintroducir tipografías serif decorativas, bordes laterales decorativos de un solo lado (`inset 3px 0`), cajas con gradientes radiales en encabezados o colores hardcodeados fuera de tokens.
3. **Densidad clínica y fatiga visual cero:** priorizar lectura rápida de historias clínicas, tablas, agenda y formularios largos con números tabulares (`font-variant-numeric: tabular-nums`), contraste WCAG AA/AAA en temas claro y oscuro y controles táctiles de al menos `44 × 44 px` (entradas de `16 px` mínimo en móvil).
4. **Responsive real y accesibilidad:** verificar desde `320 px` hasta escritorio (`320, 360, 375, 390, 430, 768, 1024, 1440 px`) sin aplicar `overflow-x: hidden` sobre `html` o `body`; corregir la causa real de cualquier desbordamiento. Mantener `:focus-visible` nítido, navegación completa por teclado y respeto estricto de `prefers-reduced-motion: reduce`.
5. **Rendimiento y honestidad técnica:** priorizar CSS nativo sobre sobrecarga de JS, evitar degradaciones de bundle, verificar cambios relevantes en navegador real (claro/oscuro y móvil) usando exclusivamente datos sintéticos (`DemoChart` o entornos de prueba) y reportar únicamente pruebas efectivamente ejecutadas. No realizar commits, pushes, merges a `main` ni despliegues sin autorización explícita.
