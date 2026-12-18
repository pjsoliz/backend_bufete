/**
 * Palabras frecuentes en español e inglés que NO son nombres de persona (lista modesta, estática, escrita a mano).
 * Todo en forma normalizada: minúsculas y sin tildes.
 *
 * Uso: el escáner de riesgo residual no marca como `NOMBRE_PROBABLE` un tramo de palabras con mayúscula si alguna es de
 * esta lista, salvo que otra palabra del tramo sea un nombre o apellido del diccionario (ahí se sigue marcando).
 * Regla para ampliarla: nada que también sea nombre o apellido frecuente (Rosa, Cruz, Paz, Santos, Gil, Max...).
 */

const aConjunto = (texto: string): Set<string> => new Set(texto.split(/\s+/).filter(Boolean));

/** Meses y días en español e inglés (en el motor no son nombres de persona: «Julio 2023» es un mes). */
export const MESES = aConjunto(`
  enero febrero marzo abril mayo junio julio agosto septiembre setiembre octubre noviembre diciembre
  january february march april may june july august september october november december
  feb apr jun jul aug sep sept oct nov dec
`);

export const DIAS = aConjunto(`
  lunes martes miercoles jueves viernes sabado domingo
  monday tuesday wednesday thursday friday saturday sunday
`);

/** Profesiones, cargos, títulos de CV y de documentos, términos técnicos y palabras de empresas y cotizaciones. */
export const PALABRAS_COMUNES: ReadonlySet<string> = new Set([
  ...MESES,
  ...DIAS,
  ...aConjunto(`
  engineer engineers engineering developer developers development software hardware systems system security
  secure network networks networking database databases cloud server servers backend frontend fullstack full stack
  web mobile app apps api apis rest restful graphql framework frameworks library libraries platform platforms
  analyst analysts analytics data science scientist machine learning artificial intelligence devops testing test
  quality assurance architect architecture designer design technical technician support specialist consultant
  consulting administrator administration manager management director executive officer lead leader head chief
  senior junior intern trainee assistant associate coordinator supervisor representative operator
  team teams project projects product products service services solutions solution technologies technology
  company corporation corporate group holding limited ltd inc llc corp business enterprise enterprises
  university college school institute academy degree bachelor master masters diploma certificate certification
  certifications course courses training bootcamp graduation graduated date dates present current
  education experience work working professional summary profile objective skills skill languages language
  references reference projects achievements achievement awards award volunteer interests contact
  personal information details address email phone mobile
  basic intermediate upper advanced fluent native proficient beginner elementary level levels
  english spanish french german portuguese italian chinese quechua aymara
  and the of for with in at on to from by
  ingeniero ingeniera ingenieros ingenieria sistemas sistema informatica informatico informatica computacion
  desarrollo desarrollador desarrolladora programador programadora analista tecnico tecnica tecnologia tecnologias
  seguridad redes base bases datos nube servidor servidores
  gerente general jefe jefa director directora coordinador coordinadora supervisor supervisora responsable
  administrador administradora consultor consultora asesor asesora asistente auxiliar encargado encargada
  proyecto proyectos producto productos servicio servicios soluciones
  carrera licenciatura maestria doctorado diplomado tecnico superior
  curso cursos capacitacion certificado certificacion titulo grado egreso egresado egresada
  educacion formacion academica experiencia laboral profesional resumen perfil objetivo habilidades idiomas
  idioma referencias logros premios voluntariado intereses contacto datos personales
  basico intermedio avanzado nativo fluido ingles espanol frances aleman portugues italiano chino
  cotizacion presupuesto proforma factura recibo cantidad precio unitario subtotal total descripcion detalle
  item items concepto monto importe pago pagos condiciones validez garantia entrega plazo oferta propuesta
  informe reporte contrato convenio anexo anexos adjunto pagina paginas
  `),
]);

/** ¿Es una palabra común que no es nombre? (la comparación es con la forma normalizada) */
export function esPalabraComun(norm: string): boolean {
  return PALABRAS_COMUNES.has(norm);
}

/** «Julio 2023», «June, 2023», «de julio del 2023»: el mes va seguido de un año. */
const SIGUE_ANIO = /^[ \t,]{0,3}(?:de(?:l)?[ \t]{1,3})?\d{4}(?!\d)/;
/** «15 de julio»: el mes va precedido de un día y «de». */
const PRECEDE_DIA = /\d{1,2}[ \t]{1,3}de[ \t]{1,3}$/;

/**
 * ¿La palabra normalizada que ocupa `[inicio, fin)` es un mes usado como fecha («Julio 2021», «15 de julio»)?
 * `tn` es el texto normalizado con las mismas posiciones que el original.
 */
export function esMesEnFecha(tn: string, inicio: number, fin: number): boolean {
  if (!MESES.has(tn.slice(inicio, fin))) return false;
  return SIGUE_ANIO.test(tn.slice(fin, fin + 20)) || PRECEDE_DIA.test(tn.slice(Math.max(0, inicio - 12), inicio));
}
