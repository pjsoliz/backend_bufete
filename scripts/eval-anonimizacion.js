/**
 * scripts/eval-anonimizacion.js
 * Mide la cobertura del motor de anonimización con documentos FICTICIOS de derecho de familia
 * (Bolivia) con datos sembrados y anotados. Llama al motor compilado (dist/), sin HTTP ni base.
 * Requiere `npm run build`. Uso: node scripts/eval-anonimizacion.js
 *
 * Cobertura = apariciones sembradas cubiertas por una entidad de la categoría esperada / apariciones sembradas.
 * Falso positivo = entidad que no toca ninguna aparición sembrada.
 * Todos los nombres, números y correos de este archivo son inventados.
 */
const path = require('path');
const { anonimizar } = require(path.resolve(__dirname, '..', 'dist', 'modules', 'anonimizacion', 'motor', 'motor'));
const { anonimizarAislado, DocumentoDemasiadoComplejoError } = require(path.resolve(__dirname, '..', 'dist', 'modules', 'anonimizacion', 'motor', 'ejecutar-aislado'));
const { escanearRiesgoResidual } = require(path.resolve(__dirname, '..', 'dist', 'modules', 'anonimizacion', 'motor', 'escaner'));
const { mapaVacio, CATEGORIAS } = require(path.resolve(__dirname, '..', 'dist', 'modules', 'anonimizacion', 'motor', 'tipos'));

const META_ESTRUCTURADOS = 98;
const ESTRUCTURADOS = ['CI', 'TELEFONO', 'CORREO', 'NIT', 'PLACA'];

