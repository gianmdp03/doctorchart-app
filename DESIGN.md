---
name: DoctorChart
description: "Sistema visual «Precisión Clínica» unificado con DoctorChart Landing para el trabajo clínico diario y la agenda."
colors:
  dc-brand: "#08767b"
  dc-brand-hover: "#066368"
  dc-brand-soft: "#e3f4f0"
  dc-brand-ink: "#076368"
  dc-cta-bg: "#103e42"
  dc-cta-bg-hover: "#0c2f32"
  dc-cta-ink: "#f6faf8"
  dc-contrast-bg: "#0c2b2f"
  dc-contrast-surface: "#12383d"
  dc-contrast-ink: "#f4faf8"
  dc-contrast-muted: "#b9d3d0"
  dc-contrast-accent: "#c8efd9"
  dc-tonal-btn: "#e7f0ee"
  dc-tonal-btn-hover: "#dbe7e5"
  dc-tonal-field: "#eaf2f1"
  dc-tonal-field-hover: "#e1ecea"
  dc-blue: "#1f56c5"
  dc-blue-soft: "#eaf0ff"
  dc-canvas: "#f4f8f7"
  dc-paper: "#ffffff"
  dc-subtle: "#eef4f3"
  dc-raised: "#e4eeec"
  dc-text: "#0f262a"
  dc-text-secondary: "#465f63"
  dc-text-muted: "#5c7579"
  dc-line: "#d8e5e3"
  dc-control-line: "#9ab0ae"
  dc-danger: "#b83333"
  dc-danger-soft: "#fdeeee"
  dc-positive: "#16744d"
  dc-positive-soft: "#e6f5ed"
  dc-caution: "#8a5a0f"
  dc-caution-soft: "#fdf3de"
  dc-violet: "#6b4fa1"
  dc-violet-soft: "#f0ecfa"
  dc-pink: "#a63f6c"
  dc-pink-soft: "#fbeef4"
  dc-on-brand: "#ffffff"
  dc-scrim: "rgb(7 19 22 / 50%)"
  dc-brand-dark: "#79d5cd"
  dc-brand-hover-dark: "#9be3dc"
  dc-brand-soft-dark: "#13363a"
  dc-brand-ink-dark: "#96e2da"
  dc-cta-bg-dark: "#c8efd9"
  dc-cta-bg-hover-dark: "#b2e7c9"
  dc-cta-ink-dark: "#082326"
  dc-contrast-bg-dark: "#0b2428"
  dc-contrast-surface-dark: "#12353b"
  dc-tonal-btn-dark: "#163037"
  dc-tonal-btn-hover-dark: "#1e3e46"
  dc-tonal-field-dark: "#122930"
  dc-tonal-field-hover-dark: "#18353d"
  dc-blue-dark: "#9ec0ff"
  dc-blue-soft-dark: "#192f4a"
  dc-canvas-dark: "#071316"
  dc-paper-dark: "#0d1f24"
  dc-subtle-dark: "#132a30"
  dc-raised-dark: "#18343c"
  dc-text-dark: "#edf5f4"
  dc-text-secondary-dark: "#b4cccb"
  dc-text-muted-dark: "#8ba7a7"
  dc-line-dark: "#1e3a42"
  dc-control-line-dark: "#476973"
  dc-danger-dark: "#ffadb7"
  dc-danger-soft-dark: "#3b1e25"
  dc-positive-dark: "#8ee0b5"
  dc-positive-soft-dark: "#14352a"
  dc-caution-dark: "#f2ce85"
  dc-caution-soft-dark: "#382b16"
  dc-violet-dark: "#d0b9f6"
  dc-violet-soft-dark: "#2b243d"
  dc-pink-dark: "#f2b3ce"
  dc-pink-soft-dark: "#3d2534"
  dc-on-brand-dark: "#082326"
  dc-scrim-dark: "rgb(3 10 12 / 72%)"
typography:
  display:
    fontFamily: "'Google Sans', sans-serif"
    fontSize: "2.25rem"
    fontWeight: 700
    lineHeight: 1.12
    letterSpacing: "-.032em"
  headline:
    fontFamily: "'Google Sans', sans-serif"
    fontSize: "1.75rem"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-.028em"
  title:
    fontFamily: "'Google Sans', sans-serif"
    fontSize: "1rem"
    fontWeight: 650
    lineHeight: 1.45
  body:
    fontFamily: "'Google Sans', sans-serif"
    fontSize: ".9375rem"
    lineHeight: 1.55
  label:
    fontFamily: "'Google Sans', sans-serif"
    fontSize: ".8125rem"
    fontWeight: 600
    lineHeight: 1.45
