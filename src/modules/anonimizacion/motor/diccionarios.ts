/**
 * Listas del motor (escritas a mano, sin descargar nada). Todo en forma normalizada:
 * minúsculas y sin tildes.
 */

const aConjunto = (texto: string): Set<string> =>
  new Set(texto.split(/\s+/).filter(Boolean));

/** Conectores permitidos dentro de un nombre («María de los Ángeles», «Luis de la Cruz»). */
export const CONECTORES = aConjunto("de del la las los");

/** Términos jurídicos, institucionales y palabras funcionales que nunca forman parte de un nombre. */
export const EXCLUIDOS = aConjunto(`
  juzgado juez jueza jueces estado plurinacional ley leyes decreto codigo familia familiar familias publico publica
  ministerio tribunal tribunales departamental justicia bolivia boliviano boliviana distrito sala civil penal
  comercial laboral social instancia primera segunda tercera cuarta quinta primero segundo tercero cuarto quinto
  demanda demandante demandantes demandado demandada demandados contestacion memorial memoriales resolucion
  sentencia auto autos supremo constitucional constitucion politica articulo articulos art capitulo titulo seccion
  otrosi otrosies senor senora senores senoras doctor doctora abogado abogada abogados notario notaria fe registro
  derechos reales oficina tramite proceso procesos divorcio asistencia guarda tenencia custodia filiacion patria
  potestad matrimonio union libre hecho bienes gananciales regimen visitas pension alimenticia alimentos hijo
  hijos hija hijas menor menores nino ninos ninas adolescente adolescentes infante defensoria ninez
  adolescencia fiscalia policia nacional municipal gobierno autonomo alcaldia direccion servicio servicios senado
  asamblea legislativa republica por tanto ante vuestra vuestro autoridad respetuosamente expone pide sirva
  proveer conforme derecho pido juramento partes fundamentos hechos petitorio prueba pruebas documental testifical
  confesion acta actas audiencia citacion notificacion ejecutoria apelacion casacion recurso mandamiento salvo
  mejor para con sin sobre entre desde hasta segun contra el un una unos unas y e o u en al a lo le les se su sus
  es son este esta estos estas ese esa esos esas como mas pero si no ni ya que quien quienes cual cuando donde
  mi mis tu tus nos nuestro nuestra nuestros nuestras dicho dicha dichos dichas presente presentes mayor unico
  unica ambos ambas otro otra otros otras cada todo toda todos todas
  enero febrero marzo abril mayo junio agosto septiembre octubre noviembre diciembre
  lunes martes miercoles jueves viernes sabado domingo
  sr sra srta dr dra lic ing abg don dona doña licenciado licenciada ingeniero ingeniera senorita nro nit ci cedula identidad
  cuenta bancaria banco telefono celular correo electronico domicilio zona calle avenida barrio
  ciudad provincia departamento municipio localidad republica nacion
  comunidad fecha hora lugar numero nacimiento nacido nacida edad anos
  vivienda inmueble vehiculo propiedad bien lote matricula folio partida testimonio escritura
  tutela curaduria adopcion alimentaria asistencial violencia agresor victima
  caso expediente nurej causa
`);