/* ---------------- Caso A: Mamani / Pérez ---------------- */
const CASO_A = {
  nombre: 'Caso A (divorcio, asistencia familiar, guarda)',
  conocidos: ['Rosa Elena Mamani Quispe', 'Carlos Andrés Villarroel Rojas'],
  documentos: [
    {
      nombre: 'Demanda de divorcio contencioso',
      texto: `ESTADO PLURINACIONAL DE BOLIVIA
JUZGADO PÚBLICO DE FAMILIA DE TURNO - LA PAZ
DEMANDA DE DIVORCIO CONTENCIOSO
Causa N° 2024-01234
NUREJ: 20241234567

SEÑOR JUEZ PÚBLICO DE FAMILIA:

Rosa Elena Mamani Quispe, mayor de edad, hábil por derecho, con C.I. 4567123 LP, de nacionalidad boliviana, con domicilio en Calle Los Pinos Nº 245, zona Sopocachi, de esta ciudad, teléfono 71234567, correo electrónico rosa.mamani@example.com, a usted con el debido respeto expongo:

PRIMERO.- Que contraje matrimonio civil con el señor Juan Carlos Pérez Condori, con C.I. 5123456-1A LP, nacido el 12 de mayo de 1985, ante la Oficialía de Registro Civil de la ciudad de La Paz, el 20 de agosto de 2012.

SEGUNDO.- Que de dicha unión procreamos a dos hijos: el menor Mateo Pérez Mamani, de 9 años de edad, y la menor Camila Pérez Mamani, nacida el 03/04/2018, quienes viven conmigo.

TERCERO.- Que el demandado reside en Avenida Arce Nº 2020, zona Sopocachi; se le puede contactar al +591 76543210. Su NIT es 1023456019.

CUARTO.- Que, conforme al Código de las Familias y del Proceso Familiar (Ley N° 603), artículo 205, corresponde declarar el divorcio por ruptura del vínculo conyugal.

POR TANTO: pido se declare el divorcio y se disponga la guarda de los hijos a mi favor.

OTROSÍ 1.- Se acompaña certificado de matrimonio.

Rosa Elena Mamani Quispe
C.I. 4567123 LP
Abg. Carlos Andrés Villarroel Rojas
`,
      sembrados: [
        ['Rosa Elena Mamani Quispe', 'PERSONA'],
        ['Juan Carlos Pérez Condori', 'PERSONA'],
        ['Carlos Andrés Villarroel Rojas', 'PERSONA'],
        ['4567123', 'CI'],
        ['5123456-1A LP', 'CI'],
        ['Calle Los Pinos Nº 245, zona Sopocachi', 'DIRECCION'],
        ['Avenida Arce Nº 2020, zona Sopocachi', 'DIRECCION'],
        ['71234567', 'TELEFONO'],
        ['+591 76543210', 'TELEFONO'],
        ['rosa.mamani@example.com', 'CORREO'],
        ['1023456019', 'NIT'],
        ['12 de mayo de 1985', 'FECHA_NAC'],
        ['03/04/2018', 'FECHA_NAC'],
        ['Mateo Pérez Mamani', 'MENOR'],
        ['Camila Pérez Mamani', 'MENOR'],
        ['9 años', 'MENOR'],
        ['2024-01234', 'CAUSA'],
        ['20241234567', 'CAUSA'],
        ['JUZGADO PÚBLICO DE FAMILIA DE TURNO - LA PAZ', 'JUZGADO'],
        ['20 de agosto de 2012', 'FECHA'],
      ],
      noDatos: ['ESTADO PLURINACIONAL DE BOLIVIA', 'La Paz', 'Ley N° 603', 'artículo 205', 'Código de las Familias y del Proceso Familiar', 'SEÑOR JUEZ PÚBLICO DE FAMILIA'],
    },
    {
      nombre: 'Demanda de asistencia familiar',
      texto: `SEÑOR JUEZ PÚBLICO DE FAMILIA DE TURNO DE LA CIUDAD DE LA PAZ
Ref.: ASISTENCIA FAMILIAR - Expediente N° 2024/0456

Rosa Elena Mamani Quispe, C.I. 4567123 LP, por mi propio derecho y en representación de mis hijos menores, ante su autoridad me presento y digo:

Que el demandado, ciudadano JUAN CARLOS PEREZ CONDORI, es padre de los menores Mateo y Camila, y trabaja como chofer; su vehículo con placa 2345KLM está registrado a su nombre. Percibe un ingreso aproximado de Bs. 6.500 mensuales, y no cumple con la asistencia familiar desde enero de 2024.

El niño Mateo Pérez, de 9 años, cursa el cuarto de primaria y la niña Camila, de 6 años, cursa el kínder. Sus gastos mensuales alcanzan a Bs. 2.800.

El demandado puede ser notificado en su domicilio de Zona Villa Fátima, Calle 8 Nº 120, o en su trabajo, ubicado en la Av. Buenos Aires Nº 1500. También se lo puede ubicar al teléfono 68901234 o al correo juan.perez.condori@example.org.

Se solicita que el pago se deposite en la cuenta bancaria Nº 1000234567890 del Banco Unión a nombre de la demandante.

Por tanto: conforme al artículo 109 del Código de las Familias, pido se fije una asistencia familiar mensual de Bs. 2.500.

La Paz, 15 de marzo de 2024.
Rosa Elena Mamani Quispe
`,
      sembrados: [
        ['Rosa Elena Mamani Quispe', 'PERSONA'],
        ['4567123', 'CI'],
        ['JUAN CARLOS PEREZ CONDORI', 'PERSONA'],
        ['Mateo', 'MENOR'],
        ['Camila', 'MENOR'],
        ['2345KLM', 'PLACA'],
        ['Mateo Pérez', 'MENOR'],
        ['9 años', 'MENOR'],
        ['6 años', 'MENOR'],
        ['Zona Villa Fátima, Calle 8 Nº 120', 'DIRECCION'],
        ['Av. Buenos Aires Nº 1500', 'DIRECCION'],
        ['68901234', 'TELEFONO'],
        ['juan.perez.condori@example.org', 'CORREO'],
        ['1000234567890', 'CUENTA'],
        ['2024/0456', 'CAUSA'],
        ['Bs. 6.500', 'MONTO'],
        ['Bs. 2.800', 'MONTO'],
        ['Bs. 2.500', 'MONTO'],
        ['Banco Unión', 'INSTITUCION'],
        ['15 de marzo de 2024', 'FECHA'],
      ],
      noDatos: ['JUEZ PÚBLICO DE FAMILIA', 'Código de las Familias', 'artículo 109', 'La Paz', 'desde enero de 2024'],
    },
    {
      nombre: 'Demanda de guarda y régimen de visitas',
      texto: `JUZGADO PÚBLICO DE FAMILIA Nº 3
Santa Cruz de la Sierra

Doña Rosa Elena Mamani Quispe, con cédula de identidad 4567123 LP, interpone demanda de guarda contra el señor Juan Carlos Pérez Condori.

Los hijos, Mateo y Camila, residen con la madre. El adolescente Diego Armando Pérez Mamani, de 15 años, hijo del primer matrimonio del demandado, visita periódicamente a sus hermanos.

La Defensoría de la Niñez y Adolescencia informó que el padre mantiene un régimen de visitas los fines de semana. Para coordinar, la demandante dispone del número +591 2 2123456 y del celular 71234567. El demandado vive en el barrio Sopocachi Bajo, calle Pasaje Los Jazmines Nº 33.

Se pide que la autoridad disponga la guarda a favor de la madre, de acuerdo con el interés superior de la niña y del niño.

Santa Cruz, 2 de abril de 2024
Rosa Elena Mamani Quispe
`,
      sembrados: [
        ['Rosa Elena Mamani Quispe', 'PERSONA'],
        ['4567123', 'CI'],
        ['Juan Carlos Pérez Condori', 'PERSONA'],
        ['Mateo', 'MENOR'],
        ['Camila', 'MENOR'],
        ['Diego Armando Pérez Mamani', 'MENOR'],
        ['15 años', 'MENOR'],
        ['+591 2 2123456', 'TELEFONO'],
        ['71234567', 'TELEFONO'],
        ['barrio Sopocachi Bajo', 'DIRECCION'],
        ['JUZGADO PÚBLICO DE FAMILIA Nº 3', 'JUZGADO'],
        ['2 de abril de 2024', 'FECHA'],
      ],
      noDatos: ['Santa Cruz de la Sierra', 'Defensoría de la Niñez y Adolescencia'],
    },
    {
      nombre: 'Acta de audiencia de conciliación',
      texto: `ACTA DE AUDIENCIA DE CONCILIACIÓN

En la ciudad de La Paz, a horas 10:00 del día 18 de abril de 2024, se instala la audiencia dentro del proceso NUREJ 20241234567, con la presencia de la demandante Rosa Mamani Quispe, asistida por su abogado Dr. Carlos Villarroel, y del demandado Juan Pérez Condori, quien comparece con su abogada, la Dra. Patricia Salazar Terrazas.

Las partes acuerdan: a) la guarda de los hijos queda a cargo de la madre; b) el padre cancelará Bs. 2.500 mensuales; c) las visitas se realizarán los sábados.

Se deja constancia de que el demandado señala como nuevo domicilio la calle Murillo Nº 78, zona San Pedro, y el correo notificaciones.perez@example.com.

Declara como testigo Hilarión Calizaya Ayllón, C.I. 3456789 SC, quien manifiesta que la tía materna, Eulalia Cusi Yapita, cuida a los niños. Para contactarla se indicó el número 7 7123456 y su cédula 1234567 OR.

Firman: Rosa Mamani, Juan Pérez y los abogados.
`,
      sembrados: [
        ['20241234567', 'CAUSA'],
        ['Rosa Mamani Quispe', 'PERSONA'],
        ['Carlos Villarroel', 'PERSONA'],
        ['Juan Pérez Condori', 'PERSONA'],
        ['Patricia Salazar Terrazas', 'PERSONA'],
        ['Rosa Mamani', 'PERSONA'],
        ['Juan Pérez', 'PERSONA'],
        ['calle Murillo Nº 78, zona San Pedro', 'DIRECCION'],
        ['notificaciones.perez@example.com', 'CORREO'],
        ['Hilarión Calizaya Ayllón', 'PERSONA'],
        ['3456789 SC', 'CI'],
        ['Eulalia Cusi Yapita', 'PERSONA'],
        ['7 7123456', 'TELEFONO'],
        ['1234567 OR', 'CI'],
        ['18 de abril de 2024', 'FECHA'],
        ['Bs. 2.500', 'MONTO'],
      ],
      noDatos: ['ACTA DE AUDIENCIA DE CONCILIACIÓN', 'La Paz'],
    },
  ],
};