rounded:
  dc-radius-sm: "8px"
  dc-radius-control: "11px"
  dc-radius-card: "16px"
  dc-radius-xl: "18px"
  dc-radius-pill: "999px"
spacing:
  dc-space-1: ".25rem"
  dc-space-2: ".5rem"
  dc-space-3: ".75rem"
  dc-space-4: "1rem"
  dc-space-5: "1.25rem"
  dc-space-6: "1.5rem"
  dc-space-8: "2rem"
  dc-space-10: "2.5rem"
components:
  button-primary:
    backgroundColor: "{colors.dc-cta-bg}"
    textColor: "{colors.dc-cta-ink}"
    rounded: "{rounded.dc-radius-pill}"
    padding: ".625rem 1.125rem"
    height: "44px"
  button-primary-hover:
    backgroundColor: "{colors.dc-cta-bg-hover}"
  button-secondary:
    backgroundColor: "{colors.dc-tonal-btn}"
    textColor: "{colors.dc-text}"
    rounded: "{rounded.dc-radius-pill}"
    padding: ".625rem 1rem"
    height: "44px"
  button-quiet:
    backgroundColor: "transparent"
    textColor: "{colors.dc-brand-ink}"
    rounded: "{rounded.dc-radius-pill}"
    padding: ".625rem 1rem"
    height: "44px"
  clinical-field:
    backgroundColor: "{colors.dc-tonal-field}"
    textColor: "{colors.dc-text}"
    rounded: "{rounded.dc-radius-control}"
    padding: "11px 13px"
  navigation-active:
    backgroundColor: "{colors.dc-brand-soft}"
    textColor: "{colors.dc-brand-ink}"
    rounded: "{rounded.dc-radius-control}"
    padding: "10px 12px"
  status-chip:
    backgroundColor: "{colors.dc-raised}"
    textColor: "{colors.dc-text}"
    rounded: "{rounded.dc-radius-pill}"
    padding: "4px 10px"
  panel:
    backgroundColor: "{colors.dc-paper}"
    textColor: "{colors.dc-text}"
    rounded: "{rounded.dc-radius-card}"
    padding: "{spacing.dc-space-6}"
---

# Design System: DoctorChart («Precisión Clínica»)

## Overview

**Creative North Star: "Precisión Clínica"**

Identidad unificada entre `doctorchart-landing` y `doctorchart-app`: superficies minerales limpias en claro (`#f4f8f7` / `#ffffff`) y turno nocturno petrol profundo en oscuro (`#071316` / `#0d1f24`), bandas arquitectónicas de contraste (`#0c2b2f` / `#0b2428`) en encabezados de contexto clínico (panel de inicio, cabecera de paciente, paneles de acceso y ayuda), controles tonales sin bordes wireframe (`--dc-tonal-btn`, `--dc-tonal-field`) y tipografía geométrica autoalojada **`Google Sans`**.

**Key Characteristics:**

- Misma familia visual y marca oficial SVG (`public/brand/`) que DoctorChart Landing, adaptada a alta densidad de trabajo clínico diario.
- CTA primario en petrol profundo (`#103e42`) en modo claro y menta luminosa (`#c8efd9`) sobre tinta oscura (`#082326`) en modo oscuro, garantizando contraste WCAG AAA.
- Controles secundarios e inputs tonales sin bordes ruidosos; foco nítido mediante `--dc-focus-ring`.
- Escala tipográfica en `rem` compatible con el ajuste de tamaño de letra (`Normal` / `Grande` / `Muy grande`) y cifras tabulares en métricas, horarios y tablas.

## Colors

Los tokens `dc-*` del frontmatter corresponden a `src/design-tokens.css`; sus pares `*-dark` registran las sustituciones de `:root.dark`, no una paleta adicional.

### Primary

Teal para acciones principales, selección y resultados de fórmulas; la variante suave y su tinta sostienen navegación activa y resúmenes.

### Secondary

Azul para foco y estados informativos. Verde, ámbar y rojo distinguen éxito, advertencia y error; violetas y rosas permanecen como acentos semánticos del código. El texto del estado acompaña al color.

