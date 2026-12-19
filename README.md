# DoctorChart App

![Angular](https://img.shields.io/badge/Angular-22-DD0031?style=flat-square&logo=angular&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-6.0-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Angular Material](https://img.shields.io/badge/Angular_Material-22-3F51B5?style=flat-square&logo=angular&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4.1-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)
![D3](https://img.shields.io/badge/Charts-D3.js-F9A03C?style=flat-square&logo=d3dotjs&logoColor=white)

> **Angular 22 frontend** for **DoctorChart** — specialty-aware electronic health records (EHR), clinical encounters, pediatric WHO growth charts, prescriptions, private medical studies, and clinic workflows.
>
> *Renamed from `doctorchart-frontend` to `doctorchart-app` to reflect its role as the main clinical web application.*

## Overview

DoctorChart App is a standalone Angular 22 web application designed for medical practices across multiple specialties. It uses **Signals**, **Signal Forms** (`@angular/forms/signals`), **Angular Material** (including the shared `app-date-picker` using `dd/MM/yyyy` Argentine date format), **D3** for WHO growth curves, and **Tailwind CSS v4**.

- **Public site:** [doctorchart.bycode.com.ar](https://doctorchart.bycode.com.ar)
- **Backend:** [`doctorchart-backend`](https://github.com/gianmdp03/doctorchart-backend) (Go 1.27 + PostgreSQL RLS)
- **UI language:** Spanish (routes and anchors in English)

## Key Features

- **Specialty-Aware EHR:** Separate clinical records and workflows per specialty context.
- **Patients & Encounters:** Structured medical history, first-visit safeguards, prescriptions, and clinical PDF documents.
- **WHO Pediatric Growth Charts:** 20 LMS-backed SVG growth curves rendered with `d3-scale` and `d3-shape`.
- **Private Medical Studies:** Secure upload and download flows backed by private object storage and explicit image processing.
- **Scheduling & Secretaries:** Clinic calendars, availability setup, booking publication, and staff calendar views *(being extracted into a standalone appointments module)*.
- **Timezone Safety:** Displays instants in the device timezone while preserving document emission timezones.
- **Demo Build Support:** Dedicated `serve-demo` / `build-demo` Angular configurations.

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| Framework | Angular 22 (Standalone Components, Signals, Signal Forms) |
| UI Components | Angular Material 22 + Tailwind CSS 4 + Lucide (`@ng-icons/lucide`) |
| Data Visualization | D3 (`d3-scale`, `d3-shape`) |
| Auth & Phone Input | Supabase JS + `@intl-tel-input/angular` |
| Testing | Vitest + Playwright visual/SEO/static/config checks |

## Getting Started

Requires **Node.js 24**. Configure public values in `src/environments/environment.base.ts` (never place service keys, database credentials, or AI secrets in the frontend).

```bash
npm ci
npm start          # Starts local dev server on http://localhost:4202
```

## Scripts & Verification

```bash
npm test -- --watch=false   # Unit tests
npm run build               # Production static build
npm run build:demo          # Demo build configuration
npm run test:growth:visual  # Visual checks for growth charts
npm run test:seo            # SEO validation
npm run test:static         # Static bundle smoke tests
npm run test:config         # Production config checks
npm run preview             # Preview built bundle locally
```

## Conventions

- All date inputs use the shared `app-date-picker` Angular Material component (no native `<input type="date">`).
- Dates display and accept `dd/MM/yyyy`; ISO `YYYY-MM-DD` conversion occurs strictly at the data boundary.
- Routes are written in English; legacy Spanish paths remain as compatibility redirects.

## Related Public Repositories

- [`doctorchart-backend`](https://github.com/gianmdp03/doctorchart-backend) — Go 1.27 EHR backend with PostgreSQL RLS