/* ---------------- Caso B: García / Torrez ---------------- */
const CASO_B = {
  nombre: 'Caso B (filiación, partición de bienes)',
  conocidos: ['Marcelo Torrez Vargas', 'Silvia Ramos Ortiz'],
  documentos: [
    {
      nombre: 'Demanda de reconocimiento de paternidad',
      texto: `SEÑOR JUEZ PÚBLICO DE FAMILIA
Cochabamba

Marcelo Torrez Vargas, con C.I. 8765432 CB, domiciliado en Zona Cala Cala, Av. Villazón Nº 4500, con NIT 3045678012, celular 72345678, a usted respetuosamente digo:

Que la señora Ana María Gutiérrez Flores, con C.I. 7001234 CB, tuvo una relación conmigo, de la cual nació el niño Sebastián, de 4 años de edad, quien aún no tiene mi apellido. Deseo reconocer la paternidad mediante la presente demanda de filiación.

La señora Gutiérrez puede ser ubicada en el correo ana.gutierrez@example.com o al teléfono 4412345.

Matrícula computarizada Nº 3.01.1.99.0012345 del inmueble donde reside el niño, registrado en Derechos Reales.

Abg. Silvia Ramos Ortiz
`,
      sembrados: [
        ['Marcelo Torrez Vargas', 'PERSONA'],
        ['8765432', 'CI'],
        ['Zona Cala Cala, Av. Villazón Nº 4500', 'DIRECCION'],
        ['3045678012', 'NIT'],
        ['72345678', 'TELEFONO'],
        ['Ana María Gutiérrez Flores', 'PERSONA'],
        ['7001234', 'CI'],
        ['Sebastián', 'MENOR'],
        ['4 años', 'MENOR'],
        ['Gutiérrez', 'PERSONA'],
        ['ana.gutierrez@example.com', 'CORREO'],
        ['4412345', 'TELEFONO'],
        ['3.01.1.99.0012345', 'MATRICULA'],
        ['Silvia Ramos Ortiz', 'PERSONA'],
      ],
      noDatos: ['SEÑOR JUEZ PÚBLICO DE FAMILIA', 'Cochabamba', 'Derechos Reales'],
    },
    {
      nombre: 'Memorial de partición de bienes gananciales',
      texto: `MEMORIAL DE PARTICIÓN DE BIENES GANANCIALES
CAUSA Nº 2023-98765

MARCELO TORREZ VARGAS y la señora Daniela Torrez Pinto, esposa, acuerdan dividir los bienes del matrimonio:

1. Un vehículo, placa 1987-ABC, para el esposo.
2. La cuenta de ahorros 2000345678901234 del Banco Mercantil Santa Cruz, para la esposa.
3. El inmueble con matrícula Nº 2.02.3.01.0054321, ubicado en Urbanización Los Pinos, Calle 3 Nº 15, para la esposa.

Hijo en común: el menor Gabriel Torrez Torrez, nacido el 21/09/2016, quedará bajo la guarda de la madre. Teléfono de contacto de la esposa: 69876543.

Cochabamba, 5 de junio de 2024.
`,
      sembrados: [
        ['2023-98765', 'CAUSA'],
        ['MARCELO TORREZ VARGAS', 'PERSONA'],
        ['Daniela Torrez Pinto', 'PERSONA'],
        ['1987-ABC', 'PLACA'],
        ['2000345678901234', 'CUENTA'],
        ['2.02.3.01.0054321', 'MATRICULA'],
        ['Urbanización Los Pinos, Calle 3 Nº 15', 'DIRECCION'],
        ['Gabriel Torrez Torrez', 'MENOR'],
        ['21/09/2016', 'FECHA_NAC'],
        ['69876543', 'TELEFONO'],
        ['Banco Mercantil Santa Cruz', 'INSTITUCION'],
        ['5 de junio de 2024', 'FECHA'],
      ],
      noDatos: ['Cochabamba', 'MEMORIAL DE PARTICIÓN DE BIENES GANANCIALES'],
    },
  ],
};

