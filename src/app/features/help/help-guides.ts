export interface HelpStepAction {
  path: string;
  label: string;
  external?: boolean;
}

export interface HelpStep {
  id: string;
  title: string;
  instructions: string[];
  tip?: string;
  figure?: { file: string; width: number; height: number; description: string };
  action?: HelpStepAction;
  staffAction?: HelpStepAction;
}

export interface HelpGuide {
  id: string;
  title: string;
  description: string;
  icon: string;
  cover: string;
  steps: HelpStep[];
}

export const HELP_GUIDES: HelpGuide[] = [
  {
    id: 'appointments',
    title: 'Turnos y reservas online',
    icon: 'lucideCalendarClock',
    cover: 'turnos-calendar-overview',
    description: 'Configurá consultorios y teleconsultas con Google Meet, armá horarios, publicá reservas y gestioná tu agenda.',
    steps: [
      {
        id: 'choose-specialty',
        title: 'Elegí la especialidad y abrí Configurar turnos',
        instructions: [
          'En el menú lateral, elegí Especialidad actual para asegurarte de trabajar en la especialidad correcta. Si todavía no la agregaste, entrá en Mis especialidades.',
          'Dentro de Turnos ahora vas a ver tres entradas: Configurar turnos (asistente guiado de 8 pasos), Agenda de turnos (operación diaria) y Panel de turnos (vista de consulta).',
          'Abrí Configurar turnos para iniciar el recorrido paso a paso: modalidades y consultorios, Google Meet, horarios, mapa semanal, reservas online, secretaría y resumen.',
        ],
        tip: 'Teleconsulta con Google Meet, reservas online, agenda de turnos y secretaría están incluidos en los planes Pro e Ilimitado. En Plan Básico se mantiene el uso clínico.',
        figure: {
          file: 'turnos-setup-welcome',
          width: 1280,
          height: 800,
          description: 'Asistente Configurar turnos con el recorrido guiado de 8 pasos y la barra de progreso.',
        },
        action: { path: '/app/scheduling/setup', label: 'Abrir Configurar turnos' },
      },
      {
        id: 'create-office',
        title: 'Definí modalidades y consultorios presenciales',
        instructions: [
          'En el paso Modalidades y consultorios, marcá Atención presencial y/o Teleconsulta por videollamada según cómo atiendas en esa especialidad.',
          'Elegí agregar consultorio para cargar el nombre de la sede, la provincia, la localidad, la dirección y las especialidades que atendés ahí. Guardá los cambios antes de seguir.',
          'Desde este mismo paso podés editar, desactivar o retirar del cupo un consultorio. Antes de desactivar una sede, revisá los turnos futuros en Agenda de turnos.',
        ],
        tip: 'Las sedes retiradas del cupo quedan guardadas: podés recuperarlas desde el filtro Fuera del cupo, incorporarlas y volver a activarlas.',
        figure: {
          file: 'turnos-setup-modalities',
          width: 1280,
          height: 800,
          description: 'Paso Modalidades y consultorios con las opciones de atención presencial, teleconsulta y el listado de sedes.',
        },
        action: { path: '/app/scheduling/setup', label: 'Configurar modalidades' },
      },
      {
        id: 'google-meet',
        title: 'Activá Teleconsulta y vinculá Google Meet',
        instructions: [
          'En el paso Teleconsulta y Google Meet, vinculá la cuenta de Google con la que vas a organizar las videollamadas pulsando Vincular cuenta de Google.',
          'Una vez conectada, DoctorChart crea un enlace único de Google Meet para cada turno de teleconsulta. Entrá a las consultas con esa misma cuenta para ingresar como organizador.',
          'Si necesitás usar otra cuenta o desconectarla, podés hacerlo desde este paso o desde Mi cuenta usando Cambiar cuenta o Desvincular.',
        ],
        tip: 'Cada especialidad tiene su propio interruptor de Teleconsulta. Al desactivarlo, se conservan los horarios y los turnos ya reservados.',
        figure: {
          file: 'turnos-setup-google-meet',
          width: 1280,
          height: 800,
          description: 'Paso Teleconsulta y Google Meet con la cuenta de Google vinculada y el estado listo para atender.',
        },
      },
      {
        id: 'add-hours',
        title: 'Cargá días, horarios habituales, reglas y excepciones',
        instructions: [
          'En el paso Horarios, elegí la sede o teleconsulta y definí la Duración por turno usando los accesos rápidos o un valor personalizado.',
          'Activá los interruptores de los días que atendés, agregá una o más franjas con + Franja y usá Copiar para replicar un horario en otros días vacíos o específicos.',
          'Si un bloque se superpone con otra agenda, vas a ver el aviso Ocupado en… en la misma fila. Ajustá el tramo antes de pulsar Guardar horarios.',
          'Más abajo podés configurar Reglas de los turnos (Anticipación mínima en minutos y Horizonte máximo en días) y Excepciones y feriados (cerrar días o cargar un horario especial).',
        ],
        figure: {
          file: 'turnos-setup-schedules',
          width: 1280,
          height: 800,
          description: 'Editor Días y horarios habituales con chips de duración, interruptores por día y botón Copiar.',
        },
      },
      {
        id: 'weekly-map',
        title: 'Revisá el Mapa semanal unificado',
        instructions: [
          'En el paso Mapa semanal del asistente —o en Panel de turnos → Mapa semanal— ves juntos los bloques presenciales y de teleconsulta de toda tu semana.',
          'Hacé clic en cualquier bloque del mapa para abrir directamente su horario y ajustarlo.',
        ],
        figure: {
          file: 'turnos-weekly-map',
          width: 1280,
          height: 800,
          description: 'Panel de turnos en la pestaña Mapa semanal mostrando agendas presenciales y teleconsultas unificadas.',
        },
        action: { path: '/app/scheduling/overview', label: 'Abrir Panel de turnos' },
      },
      {
        id: 'publish',
        title: 'Publicá las reservas online y revisá la oferta',
        instructions: [
          'En el paso Reservas online, elegí qué agendas y especialidades querés ofrecer, personalizá el nombre visible y definí preguntas administrativas opcionales como obra social.',
          'Cuando esté todo listo, publicá las reservas para habilitar tu enlace público en turnosmedicos.bycode.com.ar. Podés copiarlo o usar Pausar reservas en cualquier momento sin perder turnos ya tomados.',
          'Para consultar en modo lectura qué pueden reservar tus pacientes, entrá en Panel de turnos → Reservas online.',
        ],
        tip: 'Si una agenda no aparece en la oferta pública, verificá que esté activa, tenga horarios guardados y esté marcada como publicada.',
        figure: {
          file: 'turnos-publication',
          width: 1280,
          height: 800,
          description: 'Panel de turnos en la pestaña Reservas online con el enlace público, el estado y las agendas publicadas.',
        },
        action: { path: '/app/booking-publication', label: 'Ver Reservas online' },
      },
      {
        id: 'book-online',
        title: 'Probá el recorrido de una reserva en TurnosMedicos',
        instructions: [
          'Abrí tu enlace público en turnosmedicos.bycode.com.ar (o buscate desde el directorio público). El paciente elige especialidad, modalidad, sede, fecha y horario libre.',
          'Completa los datos de contacto y, si el turno es para otra persona, indica quién se va a atender. Tras confirmar, recibe el resumen y —si es teleconsulta— su enlace de Google Meet.',
          'Si hacés una reserva de prueba, cancelala después desde tu agenda para liberar el horario.',
        ],
        figure: {
          file: 'turnosmedicos-booking',
          width: 1280,
          height: 800,
          description: 'Portal público TurnosMedicos con la selección de modalidad, fecha, horario y datos del paciente.',
        },
      },
      {
        id: 'patient-portal',
        title: 'Mostrale al paciente cómo gestionar su turno en Mis turnos',
        instructions: [
          'Compartí el enlace a TurnosMedicos. En Mis turnos, la persona ingresa su DNI y el código de 6 dígitos que recibe en el correo de la reserva.',
          'Desde ahí puede ver el detalle (incluido el acceso a Google Meet), reprogramar o cancelar antes de la hora de inicio dejando un motivo administrativo.',
          'Si vos proponés un nuevo horario, el paciente recibe un aviso para confirmar el cambio o elegir otra fecha.',
        ],
        figure: {
          file: 'turnosmedicos-my-bookings',
          width: 1280,
          height: 800,
          description: 'Pantalla Mis turnos en TurnosMedicos para consultar reservas con DNI y código por correo.',
        },
      },
      {
        id: 'manage-booking',
        title: 'Gestioná la Agenda de turnos y buscá por paciente',
        instructions: [
          'En Agenda de turnos, filtrá rápidamente por modalidad (Todas, Presencial o Teleconsulta) y cambiá de día o semana para revisar tu grilla.',
          'Usá el buscador de turnos por paciente para ubicar rápidamente las próximas reservas de una persona, saltar a un turno puntual o cancelar varios turnos en lote si hace falta.',
        ],
        figure: {
          file: 'turnos-calendar-overview',
          width: 1280,
          height: 800,
          description: 'Agenda de turnos con vista de horarios, filtros de modalidad, turnos presenciales, teleconsultas y sobreturno.',
        },
        action: { path: '/app/calendar', label: 'Abrir Agenda de turnos' },
      },
      {
        id: 'booking-detail',
        title: 'Usá el detalle: Google Meet, estados y ficha clínica',
        instructions: [
          'Al abrir un turno confirmado podés marcar llegada (En consultorio), ausencia o atención, además de consultar el Historial de modificaciones.',
          'En los turnos de teleconsulta ves el bloque Videollamada por Google Meet con los botones Unirse a Google Meet, Copiar enlace o Generar enlace de Google Meet si quedó pendiente.',
          'También tenés accesos directos para abrir o crear la ficha del paciente (Ver paciente / Registrar paciente) y Nuevo turno para este paciente.',
        ],
        figure: {
          file: 'turnos-booking-detail',
          width: 1280,
          height: 800,
          description: 'Detalle de turno con el bloque Videollamada por Google Meet, acciones de estado y enlace a la ficha clínica.',
        },
      },
      {
        id: 'manual-booking',
        title: 'Cargá un turno manual o un sobreturno',
        instructions: [
          'Pulsá Nuevo turno (o elegí un horario libre). En el buscador superior podés autocompletar un paciente existente por DNI, nombre o teléfono.',
          'Si necesitás atender fuera de franja habitual o superponer un horario, usá Agregar sobreturno. Elegí fecha, hora de inicio y duración libremente.',
          'Completá los datos administrativos y confirmá. El paciente también podrá consultarlo en Mis turnos con su DNI y correo.',
        ],
        figure: {
          file: 'turnos-manual-overbooking',
          width: 1280,
          height: 800,
          description: 'Formulario de nuevo turno manual con autocompletado de paciente y acceso a sobreturno.',
        },
      },
      {
        id: 'change-booking',
        title: 'Reprogramá o cancelá una reserva',
        instructions: [
          'En el detalle del turno elegí Reprogramar. Seleccioná sede, fecha y nuevo horario libre, escribí un motivo administrativo claro y confirmá.',
          'Para cancelar, elegí Cancelar turno, indicá el motivo y confirmá. Recordá que el paciente puede ver ese texto.',
        ],
        figure: {
          file: 'turnos-reschedule',
          width: 1280,
          height: 800,
          description: 'Formulario para reprogramar una reserva seleccionando nueva fecha, horario libre y motivo.',
        },
      },
    ],
  },
  {
    id: 'secretaries',
    title: 'Secretaría',
    icon: 'lucideContact',
    cover: 'staff-calendar',
    description: 'Invitá a tu equipo con permisos de Agenda y Clínica administrativa, y mostrales cómo usar el portal.',
    steps: [
      {
        id: 'prepare-office',
        title: 'Prepará las agendas y especialidades que vas a delegar',
        instructions: [
          'Antes de invitar, asegurate de tener creados los consultorios o teleconsultas con horarios guardados y al menos una especialidad activa si vas a habilitar gestión administrativa de pacientes.',
          'Podés gestionar invitaciones desde el paso Secretaría de Configurar turnos, desde Panel de turnos → Secretaría o desde el menú de perfil → Gestionar secretaría.',
        ],
        action: { path: '/app/scheduling/setup', label: 'Ir a Configurar turnos' },
        staffAction: { path: '/app/staff/calendar', label: 'Ir a mi Agenda' },
      },
      {
        id: 'invite',
        title: 'Creá la invitación y elegí permisos de Agenda y Clínica',
        instructions: [
          'Pulsá Invitar a Secretaría y completá nombre, correo y teléfono opcional (para compartir el enlace por WhatsApp).',
          'Definí el alcance de agendas y especialidades, y elegí permisos en dos grupos: Agenda (ver, crear, cancelar, reprogramar, marcar llegada/ausencia/atención) y Clínica administrativa (crear pacientes, ver y buscar, editar datos con motivo, imprimir recetas emitidas y descargar resúmenes de HC emitidos).',
          'Creá la invitación y compartí el enlace en privado. Si vence a las 6 horas antes de activarse, usá Nuevo enlace o Reenviar invitación.',
        ],
        tip: 'Secretaría nunca accede a evoluciones clínicas, notas sensibles ni edición de historias clínicas: solo a las acciones administrativas que habilites.',
        figure: {
          file: 'secretaries-invite',
          width: 1280,
          height: 800,
          description: 'Formulario de invitación a Secretaría con selección de agendas, especialidades y permisos de Agenda y Clínica.',
        },
        action: { path: '/app/secretaries', label: 'Abrir Secretaría' },
      },
      {
        id: 'accept',
        title: 'Aceptá la invitación o sumá un nuevo profesional',
        instructions: [
          'La persona abre el enlace privado, verifica el profesional, las agendas y las especialidades asignadas, y define su contraseña (o usa la actual si ya tenía cuenta de Secretaría).',
          'Si ya trabaja dentro del portal con otro profesional, puede aceptar nuevas invitaciones directamente desde el banner Nueva invitación → Aceptar acceso en su misma sesión.',
        ],
        figure: {
          file: 'staff-activate',
          width: 1280,
          height: 800,
          description: 'Pantalla Aceptar invitación de Secretaría con el resumen del acceso asignado y creación de contraseña.',
        },
        action: { path: '/app/staff/login', label: 'Abrir acceso de Secretaría', external: true },
      },
      {
        id: 'use-calendar',
        title: 'Usá la agenda y elegí médico y especialidad activos',
        instructions: [
          'El Portal de Secretaría tiene un menú lateral propio. Si trabajás para más de un profesional, cambiá de cuenta desde Médico activo. Si tenés acceso a varias especialidades, elegila en Especialidad actual.',
          'Entrá en Agenda de turnos para cargar turnos manuales o sobreturnos, reprogramar, cancelar o marcar llegada y atención según los permisos habilitados.',
        ],
        figure: {
          file: 'staff-calendar',
          width: 1280,
          height: 800,
          description: 'Portal de Secretaría con barra lateral, selector de médico activo, especialidad y agenda semanal.',
        },
        staffAction: { path: '/app/staff/calendar', label: 'Abrir Agenda de turnos' },
      },
      {
        id: 'staff-patients',
        title: 'Gestioná pacientes y entregá documentos emitidos',
        instructions: [
          'Si el profesional te habilitó permisos clínicos administrativos, en Pacientes podés buscar personas, registrar un Nuevo paciente y editar datos administrativos dejando un motivo.',
          'Desde el detalle del paciente podés imprimir recetas ya emitidas y descargar resúmenes de historia clínica emitidos en PDF para entregarlos al paciente.',
        ],
        figure: {
          file: 'staff-patients',
          width: 1280,
          height: 800,
          description: 'Sección Pacientes del Portal de Secretaría con acceso a datos administrativos y documentos emitidos.',
        },
        staffAction: { path: '/app/staff/patients', label: 'Abrir Pacientes' },
      },
      {
        id: 'manage-access',
        title: 'Administrá accesos, reenvíos y recuperación',
        instructions: [
          'En Personas asignadas podés editar el alcance y los permisos en cualquier momento, usar Nuevo enlace o Compartir por WhatsApp, revocar un acceso o usar Reactivar acceso si la persona vuelve al equipo.',
          'Si una secretaria olvidó su contraseña, puede recuperarla desde Recuperar acceso con el código enviado a su correo.',
        ],
        figure: {
          file: 'secretaries-list',
          width: 1280,
          height: 800,
          description: 'Lista Personas asignadas con estado, alcance de agendas y especialidades, y acciones de edición.',
        },
        action: { path: '/app/secretaries', label: 'Revisar personas asignadas' },
      },
    ],
  },
  {
    id: 'clinical',
    title: 'Clínica',
    icon: 'lucideStethoscope',
    cover: 'clinical-record',
    description: 'Usá el Inicio, plantillas de historia clínica, recetas con firma, Resúmenes de HC, WhatsApp y curvas pediátricas.',
    steps: [
      {
        id: 'workspace-home',
        title: 'Recorré el Inicio de tu especialidad',
        instructions: [
          'El Inicio muestra el Resumen de la jornada, Actividad clínica (pestañas Hoy y Recientes), Turnos de hoy (o Fichas sin consultas si no usás agenda) y Pacientes atendidos por mes.',
          'En Notas de la especialidad podés guardar recordatorios propios de ese espacio clínico.',
        ],
        figure: {
          file: 'clinical-dashboard',
          width: 1280,
          height: 800,
          description: 'Inicio de la especialidad con Resumen de la jornada, Actividad clínica, Turnos de hoy y Notas.',
        },
        action: { path: '/app/dashboard', label: 'Abrir Inicio' },
      },
      {
        id: 'setup-specialty',
        title: 'Administrá tus especialidades',
        instructions: [
          'Desde Mis especialidades podés sumar nuevas especialidades o entrar a personalizar cada una. Cambiá la especialidad activa arriba a la izquierda en el menú lateral antes de cargar pacientes o consultas.',
        ],
        figure: {
          file: 'clinical-specialties',
          width: 1280,
          height: 800,
          description: 'Pantalla Mis especialidades junto al selector lateral de especialidad actual.',
        },
        action: { path: '/app/specialties', label: 'Abrir Mis especialidades' },
      },
      {
        id: 'wizard-templates',
        title: 'Personalizá la ficha y creá múltiples plantillas de HC',
        instructions: [
          'En Personalizar fichas y consultas podés adaptar los campos de tu especialidad y crear varias plantillas de historia clínica con Agregar otra plantilla o Cargar plantillas predeterminadas.',
          'Marcá una como Predeterminada del consultorio para que se seleccione sola al iniciar una consulta.',
        ],
        figure: {
          file: 'clinical-wizard-templates',
          width: 1280,
          height: 800,
          description: 'Configuración de ficha clínica y administrador de múltiples plantillas de historia clínica.',
        },
        action: { path: '/app/onboarding/setup', label: 'Personalizar fichas y plantillas' },
      },
      {
        id: 'find-patient',
        title: 'Buscá al paciente antes de crear una ficha',
        instructions: [
          'En Pacientes buscá por DNI, nombre o teléfono y abrí Ver ficha. Revisá siempre la especialidad activa y limpiá los filtros si no encontrás a alguien.',
          'Desde el menú Más opciones también accedés a Auditoría de accesos y Fichas anuladas.',
        ],
        figure: {
          file: 'clinical-patients',
          width: 1280,
          height: 800,
          description: 'Directorio de pacientes con buscador, filtros y acceso a Más opciones.',
        },
        action: { path: '/app/patients', label: 'Abrir Pacientes' },
      },
      {
        id: 'create-patient',
        title: 'Registrá un paciente',
        instructions: [
          'Elegí Nuevo paciente, completá identificación, cobertura y contacto según los campos de la especialidad y confirmá con Crear Paciente.',
        ],
        figure: {
          file: 'clinical-patient-form',
          width: 1280,
          height: 800,
          description: 'Formulario Registrar Nuevo Paciente con identificación, datos de contacto y cobertura.',
        },
        action: { path: '/app/patients/new', label: 'Abrir Nuevo paciente' },
      },
      {
        id: 'read-chart',
        title: 'Abrí la ficha clínica y recorré sus pestañas',
        instructions: [
          'En la parte superior ves la identidad del paciente, las alertas relevantes y el acceso directo a Nueva historia clínica.',
          'Debajo se organizan las pestañas de la especialidad: Historia Clínica, Recetas y Órdenes, Estudios realizados, Resumen de HC, Consultas por WhatsApp y —en Pediatría— Evolución y Curvas y Vacunas.',
        ],
        figure: {
          file: 'clinical-record',
          width: 1280,
          height: 800,
          description: 'Ficha clínica completa con cabecera de paciente, alertas y barra de pestañas clínicas.',
        },
      },
      {
        id: 'record-encounter',
        title: 'Registrá una consulta eligiendo la plantilla',
        instructions: [
          'Desde la ficha pulsá Nueva historia clínica. Elegí el tipo de atención y la Plantilla de historia clínica que prefieras (DoctorChart recuerda la última usada en ese paciente).',
          'Completá los campos de la consulta y guardá. Podrás editarla luego si necesitás una corrección con trazabilidad.',
        ],
        figure: {
          file: 'clinical-encounter',
          width: 1280,
          height: 800,
          description: 'Formulario Nueva Historia Clínica con selector de plantilla y campos de atención.',
        },
      },
      {
        id: 'documents',
        title: 'Emití recetas, órdenes y estudios con tu firma',
        instructions: [
          'En Recetas y Órdenes completá los datos del documento, elegí qué firma manuscrita incluir (o Sin firma) y usá Emitir PDF de receta o Emitir PDF de orden de estudios.',
          'En Estudios realizados podés adjuntar resultados e identificarlos para tener todo centralizado en la ficha.',
        ],
        figure: {
          file: 'clinical-prescriptions-signatures',
          width: 1280,
          height: 800,
          description: 'Sección Recetas y Órdenes con selector de firma manuscrita y botón Emitir PDF.',
        },
      },
      {
        id: 'clinical-summaries',
        title: 'Armá y descargá Resúmenes de HC en PDF',
        instructions: [
          'Abrí la pestaña Resumen de HC para generar informes listos para obras sociales, derivaciones o certificados.',
          'Se arma automáticamente con tu cabecera y datos del paciente (en Pediatría podés incluir antecedentes perinatológicos). Completá diagnóstico, antecedentes o tratamiento, y pulsá Guardar e imprimir PDF.',
          'Si habilitás el permiso correspondiente, tu secretaría puede descargar los resúmenes ya emitidos.',
        ],
        figure: {
          file: 'clinical-summaries',
          width: 1280,
          height: 800,
          description: 'Pestaña Resumen de HC con editor de informe clínico y botón Guardar e imprimir PDF.',
        },
      },
      {
        id: 'whatsapp-consultations',
        title: 'Registrá consultas por WhatsApp',
        instructions: [
          'Abrí la pestaña Consultas por WhatsApp y pulsá Nueva consulta por WhatsApp para dejar constancia cronológica de indicaciones enviadas por mensajería.',
          'Indicá fecha y hora (podés usar Usar actual) y pegá o escribí el detalle. Si necesitás ajustarlo después, usá Corregir o Anular dejando el motivo.',
        ],
        figure: {
          file: 'clinical-whatsapp',
          width: 1280,
          height: 800,
          description: 'Pestaña Consultas por WhatsApp con historial cronológico y botón Nueva consulta por WhatsApp.',
        },
      },
      {
        id: 'pediatric-follow-up',
        title: 'Consultá curvas OMS/SAP, Síndrome de Down, Prematuros y vacunas',
        instructions: [
          'En Pediatría, Evolución y Curvas ofrece tres referencias: Curvas generales (OMS / SAP), Síndrome de Down y Prematuros (INTERGROWTH-21st, usando edad gestacional y edad corregida).',
          'Podés confirmar el sexo de referencia y activar Ver mediciones de etapas anteriores para analizar todo el historial.',
          'En Vacunas registrá cada aplicación y consultá el esquema general en Calendario de vacunación.',
        ],
        figure: {
          file: 'clinical-growth',
          width: 1280,
          height: 800,
          description: 'Evolución y Curvas de Pediatría con selector de tablas OMS/SAP, Síndrome de Down y Prematuros.',
        },
        action: { path: '/app/vaccination-calendar', label: 'Abrir Calendario de vacunación' },
      },
      {
        id: 'review-and-audit',
        title: 'Revisá gestión de la ficha, auditoría y fichas anuladas',
        instructions: [
          'Desde Más opciones de la ficha abrí Gestión de la ficha para consultar Revisiones de la ficha, Accesos a la ficha, Documentos y exportación o Anular ficha con motivo.',
          'Las herramientas generales de la especialidad se encuentran en Pacientes → Más opciones (Auditoría de accesos y Fichas anuladas).',
        ],
        tip: 'Verificá siempre la especialidad activa antes de consultar auditorías o descargar exportaciones.',
        figure: {
          file: 'clinical-record-tools',
          width: 1280,
          height: 800,
          description: 'Panel Gestión de la ficha con accesos a revisiones, auditoría, documentos y anulación.',
        },
        action: { path: '/app/patients/access-audit', label: 'Ver Auditoría de accesos' },
      },
    ],
  },
  {
    id: 'account',
    title: 'Cuenta, firmas y respaldo',
    icon: 'lucideCircleHelp',
    cover: 'profile-letterhead',
    description: 'Configurá tu membrete y firmas para PDFs, Google Meet, copia de seguridad cifrada, planes y soporte.',
    steps: [
      {
        id: 'professional-profile',
        title: 'Configurá tu perfil profesional y membrete para PDFs',
        instructions: [
          'Abrí Perfil profesional directamente desde el menú lateral. Ahí podés cargar tu Matrícula profesional (opcional) y subir o recortar el Logo de consultorio.',
          'Usá la Vista previa en PDFs para verificar cómo se verán tus recetas, órdenes e historias clínicas antes de emitirlas. También tenés accesos directos a Firmas y Copia de seguridad.',
        ],
        figure: {
          file: 'profile-letterhead',
          width: 1280,
          height: 800,
          description: 'Perfil profesional con la sección Membrete para PDFs, matrícula, logo y vista previa.',
        },
        action: { path: '/app/profile', label: 'Abrir Perfil profesional' },
      },
      {
        id: 'signatures',
        title: 'Dibujá y administrá tus firmas manuscritas',
        instructions: [
          'En Mis firmas podés dibujar hasta 20 firmas manuscritas, sumar aclaración o sello y marcar una como Favorita para que se preseleccione automáticamente en tus PDFs.',
          'Al emitir una receta u orden, siempre podés elegir otra firma guardada o emitir Sin firma.',
        ],
        figure: {
          file: 'signatures-manager',
          width: 1280,
          height: 800,
          description: 'Administrador Mis firmas con firmas guardadas, firma favorita y área de dibujo.',
        },
        action: { path: '/app/signatures', label: 'Abrir Mis firmas' },
      },
      {
        id: 'bycode-account',
        title: 'Actualizá tu cuenta Bycode, seguridad y Google Meet',
        instructions: [
          'En Mi cuenta editás tu nombre, teléfono y foto (tu cuenta es compartida en todo el ecosistema Bycode).',
          'Desde la barra superior accedés a Seguridad (cambio de correo o contraseña), Copia de seguridad, Mi plan y Soporte. También podés gestionar desde acá tu vinculación con Google Meet para teleconsultas.',
        ],
        figure: {
          file: 'account-overview',
          width: 1280,
          height: 800,
          description: 'Mi cuenta con accesos a Seguridad, Copia de seguridad, Mi plan, Soporte y tarjeta de Google Meet.',
        },
        action: { path: '/app/account', label: 'Abrir Mi cuenta' },
      },
      {
        id: 'backup',
        title: 'Descargá una copia de seguridad completa cifrada',
        instructions: [
          'En Copia de seguridad podés descargar todo tu espacio de práctica en un ZIP cifrado con AES: especialidades, plantillas, pacientes, historias, recetas, órdenes, vacunas, PDFs emitidos, adjuntos, consultorios, turnos y equipo.',
          'DoctorChart genera una clave única de un solo uso para abrir el archivo con 7-Zip. Guardala en un lugar seguro junto al ZIP, que incluye un visor offline llamado INDICE.html.',
        ],
        tip: 'Te conviene guardar una copia periódica fuera de tu computadora habitual.',
        figure: {
          file: 'account-backup',
          width: 1280,
          height: 800,
          description: 'Pantalla Copia de seguridad con descarga en ZIP cifrado AES, qué incluye y pasos para abrirlo.',
        },
        action: { path: '/app/account/backup', label: 'Abrir Copia de seguridad' },
      },
      {
        id: 'subscription',
        title: 'Revisá tu plan, débito automático o transferencias',
        instructions: [
          'Entrá en Mi plan para ver tu plan vigente, días restantes, vencimiento y último pago acreditado.',
          'Desde Ver y comparar planes podés abonar con Débito automático (tarjeta mediante Mobbex) o por Transferencia bancaria (Raya Cash) con seguimiento en vivo. Si dejaste un pago pendiente, retomalo desde Retomar transferencia o revisalo en Historial de transferencias.',
        ],
        figure: {
          file: 'account-plan',
          width: 1280,
          height: 800,
          description: 'Pantalla Mi plan mostrando suscripción activa, vencimiento, acceso a respaldo y comparador de planes.',
        },
        action: { path: '/app/account/plan', label: 'Abrir Mi plan' },
      },
      {
        id: 'support-ticket',
        title: 'Consultá a soporte y ajustá tus preferencias visuales',
        instructions: [
          'En Soporte elegí Nuevo ticket, contanos el problema y los pasos para reproducirlo, y adjuntá hasta tres capturas (sin contraseñas ni datos clínicos). Podés seguir toda la conversación desde Mis tickets.',
          'En la barra superior tenés siempre disponibles el cambio de Modo oscuro / Modo claro y el selector de tamaño de letra A+ para leer más cómodo en cualquier pantalla.',
        ],
        figure: {
          file: 'support-ticket',
          width: 1280,
          height: 800,
          description: 'Formulario Nuevo ticket de Soporte con asunto, descripción y adjuntos.',
        },
        action: { path: '/app/support', label: 'Abrir Soporte' },
      },
    ],
  },
];
