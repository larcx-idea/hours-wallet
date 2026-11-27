// Fill-in letter templates for the proof packet, in English and Spanish.
// Each letter is a list of blocks. Prefill keys: name, months, today, source
// (employer, organization or school), supervisor, contact, plus table rows
// built from the ledger (see packet.js).
//
// These are plain-language starting points, not official state forms. If a
// state publishes its own form (many do for medical frailty), use that instead.

export const LETTERS = {
  en: {
    clinician_frailty: {
      title: 'Clinician statement: medically frail or special medical needs',
      blocks: [
        { t: 'note', text: 'For the patient: ask your doctor, nurse practitioner, physician assistant, or behavioral health provider to fill this in. If your state has its own medical frailty form, use that instead.' },
        { t: 'fields', items: [{ label: 'Patient name', key: 'name' }, { label: 'Date of birth' }, { label: 'Months this covers', key: 'months' }] },
        { t: 'p', text: 'I am a licensed health care provider. Based on my professional judgment, the patient named above has the following, which may qualify the patient as medically frail or as having special medical needs under Social Security Act section 1902(xx)(9)(A)(ii). I am not disclosing a diagnosis beyond what is checked.' },
        { t: 'checks', items: [
          'Blind or disabled',
          'Substance use disorder',
          'Disabling mental disorder',
          'Physical, intellectual, or developmental disability that significantly impairs one or more activities of daily living',
          'Serious or complex medical condition',
          'Pregnant, or within the postpartum period (expected or delivery date: ____________)',
          'Participating in a drug or alcohol treatment and rehabilitation program',
        ] },
        { t: 'p', text: 'Expected duration:' },
        { t: 'checks', items: ['Less than 6 months', '6 to 12 months', 'More than 12 months or ongoing'] },
        { t: 'fields', items: [{ label: 'Provider name and credentials' }, { label: 'Practice or clinic' }, { label: 'Phone' }, { label: 'NPI (optional)' }] },
        { t: 'sign', items: ['Provider signature', 'Date'] },
      ],
    },
    caregiver_attestation: {
      title: 'Caregiver attestation',
      blocks: [
        { t: 'fields', items: [{ label: 'My name', key: 'name' }, { label: 'Months this covers', key: 'months' }] },
        { t: 'p', text: 'During the months above, I was the following for the person named below:' },
        { t: 'checks', items: ['Parent', 'Guardian', 'Caretaker relative', 'Family caregiver'] },
        { t: 'fields', items: [{ label: 'Name of the person I care for' }, { label: 'Their date of birth' }, { label: 'Relationship to me' }, { label: 'Do they live with me? (yes / no)' }] },
        { t: 'checks', items: ['This is a dependent child age 13 or younger', 'This person has a disability'] },
        { t: 'p', text: 'I state that the information above is true to the best of my knowledge.' },
        { t: 'sign', items: ['My signature', 'Date'] },
        { t: 'p', text: 'Optional: another person who can confirm this (for example a doctor, teacher, case worker, or neighbor).' },
        { t: 'fields', items: [{ label: 'Name and role' }, { label: 'Phone or email' }] },
        { t: 'sign', items: ['Signature', 'Date'] },
      ],
    },
    volunteer_supervisor: {
      title: 'Community service hours: supervisor verification',
      blocks: [
        { t: 'fields', items: [{ label: 'Volunteer name', key: 'name' }, { label: 'Organization', key: 'source' }, { label: 'Organization address' }] },
        { t: 'p', text: 'I supervise or coordinate volunteers at the organization above. The person named above completed the community service hours below.' },
        { t: 'table', cols: ['Organization', 'Month', 'Hours', 'Activity'], widths: [0.34, 0.2, 0.12, 0.34], rowsKey: 'volunteerRows', minRows: 4 },
        { t: 'fields', items: [{ label: 'Supervisor name and title', key: 'supervisor' }, { label: 'Phone or email', key: 'contact' }] },
        { t: 'sign', items: ['Supervisor signature', 'Date'] },
      ],
    },
    employer_hours: {
      title: 'Employer statement of hours worked',
      blocks: [
        { t: 'fields', items: [{ label: 'Employee name', key: 'name' }, { label: 'Employer name', key: 'source' }, { label: 'Employer address' }] },
        { t: 'p', text: 'The person named above worked for us during the months below. Hours and gross pay are as shown.' },
        { t: 'table', cols: ['Employer', 'Month', 'Hours', 'Gross pay'], widths: [0.4, 0.22, 0.14, 0.24], rowsKey: 'jobRows', minRows: 4 },
        { t: 'fields', items: [{ label: 'Name and title of person signing' }, { label: 'Phone or email' }] },
        { t: 'sign', items: ['Signature', 'Date'] },
        { t: 'note', text: 'Pay stubs or a payroll printout showing hours can replace this letter.' },
      ],
    },
    school_enrollment: {
      title: 'School or training enrollment verification',
      blocks: [
        { t: 'fields', items: [{ label: 'Student name', key: 'name' }, { label: 'School or program', key: 'source' }, { label: 'Term dates' }] },
        { t: 'p', text: 'Enrollment status for the term above:' },
        { t: 'checks', items: ['Full-time', 'At least half-time', 'Less than half-time (hours per week: ______)'] },
        { t: 'fields', items: [{ label: 'Name and title (registrar or program staff)' }, { label: 'Phone or email' }] },
        { t: 'sign', items: ['Signature', 'Date'] },
        { t: 'note', text: 'Many schools can print an enrollment verification from the student portal; that can replace this letter.' },
      ],
    },
    gig_self_attestation: {
      title: 'Self-employment and gig work statement',
      blocks: [
        { t: 'fields', items: [{ label: 'My name', key: 'name' }, { label: 'Months this covers', key: 'months' }] },
        { t: 'p', text: 'I did self-employment or app-based gig work during the months below. These are my own records. Screenshots of earnings summaries are attached where I have them.' },
        { t: 'table', cols: ['Work or platform', 'Month', 'Hours', 'Earnings', 'Expenses'], widths: [0.34, 0.18, 0.12, 0.18, 0.18], rowsKey: 'gigRows', minRows: 4 },
        { t: 'p', text: 'I state that the information above is true to the best of my knowledge.' },
        { t: 'sign', items: ['My signature', 'Date'] },
      ],
    },
  },
  es: {
    clinician_frailty: {
      title: 'Declaración del proveedor médico: fragilidad médica o necesidades médicas especiales',
      blocks: [
        { t: 'note', text: 'Para el paciente: pida a su médico, enfermero practicante, asistente médico o proveedor de salud mental que llene este formulario. Si su estado tiene su propio formulario de fragilidad médica, use ese.' },
        { t: 'fields', items: [{ label: 'Nombre del paciente', key: 'name' }, { label: 'Fecha de nacimiento' }, { label: 'Meses que cubre', key: 'months' }] },
        { t: 'p', text: 'Soy un proveedor de salud con licencia. Según mi criterio profesional, el paciente nombrado arriba tiene lo siguiente, que puede calificarlo como médicamente frágil o con necesidades médicas especiales según la sección 1902(xx)(9)(A)(ii) de la Ley del Seguro Social. No revelo ningún diagnóstico más allá de lo marcado.' },
        { t: 'checks', items: [
          'Ciego o con discapacidad',
          'Trastorno por uso de sustancias',
          'Trastorno mental incapacitante',
          'Discapacidad física, intelectual o del desarrollo que afecta significativamente una o más actividades de la vida diaria',
          'Condición médica grave o compleja',
          'Embarazo o periodo de posparto (fecha probable o del parto: ____________)',
          'Participa en un programa de tratamiento y rehabilitación por drogas o alcohol',
        ] },
        { t: 'p', text: 'Duración esperada:' },
        { t: 'checks', items: ['Menos de 6 meses', 'De 6 a 12 meses', 'Más de 12 meses o continua'] },
        { t: 'fields', items: [{ label: 'Nombre y credenciales del proveedor' }, { label: 'Consultorio o clínica' }, { label: 'Teléfono' }, { label: 'NPI (opcional)' }] },
        { t: 'sign', items: ['Firma del proveedor', 'Fecha'] },
      ],
    },
    caregiver_attestation: {
      title: 'Declaración de cuidador',
      blocks: [
        { t: 'fields', items: [{ label: 'Mi nombre', key: 'name' }, { label: 'Meses que cubre', key: 'months' }] },
        { t: 'p', text: 'Durante los meses indicados, yo era lo siguiente para la persona nombrada abajo:' },
        { t: 'checks', items: ['Padre o madre', 'Tutor', 'Pariente a cargo', 'Cuidador familiar'] },
        { t: 'fields', items: [{ label: 'Nombre de la persona que cuido' }, { label: 'Su fecha de nacimiento' }, { label: 'Parentesco conmigo' }, { label: '¿Vive conmigo? (sí / no)' }] },
        { t: 'checks', items: ['Es un niño dependiente de 13 años o menos', 'Esta persona tiene una discapacidad'] },
        { t: 'p', text: 'Declaro que la información anterior es verdadera según mi leal saber y entender.' },
        { t: 'sign', items: ['Mi firma', 'Fecha'] },
        { t: 'p', text: 'Opcional: otra persona que pueda confirmarlo (por ejemplo, un médico, maestro, trabajador social o vecino).' },
        { t: 'fields', items: [{ label: 'Nombre y función' }, { label: 'Teléfono o correo electrónico' }] },
        { t: 'sign', items: ['Firma', 'Fecha'] },
      ],
    },
    volunteer_supervisor: {
      title: 'Horas de servicio comunitario: verificación del supervisor',
      blocks: [
        { t: 'fields', items: [{ label: 'Nombre del voluntario', key: 'name' }, { label: 'Organización', key: 'source' }, { label: 'Dirección de la organización' }] },
        { t: 'p', text: 'Superviso o coordino voluntarios en la organización indicada. La persona nombrada arriba completó las horas de servicio comunitario siguientes.' },
        { t: 'table', cols: ['Organización', 'Mes', 'Horas', 'Actividad'], widths: [0.34, 0.2, 0.12, 0.34], rowsKey: 'volunteerRows', minRows: 4 },
        { t: 'fields', items: [{ label: 'Nombre y cargo del supervisor', key: 'supervisor' }, { label: 'Teléfono o correo electrónico', key: 'contact' }] },
        { t: 'sign', items: ['Firma del supervisor', 'Fecha'] },
      ],
    },
    employer_hours: {
      title: 'Declaración del empleador sobre horas trabajadas',
      blocks: [
        { t: 'fields', items: [{ label: 'Nombre del empleado', key: 'name' }, { label: 'Nombre del empleador', key: 'source' }, { label: 'Dirección del empleador' }] },
        { t: 'p', text: 'La persona nombrada arriba trabajó para nosotros durante los meses siguientes. Las horas y el pago bruto son los indicados.' },
        { t: 'table', cols: ['Empleador', 'Mes', 'Horas', 'Pago bruto'], widths: [0.4, 0.22, 0.14, 0.24], rowsKey: 'jobRows', minRows: 4 },
        { t: 'fields', items: [{ label: 'Nombre y cargo de quien firma' }, { label: 'Teléfono o correo electrónico' }] },
        { t: 'sign', items: ['Firma', 'Fecha'] },
        { t: 'note', text: 'Los talones de pago o un reporte de nómina con las horas pueden reemplazar esta carta.' },
      ],
    },
    school_enrollment: {
      title: 'Verificación de inscripción escolar o de capacitación',
      blocks: [
        { t: 'fields', items: [{ label: 'Nombre del estudiante', key: 'name' }, { label: 'Escuela o programa', key: 'source' }, { label: 'Fechas del periodo' }] },
        { t: 'p', text: 'Estado de inscripción para el periodo indicado:' },
        { t: 'checks', items: ['Tiempo completo', 'Al menos medio tiempo', 'Menos de medio tiempo (horas por semana: ______)'] },
        { t: 'fields', items: [{ label: 'Nombre y cargo (registro escolar o personal del programa)' }, { label: 'Teléfono o correo electrónico' }] },
        { t: 'sign', items: ['Firma', 'Fecha'] },
        { t: 'note', text: 'Muchas escuelas pueden imprimir una verificación de inscripción desde el portal del estudiante; eso puede reemplazar esta carta.' },
      ],
    },
    gig_self_attestation: {
      title: 'Declaración de trabajo por cuenta propia y por aplicaciones',
      blocks: [
        { t: 'fields', items: [{ label: 'Mi nombre', key: 'name' }, { label: 'Meses que cubre', key: 'months' }] },
        { t: 'p', text: 'Hice trabajo por cuenta propia o por aplicaciones durante los meses siguientes. Estos son mis propios registros. Adjunto capturas de pantalla de los resúmenes de ganancias cuando las tengo.' },
        { t: 'table', cols: ['Trabajo o plataforma', 'Mes', 'Horas', 'Ganancias', 'Gastos'], widths: [0.34, 0.18, 0.12, 0.18, 0.18], rowsKey: 'gigRows', minRows: 4 },
        { t: 'p', text: 'Declaro que la información anterior es verdadera según mi leal saber y entender.' },
        { t: 'sign', items: ['Mi firma', 'Fecha'] },
      ],
    },
  },
};

export const LETTER_ORDER = ['clinician_frailty', 'caregiver_attestation', 'employer_hours', 'gig_self_attestation', 'volunteer_supervisor', 'school_enrollment'];