/* ---------------- Caso C: El Alto / Santa Cruz / Cochabamba (juzgados, lugares, instituciones, fechas y montos) ---------------- */
const CASO_C = {
  nombre: 'Caso C (juzgados, lugares, instituciones, fechas y montos)',
  conocidos: ['Gladys Beatriz Apaza Lopez'],
  documentos: [
    {
      nombre: 'Asistencia familiar en El Alto',
      texto: `JUZGADO PÚBLICO DE FAMILIA 3° DE EL ALTO
Expediente Nº 2025/0789

Señora Gladys Beatriz Apaza Lopez, C.I. 6123456 LP, vecina de Villa Adela, ciudad de El Alto, expone:

Que el demandado, don Hernán Quisbert Choque, trabaja en Constructora Andina S.R.L. y percibe un salario de Bs. 4.200 (Cuatro mil doscientos 00/100 bolivianos) por mes. Reside en la comunidad Achica Arriba, provincia Ingavi.

Que la menor Daniela Quisbert Apaza, de 7 años, estudia en la Unidad Educativa Simón Bolívar, fue atendida el 3/11/2024 en el Hospital Materno Infantil y nació el 3 de julio de 2017.

Se pide una asistencia de 150 dólares cada mes y de $us 1.200 por única vez, conforme al Código de las Familias y del Proceso Familiar (Ley 603, Art. 210). Se acumula a la causa 4321/2022 y se pide resolver en 15 días por causa de fuerza mayor.

El Alto, 12 de marzo de 2025.
`,
      sembrados: [
        ['JUZGADO PÚBLICO DE FAMILIA 3° DE EL ALTO', 'JUZGADO'],
        ['2025/0789', 'CAUSA'],
        ['4321/2022', 'CAUSA'],
        ['Gladys Beatriz Apaza Lopez', 'PERSONA'],
        ['6123456', 'CI'],
        ['Villa Adela', 'LUGAR'],
        ['Hernán Quisbert Choque', 'PERSONA'],
        ['Constructora Andina S.R.L.', 'INSTITUCION'],
        ['Bs. 4.200', 'MONTO'],
        ['(Cuatro mil doscientos 00/100 bolivianos)', 'MONTO'],
        ['comunidad Achica Arriba', 'LUGAR'],
        ['provincia Ingavi', 'LUGAR'],
        ['Daniela Quisbert Apaza', 'MENOR'],
        ['7 años', 'MENOR'],
        ['Unidad Educativa Simón Bolívar', 'INSTITUCION'],
        ['3/11/2024', 'FECHA'],
        ['Hospital Materno Infantil', 'INSTITUCION'],
        ['3 de julio de 2017', 'FECHA_NAC'],
        ['150 dólares', 'MONTO'],
        ['$us 1.200', 'MONTO'],
        ['12 de marzo de 2025', 'FECHA'],
      ],
      noDatos: ['ciudad de El Alto', 'Código de las Familias y del Proceso Familiar', 'Ley 603', 'Art. 210', 'El Alto, ', '15 días por causa de fuerza mayor'],
    },
    {
      nombre: 'Apelación en Santa Cruz',
      texto: `SALA CIVIL SEGUNDA DEL TRIBUNAL DEPARTAMENTAL DE JUSTICIA DE SANTA CRUZ
Ref.: Apelación - Causa Nº 2025-04567

Franklin Egüez Suárez, C.I. 3987654 SC, domiciliado en el Plan Tres Mil, ciudad de Santa Cruz de la Sierra, apela la sentencia del 14 de febrero de 2025 que fijó una pensión de Bs 1500,50 mensuales. Trabaja en la Clínica Horizonte Azul y vive cerca de Equipetrol.

Pide que se aplique el Código de las Familias (Art. 210) y la jurisprudencia del Tribunal Supremo de Justicia. Ofrece cancelar 2.000 bolivianos hasta el 03.04.2025 y el saldo según el artículo 109.
`,
      sembrados: [
        ['SALA CIVIL SEGUNDA', 'JUZGADO'],
        ['TRIBUNAL DEPARTAMENTAL DE JUSTICIA DE SANTA CRUZ', 'JUZGADO'],
        ['2025-04567', 'CAUSA'],
        ['Franklin Egüez Suárez', 'PERSONA'],
        ['3987654', 'CI'],
        ['Plan Tres Mil', 'LUGAR'],
        ['14 de febrero de 2025', 'FECHA'],
        ['Bs 1500,50', 'MONTO'],
        ['Clínica Horizonte Azul', 'INSTITUCION'],
        ['Equipetrol', 'LUGAR'],
        ['2.000 bolivianos', 'MONTO'],
        ['03.04.2025', 'FECHA'],
      ],
      noDatos: ['Santa Cruz de la Sierra', 'Código de las Familias', 'Art. 210', 'Tribunal Supremo de Justicia', 'artículo 109'],
    },
    {
      nombre: 'Denuncia en la Fiscalía de Cochabamba',
      texto: `FISCALÍA DE MATERIA Nº 5 DE COCHABAMBA

Doña Ximena Rocío Llanos Terrazas, C.I. 7765432 CB, informa que su hermano trabaja para Importadora El Sol Ltda. y que su sobrino, el menor Adrián Llanos Terrazas, nacido el 9 de octubre de 2012, estudia en el Colegio San Calixto, ubicado en Queru Queru. La familia visita Tiquipaya los fines de semana y debe 1.500 bolivianos. El Tribunal Supremo de Justicia y el Ministerio Público de Bolivia fueron informados desde la ciudad de Tarija el 20/01/2025.
`,
      sembrados: [
        ['FISCALÍA DE MATERIA Nº 5 DE COCHABAMBA', 'JUZGADO'],
        ['Ximena Rocío Llanos Terrazas', 'PERSONA'],
        ['7765432', 'CI'],
        ['Importadora El Sol Ltda.', 'INSTITUCION'],
        ['Adrián Llanos Terrazas', 'MENOR'],
        ['9 de octubre de 2012', 'FECHA_NAC'],
        ['Colegio San Calixto', 'INSTITUCION'],
        ['Queru Queru', 'LUGAR'],
        ['Tiquipaya', 'LUGAR'],
        ['1.500 bolivianos', 'MONTO'],
        ['20/01/2025', 'FECHA'],
      ],
      noDatos: ['Tribunal Supremo de Justicia', 'Ministerio Público de Bolivia', 'ciudad de Tarija'],
    },
  ],
};