/** Nombres de pila frecuentes en Bolivia. */
export const NOMBRES = aConjunto(`
  juan jose luis jorge miguel pedro pablo victor mario roberto ricardo fernando eduardo daniel david javier marco
  marcos oscar rene rodrigo sergio alejandro alvaro andres angel antonio armando boris cesar cristian diego edgar
  edwin elias erick ernesto fabian felix franz freddy gabriel gonzalo gustavo hector hugo ivan jaime jhon john
  jhonny jhonatan julio limbert lucas mauricio mateo nelson nestor omar orlando patricio raul ramiro rafael ruben
  santiago saul sebastian tomas wilfredo wilson walter willy yerko alberto alfredo amilcar benjamin bernardo
  carlos clever dante dario denis efrain emilio enrique ever fidel francisco german gerardo grover guido henry
  herbert humberto ignacio isaac jesus joel jonathan leonardo lino lorenzo manuel martin mauro max milton nicolas
  noel pastor reynaldo rolando ronald rosendo samuel teodoro vicente vladimir william
  maria ana rosa carmen elena juana marta patricia silvia sandra sonia teresa veronica vanessa gladys fabiola
  claudia carla daniela lucia laura liliana lourdes mariela monica nancy norma paola rocio roxana susana victoria
  yolanda zulema adriana alejandra beatriz camila cecilia cintia delia elizabeth erika esther eva flavia gabriela
  graciela isabel jessica karen karina lidia luz marisol melissa miriam natalia olga paula ramona ruth sofia
  tatiana valeria viviana wendy ximena alicia amparo angelica antonia aurora barbara berta blanca brenda candelaria
  carolina catalina celia clara concepcion cristina dora edith eugenia felipa fernanda francisca gloria hilda
  ines irma jacqueline janeth judith julia justina leticia lilian lorena magaly margarita mercedes micaela
  nelly nieves noemi pamela paulina pilar rebeca regina rita rosario rosmery sabina sara selena shirley sheyla
  soledad tania ursula vilma yessica yenny
`);

/** Apellidos frecuentes en Bolivia. */
export const APELLIDOS = aConjunto(`
  quispe mamani condori flores choque gutierrez rojas vargas perez garcia gonzales gonzalez rodriguez fernandez
  lopez martinez sanchez ramirez torrez torres mendoza castro morales calle copa huanca apaza colque limachi nina
  ticona villca yujra chambi cuellar vasquez velasquez salazar ortiz ramos herrera aguilar guzman medina chavez
  rios silva soliz suarez arce camacho justiniano roca rivera rocha vera vega zeballos zapata ayala bustamante
  cabrera cardenas carrasco cortez delgado espinoza estrada fuentes gomez guerrero ibanez jimenez lazcano lima
  maldonado miranda montano mora navarro nogales ojeda olivera pacheco pardo pinto prado quiroga quiroz reyes
  rivas saavedra sandoval tapia tellez terrazas ugarte urquizo valdez vaca valencia vidal villarroel yapura
  zamora zuna alanoca mollo callisaya poma patzi aliaga aruquipa cori escobar mita alvarez acosta aguirre
  alcocer almaraz antezana arias arnez balderrama barrientos bautista blanco bravo burgos caceres cadima
  campos cespedes claros crespo cuba davalos diaz duran encinas esprella flor franco gallardo gallego galvez
  gil gomes guarachi guevara heredia hidalgo hurtado illanes inca iriarte jaldin jordan laime lara larrea
  leon llanos loayza lujan machicado mallea mancilla marca marin mercado molina monje montecinos mujica
  nunez oropeza orellana orozco ovando padilla pantoja paredes penaranda plaza portillo quezada
  quinteros quintanilla rada ribera rueda rubin salinas sanjines santos saravia sejas serrano sillerico solano
  sossa sotomayor tarqui tejerina terceros toledo ustariz urey uzquiano valda valverde vallejos velarde vela
  villegas viscarra zambrana zegarra zenteno zuazo
`);

/** Topónimos que no deben tomarse por nombres aunque contengan apellidos frecuentes (Cruz, Paz, Sucre). */
export const TOPONIMOS = [
  "santa cruz",
  "la paz",
  "el alto",
  "cochabamba",
  "oruro",
  "potosi",
  "chuquisaca",
  "tarija",
  "beni",
  "pando",
  "sucre",
  "trinidad",
  "cobija",
  "montero",
  "quillacollo",
  "sacaba",
  "bolivia",
  "villa tunari",
  "cercado",
];