### Neutral

Canvas gris azulado, papel, superficie sutil y superficie elevada ordenan los planos. Texto principal, secundario y atenuado distinguen jerarquía; el borde del control tiene más contraste que el divisor de tarjeta.

## Typography

Google Sans autoalojada en `public/fonts`, con fallback sans-serif, para títulos, cuerpo, datos y controles. La base del documento permite tamaños de raíz de 16, 18 y 20 px; las medidas en rem acompañan ese ajuste.

La jerarquía del frontmatter registra el título del directorio público, el título de página compartido, categorías clínicas, cuerpo global y etiquetas clínicas. Los títulos operativos bajan a 1.5rem en móvil; el directorio baja a 2rem. Las descripciones compartidas se limitan a 72ch. Horas, tablas y cifras operativas usan números tabulares.

## Layout

Shell flex con barra lateral de 240px, reducible a 76px, y contenido de ancho máximo 1560px. Hasta 1024px, y hasta 1200px con puntero táctil principal, la navegación pasa arriba con un botón Menú y el selector de especialidad visible. En tablet comparten una fila. Escape cierra el menú y devuelve el foco al botón. El directorio dispone las fichas en columnas según el espacio disponible y permite abrir los datos de cada paciente.

Agenda: franja de siete días y dos zonas para reservas y disponibilidad/detalle; las zonas se apilan bajo 1120px. Bajo 768px los días conservan un ancho mínimo de 82px y desplazamiento horizontal. Reservas públicas: contenedor de 1240px, pasos y resumen de selección; una columna bajo 760px. Formularios clínicos: dos columnas, campos anchos a todo el grid y una columna bajo 600px. Wizard: contenedor de 1200px, rail de 224px y edición; el rail pasa a tira horizontal bajo 900px.

## Elevation & Depth

Bordes y fondos tonales separan las superficies de trabajo. Las sombras compartidas distinguen elevación baja, paneles y overlays; menús de perfil y portales de fecha/selección usan la sombra overlay. Sus valores y variantes oscuras están en el sidecar.

## Shapes

Controles y tarjetas usan los radios del frontmatter; pills para contadores y estados, círculos para avatares e indicadores de paso. Los controles compartidos tienen altura mínima de 44px; algunos campos públicos usan 46px y áreas de texto clínicas 108px. Bordes de 1px, con foco azul de 2px y separación de 2–3px según componente.

## Components

- **Buttons:** primario sólido teal con texto de contraste y hover compartido; secundario de papel con borde; quiet transparente con tinta teal. Deshabilitado reduce opacidad y cambia el cursor. Transiciones compartidas de 160ms; reduced motion las elimina donde está implementado.
- **Chips / estados:** etiquetas compactas de lectura con fondo tonal; éxito, advertencia y error mantienen texto explícito.
- **Cards / containers:** papel, borde sutil y padding habitual de 24px, reducido a 16px en paneles móviles; las superficies clínicas de solo lectura agrupan categorías.
- **Inputs / fields:** etiqueta visible, borde de control, papel y radio compartido; hover teal, foco azul, error rojo con mensaje. Se conservan unidades, hints, resultados de fórmulas y valores vacíos.
- **Navigation:** selección suave teal con tinta teal y mayor peso; hover sutil. Las rutas y opciones dependen del contexto y los permisos existentes. Skip link para acceso al contenido.
- **Agenda / reserva / wizard:** selección explícita de día y horario, resumen de turno y progreso con etiquetas; el paso activo y el completado conservan señales diferenciadas. Los selectores compartidos mantienen el formato argentino.

## Do's and Don'ts

### Do:

- **Do** conservar logotipos, etiquetas en español y fechas dd/MM/aaaa mediante los selectores compartidos.
- **Do** mantener visibles especialidad, profesional, consultorio y modalidad cuando el flujo los requiere.
- **Do** usar tokens compartidos para ambos temas, foco y estados semánticos con texto.
- **Do** conservar navegación, permisos, campos, unidades, fórmulas, validaciones, borradores y flags.

### Don't:

- **Don't** introducir profesionales, fotos, opiniones, precios ni garantías que el API no proporciona.
- **Don't** sustituir la navegación móvil por iconos sin nombre ni ocultar el selector de especialidad.
- **Don't** activar asistente o calculadoras ni reinterpretar tablas o datos por motivos visuales.