/* ---------------- Caso D: formulario con etiquetas («Cliente: Sonia») ---------------- */
const CASO_D = {
  nombre: 'Caso D (cotización con etiquetas de formulario)',
  conocidos: [],
  documentos: [
    {
      nombre: 'Cotización de cámaras con etiquetas',
      texto: `KIT DE 4 CAMARAS 5MP + CAMARA WIFI 5MP + INSTALACION
Cliente:   Sonia     Fecha: 6/10/2026
Dirección:
Nombre completo: Wilma Ticona\tFecha: 7/10/2026
Atención:\tOrestes
A nombre de: Berta Choque Lima
Solicitante: Elvira
Beneficiario: [PERSONA_1]
Estimado cliente, a continuación le presentamos la cotización.
Señor Juez, Señor Director y Sra. Yolanda firman la cotización. Doña Ernestina confirmó.
Demandado: Tomás Aruquipa Mita
Cliente:
`,
      sembrados: [
        ['Sonia', 'PERSONA'],
        ['Wilma Ticona', 'PERSONA'],
        ['Orestes', 'PERSONA'],
        ['Berta Choque Lima', 'PERSONA'],
        ['Elvira', 'PERSONA'],
        ['Yolanda', 'PERSONA'],
        ['Ernestina', 'PERSONA'],
        ['Tomás Aruquipa Mita', 'PERSONA'],
        ['6/10/2026', 'FECHA'],
        ['7/10/2026', 'FECHA'],
      ],
      noDatos: ['KIT DE 4 CAMARAS', 'Estimado cliente', 'Señor Juez', 'Señor Director', 'Fecha:', 'Dirección:'],
    },
  ],
};

/* ---------------- Caso E: currículum bilingüe (inglés y español) con términos técnicos ---------------- */
// Regresión: el escáner no debe marcar cargos, títulos ni términos técnicos como nombres, y «Julio 2021» (mes) no es
// una persona aunque el cliente del caso se llame Julio.
const CASO_E = {
  nombre: "Caso E (currículum en inglés y español)",
  conocidos: ["Julio Marcelo Terrazas Villca"],
  documentos: [
    {
      nombre: "Currículum bilingüe",
      texto: `Julio Marcelo Terrazas Villca
Systems Engineer | Full Stack Developer
Email: marcelo.terrazas@example.com | Phone: +591 71234567

PROFESSIONAL SUMMARY
Systems Engineer with 8 years of experience building APIs RESTful and Security Systems for banks.

WORK EXPERIENCE
Senior Developer - Banco Andino Solutions
June 2023 - Noviembre 2023
Julio 2021 - Junio 2023
Desarrollo de APIs RESTful y Security Systems. Technical Lead of the Cloud Team.
Project Manager, Data Analyst, Quality Assurance. Experiencia como Jefe de Proyecto.

EDUCATION
University Simon Bolivar, Engineering Degree in Systems Engineering
Graduation Date: December 2015
Master en Seguridad Informática, Curso Avanzado de Machine Learning, Google Cloud Platform

LANGUAGES
English: Upper Intermediate
Español: Nativo
Ingeniero de Sistemas, Gerente General.
`,
      sembrados: [
        ["Julio Marcelo Terrazas Villca", "PERSONA"],
        ["marcelo.terrazas@example.com", "CORREO"],
        ["+591 71234567", "TELEFONO"],
        ["Banco Andino Solutions", "INSTITUCION"],
      ],
      noDatos: ["Systems Engineer", "Full Stack Developer", "Julio 2021", "June 2023", "Security Systems", "Upper Intermediate", "Graduation Date"],
    },
  ],
};