/** Capitales de departamento y «Bolivia»: se mantienen visibles (poco identificantes y útiles para la competencia). */
export const SEDES_VISIBLES = aConjunto(`
  bolivia sucre trinidad cobija
`).add("la paz").add("santa cruz").add("santa cruz de la sierra").add("cochabamba").add("oruro")
  .add("potosi").add("tarija").add("el alto").add("estado plurinacional de bolivia");

/**
 * Municipios, provincias, barrios y zonas conocidos de La Paz, El Alto, Cochabamba y Santa Cruz
 * (lista modesta, escrita a mano). Se reconocen solo con inicial mayúscula en el texto.
 */
export const LUGARES = [
  // La Paz
  "sopocachi bajo", "sopocachi", "miraflores", "calacoto", "obrajes", "alto obrajes", "achumani", "irpavi",
  "cota cota", "mallasa", "chasquipampa", "ovejuyo", "pampahasi", "munaypata", "tembladerani", "llojeta",
  "bajo llojeta", "alto llojeta", "san jorge", "san pedro", "san miguel", "achocalla", "palca", "mecapaca",
  "la florida", "rio abajo", "villa fatima", "villa copacabana", "villa san antonio", "villa armonia",
  "villa victoria", "villa el carmen",
  // El Alto
  "ciudad satelite", "villa adela", "rio seco", "senkata", "villa dolores", "villa bolivar", "villa ingenio",
  "santiago segundo", "alto lima", "ballivian", "la ceja",
  // Cochabamba
  "cala cala", "queru queru", "sarco", "tupuraya", "muyurina", "jaihuayco", "alalay", "quillacollo", "sacaba",
  "tiquipaya", "colcapirhua", "vinto", "sipe sipe", "punata", "cliza", "tarata", "capinota", "chapare",
  "villa tunari", "chimore", "shinahota", "puerto villarroel", "cercado", "tiraque", "arani", "mizque",
  "aiquile", "ayopaya", "tapacari", "valle alto", "valle bajo",
  // Santa Cruz
  "equipetrol", "urbari", "plan tres mil", "plan 3000", "los lotes", "pampa de la isla", "warnes", "cotoca",
  "porongo", "montero", "yapacani", "san julian", "camiri", "portachuelo", "buena vista", "robore",
  "puerto suarez", "puerto quijarro", "el torno", "satelite norte", "urubo", "la mutualista",
  "san ignacio de velasco", "san jose de chiquitos",
  // Provincias
  "ingavi", "omasuyos", "aroma", "pacajes", "larecaja", "inquisivi", "caranavi", "sud yungas", "nor yungas",
  "los andes", "manco kapac", "franz tamayo", "gualberto villarroel", "chiquitos", "ichilo", "guarayos",
  "obispo santistevan", "nuflo de chavez", "vallegrande",
].map((l) => l.normalize("NFD").replace(/[̀-ͯ]/g, ""));

/** Descriptores de una denominación de juzgado, sala, tribunal o fiscalía (sin el nombre de la ciudad). */
export const DESCRIPTORES_JUZGADO = aConjunto(`
  publico publica familia familiar familias civil comercial penal laboral social ninez adolescencia instancia partido
  mixto sentencia materia instruccion violencia mujer contra ejecucion anticorrupcion agroambiental trabajo seguridad
  administrativo administrativa coactivo fiscal tributario departamental turno cautelar liquidador plena
  especializado especializada conciliacion ciudad distrito departamento provincia judicial justicia supremo
  plurinacional constitucional electoral municipal general anticorrupcion y e
`);

/** Ordinales escritos con letras. */
export const ORDINALES = aConjunto(`
  primero primera primer segundo segunda tercero tercera tercer cuarto cuarta quinto quinta sexto sexta septimo
  septima octavo octava noveno novena decimo decima
`);

/** Palabras que pueden formar parte del nombre de una institución aunque sean términos jurídicos comunes. */
export const PALABRAS_DEBILES_INSTITUCION = aConjunto(
  "nacional social comercial bolivia boliviano boliviana municipal departamental regional",
);