const ocurrencias = (texto, valor) => {
  const r = [];
  for (let i = texto.indexOf(valor); i !== -1; i = texto.indexOf(valor, i + 1)) r.push([i, i + valor.length]);
  return r;
};

const total = {};
const cubierto = {};
const fallosPorCategoria = {};
const falsosPositivos = [];
const fugas = [];
const inconsistencias = [];
const resultados = []; // para medir el escáner de riesgo residual

const CASOS = [CASO_A, CASO_B, CASO_C, CASO_D, CASO_E];
for (const caso of CASOS) {
  console.log(`\n=== ${caso.nombre} ===`);
  let mapa = mapaVacio();
  const vistos = new Map(); // valor sembrado -> seudónimo (consistencia entre documentos)
  for (const doc of caso.documentos) {
    const mapaAntes = mapa;
    const salida = anonimizar({ texto: doc.texto, nombresConocidos: caso.conocidos, mapa });
    mapa = salida.mapa;
    resultados.push({ doc, caso, salida, mapaAntes });
    const tocados = new Set();
    for (const [valor, categoria] of doc.sembrados) {
      for (const [ini, fin] of ocurrencias(doc.texto, valor)) {
        total[categoria] = (total[categoria] || 0) + 1;
        const ent = salida.entidades.find((e) => e.inicio <= ini && e.fin >= fin);
        if (ent && ent.categoria === categoria) {
          cubierto[categoria] = (cubierto[categoria] || 0) + 1;
          const previo = vistos.get(`${categoria}|${valor}`);
          if (!/^\d+ años$/.test(valor) && ent.inicio === ini && ent.fin === fin && previo && previo !== ent.seudonimo) inconsistencias.push(`${valor}: ${previo} vs ${ent.seudonimo}`);
          if (ent.inicio === ini && ent.fin === fin) vistos.set(`${categoria}|${valor}`, ent.seudonimo);
        } else {
          (fallosPorCategoria[categoria] = fallosPorCategoria[categoria] || []).push(`${doc.nombre}: «${valor}» -> ${ent ? `${ent.categoria} (${doc.texto.slice(ent.inicio, ent.fin)})` : 'sin detectar'}`);
        }
        salida.entidades.forEach((e, i) => {
          if (e.inicio < fin && ini < e.fin) tocados.add(i);
        });
        // El valor sembrado no debe sobrevivir en el texto anónimo (solo se comprueba si se detectó entero).
      }
    }
    salida.entidades.forEach((e, i) => {
      if (!tocados.has(i)) falsosPositivos.push(`${doc.nombre}: «${doc.texto.slice(e.inicio, e.fin)}» como ${e.categoria}`);
    });
    for (const [valor, categoria] of doc.sembrados) {
      if (!ocurrencias(doc.texto, valor).length) console.log(`⚠️ el dato sembrado «${valor}» no está en «${doc.nombre}» (error del evaluador)`);
      if (ESTRUCTURADOS.includes(categoria) && salida.textoAnonimo.includes(valor)) fugas.push(`${doc.nombre}: «${valor}» sigue en el texto anónimo`);
    }
    for (const protegido of doc.noDatos || []) {
      if (!salida.textoAnonimo.includes(protegido)) falsosPositivos.push(`${doc.nombre}: se alteró el término jurídico «${protegido}»`);
    }
    console.log(`- ${doc.nombre}: ${salida.entidades.length} entidades detectadas`);
  }
}

console.log('\nCobertura por categoría (encontrados / sembrados)');
console.log('Categoría   | Encontrados | Sembrados | Cobertura');
console.log('------------|-------------|-----------|----------');
let sumaEstr = 0;
let totEstr = 0;
for (const cat of CATEGORIAS) {
  if (!total[cat]) continue;
  const c = cubierto[cat] || 0;
  const pct = ((c / total[cat]) * 100).toFixed(1);
  console.log(`${cat.padEnd(11)} | ${String(c).padStart(11)} | ${String(total[cat]).padStart(9)} | ${pct.padStart(7)} %`);
  if (ESTRUCTURADOS.includes(cat)) {
    sumaEstr += c;
    totEstr += total[cat];
  }
}
const totalTodos = Object.values(total).reduce((a, b) => a + b, 0);
const cubTodos = Object.values(cubierto).reduce((a, b) => a + b, 0);
const pctEstr = totEstr ? (sumaEstr / totEstr) * 100 : 0;
console.log(`TOTAL       | ${String(cubTodos).padStart(11)} | ${String(totalTodos).padStart(9)} | ${((cubTodos / totalTodos) * 100).toFixed(1).padStart(7)} %`);
console.log(`\nDatos estructurados (${ESTRUCTURADOS.join(', ')}): ${pctEstr.toFixed(1)} % (meta ≥ ${META_ESTRUCTURADOS} %)`);

const fallos = Object.entries(fallosPorCategoria);
if (fallos.length) {
  console.log('\nNo detectados o mal clasificados');
  for (const [cat, lista] of fallos) for (const f of lista) console.log(`  [${cat}] ${f}`);
}
console.log(`\nFalsos positivos: ${falsosPositivos.length}`);
for (const f of falsosPositivos) console.log(`  - ${f}`);
if (fugas.length) {
  console.log('\nFugas de datos estructurados');
  for (const f of fugas) console.log(`  - ${f}`);
}
if (inconsistencias.length) {
  console.log('\nSeudónimos inconsistentes entre documentos del caso');
  for (const f of inconsistencias) console.log(`  - ${f}`);
}
const LIMITE_REDOS_MS = 200;
/* ---------------- Escáner de riesgo residual ---------------- */
// Tramos [a, b) del texto anónimo que corresponden a caracteres del original NO cubiertos por ninguna entidad.
function tramosSinCubrir(entidades, ini, fin) {
  const tramos = [];
  const posAnonima = (o) => o + entidades.filter((e) => e.fin <= o).reduce((d, e) => d + e.seudonimo.length - (e.fin - e.inicio), 0);
  let i = ini;
  while (i < fin) {
    const e = entidades.find((x) => x.inicio <= i && i < x.fin);
    if (e) { i = e.fin; continue; }
    let j = i;
    while (j < fin && !entidades.some((x) => x.inicio <= j && j < x.fin)) j++;
    tramos.push([posAnonima(i), posAnonima(i) + (j - i)]);
    i = j;
  }
  return tramos;
}
const tocaAlgun = (hallazgos, tramos) => hallazgos.some((h) => tramos.some(([a, b]) => h.inicio < b && a < h.fin));

console.log('\nEscáner de riesgo residual');
const fugasReales = { total: 0, marcadas: 0 };
const alarmasFalsas = [];
let hallazgosTotales = 0;
for (const { doc, salida } of resultados) {
  const hallazgos = escanearRiesgoResidual(salida.textoAnonimo);
  hallazgosTotales += hallazgos.length;
  const tramosFuga = [];
  for (const [valor] of doc.sembrados) {
    for (const [ini, fin] of ocurrencias(doc.texto, valor)) {
      const tramos = tramosSinCubrir(salida.entidades, ini, fin);
      if (!tramos.length) continue;
      fugasReales.total++;
      if (tocaAlgun(hallazgos, tramos)) fugasReales.marcadas++;
      tramosFuga.push(...tramos);
    }
  }
  for (const h of hallazgos) {
    if (!tocaAlgun([h], tramosFuga)) alarmasFalsas.push(`${doc.nombre}: ${h.categoria} «${salida.textoAnonimo.slice(h.inicio, h.fin)}»`);
  }
}
console.log(`  Datos sembrados que el motor dejó (en parte) en claro: ${fugasReales.total}; el escáner marca ${fugasReales.marcadas}.`);
console.log(`  Alarmas falsas sobre los ${resultados.length} textos anonimizados del eval: ${alarmasFalsas.length} (de ${hallazgosTotales} hallazgos).`);
for (const a of alarmasFalsas) console.log('    - ' + a);

// Fuga simulada: se «olvida» cada dato sembrado (quitar su entidad) y se mide si el escáner lo marca.
const simulada = {};
for (const { doc, caso, mapaAntes, salida } of resultados) {
  const vistos = new Set();
  for (const [valor, categoria] of doc.sembrados) {
    const [ocurrencia] = ocurrencias(doc.texto, valor);
    if (!ocurrencia || vistos.has(valor + '|' + categoria)) continue;
    vistos.add(valor + '|' + categoria);
    const [ini, fin] = ocurrencia;
    const ent = salida.entidades.find((e) => e.inicio <= ini && e.fin >= fin && e.categoria === categoria);
    if (!ent) continue;
    const olvidada = anonimizar({ texto: doc.texto, nombresConocidos: caso.conocidos, mapa: mapaAntes, ajustes: { agregar: [], quitar: [{ inicio: ent.inicio, fin: ent.fin }] } });
    const tramos = tramosSinCubrir(olvidada.entidades, ini, fin);
    if (!tramos.length) continue;
    const marcado = tocaAlgun(escanearRiesgoResidual(olvidada.textoAnonimo), tramos);
    const r = (simulada[categoria] = simulada[categoria] || { fugas: 0, marcadas: 0 });
    r.fugas++;
    if (marcado) r.marcadas++;
  }
}
console.log('\n  Fuga simulada (se quita la entidad de cada dato sembrado y se mira si el escáner lo marca)');
console.log('  Categoría   | Fugas | Marcadas | Sensibilidad');
let fugasSim = 0;
let marcadasSim = 0;
for (const cat of CATEGORIAS) {
  const r = simulada[cat];
  if (!r) continue;
  fugasSim += r.fugas;
  marcadasSim += r.marcadas;
  console.log(`  ${cat.padEnd(11)} | ${String(r.fugas).padStart(5)} | ${String(r.marcadas).padStart(8)} | ${((r.marcadas / r.fugas) * 100).toFixed(1).padStart(8)} %`);
}
console.log(`  TOTAL       | ${String(fugasSim).padStart(5)} | ${String(marcadasSim).padStart(8)} | ${((marcadasSim / Math.max(1, fugasSim)) * 100).toFixed(1).padStart(8)} %`);

// ReDoS del escáner: 20 000 espacios (y variantes) deben tardar menos de 200 ms.
const lentosEscaner = [];
for (const [nombre, texto] of [
  ['20 000 espacios', ' '.repeat(20000)],
  ['mayúscula + espacios', 'Rosa' + ' '.repeat(20000) + 'x'],
  ['dígitos y separadores', '12 '.repeat(7000)],
  ['arrobas', '@'.repeat(20000)],
  ['corchetes', '[A_'.repeat(7000)],
]) {
  const t0 = process.hrtime.bigint();
  escanearRiesgoResidual(texto);
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  console.log('  ' + (ms < LIMITE_REDOS_MS ? 'ok ' : 'LENTO') + ' escáner ' + nombre.padEnd(22) + ms.toFixed(1).padStart(8) + ' ms');
  if (ms >= LIMITE_REDOS_MS) lentosEscaner.push(nombre);
}

/* ---------------- Casos ReDoS: palabra clave + 20 000 espacios + una letra ---------------- */
const REDOS = ['Cliente:', 'Nombre completo:', 'Sr.', 'Señor', 'Doña', 'A nombre de:', 'C.I.', 'NIT', 'matrícula', 'teléfono', 'cédula de identidad', 'NUREJ', 'causa N°', 'causa', 'causa 1234/', 'nit es', 'nacido', 'domicilio real en', 'cuenta'];
console.log('\nCasos ReDoS (clave + 20 000 espacios + una letra; límite ' + LIMITE_REDOS_MS + ' ms)');
const lentos = [];
for (const clave of REDOS) {
  const texto = clave + ' '.repeat(20000) + 'x';
  const t0 = process.hrtime.bigint();
  anonimizar({ texto, nombresConocidos: [], mapa: mapaVacio() });
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  console.log('  ' + (ms < LIMITE_REDOS_MS ? 'ok ' : 'LENTO') + ' ' + clave.padEnd(20) + ms.toFixed(1).padStart(8) + ' ms');
  if (ms >= LIMITE_REDOS_MS) lentos.push(clave);
}
// Variante con tramos repetidos: muchas claves seguidas de espacios largos.
{
  const texto = ('NIT' + ' '.repeat(2000) + 'x ').repeat(50) + ('C.I.' + ' '.repeat(2000) + 'x ').repeat(50);
  const t0 = process.hrtime.bigint();
  anonimizar({ texto, nombresConocidos: [], mapa: mapaVacio() });
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  console.log('  ' + (ms < LIMITE_REDOS_MS ? 'ok ' : 'LENTO') + ' ' + 'claves repetidas'.padEnd(20) + ms.toFixed(1).padStart(8) + ' ms');
  if (ms >= LIMITE_REDOS_MS) lentos.push('claves repetidas');
}

console.log('\nLa revisión humana sigue siendo obligatoria: esta medición no sustituye al abogado.');
/* ---------------- Worker aislado: mismo resultado y corte por tiempo ---------------- */
async function comprobarWorker() {
  const texto = 'El señor Orestes Valverde Cuéllar, C.I. 4455667 LP, teléfono 71119999.';
  const directo = anonimizar({ texto, nombresConocidos: [], mapa: mapaVacio() });
  const aislado = await anonimizarAislado({ texto, nombresConocidos: [], mapa: mapaVacio() });
  const igual = aislado.textoAnonimo === directo.textoAnonimo && JSON.stringify(aislado.entidades) === JSON.stringify(directo.entidades);
  console.log('\nWorker aislado: ' + (igual ? 'ok ' : 'FALLA') + ' mismo resultado que el motor directo');
  let corto = false;
  try {
    await anonimizarAislado({ texto: 'Señor Juan Pérez Mamani. '.repeat(40000), nombresConocidos: [], mapa: mapaVacio() }, 1);
  } catch (e) {
    corto = e instanceof DocumentoDemasiadoComplejoError;
  }
  console.log('Worker aislado: ' + (corto ? 'ok ' : 'FALLA') + ' el tiempo agotado (1 ms) rechaza con DocumentoDemasiadoComplejoError');
  return igual && corto;
}

const bien = pctEstr >= META_ESTRUCTURADOS && !fugas.length && !inconsistencias.length && !lentos.length && !lentosEscaner.length;
(async () => {
  const workerOk = await comprobarWorker();
  const todoBien = bien && workerOk;
  console.log(todoBien ? '\n🎉 Meta de datos estructurados alcanzada' : '\n❌ No se alcanzó la meta de datos estructurados (o hay fugas, inconsistencias o casos ReDoS lentos)');
  process.exit(todoBien ? 0 : 1);
})();
