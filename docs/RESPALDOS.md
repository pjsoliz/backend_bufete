# Respaldos, restauración y migraciones

## Qué se respalda
- **Base de datos** (`bufete_genesis`): `pg_dump -Fc` dentro del contenedor `bufete-postgres`.
- **Documentos de los casos**: la carpeta `DOCUMENTOS_DIR` (por defecto `../almacenamiento/documentos`, hermana del repo).
- **No se respalda el `.env`** ni se lee. Hay que custodiar **por separado** `ANONIMIZACION_CLAVE`: sin ella los mapas de seudónimos cifrados no se pueden descifrar aunque se restaure todo lo demás. Guárdala (y `JWT_SECRET`, claves de IA) en un gestor de contraseñas o en papel, fuera de la carpeta de respaldos.

## Respaldo manual
```
cd backend_bufete
node scripts/respaldo.js
```
Crea `C:\Users\<usuario>\bufete-respaldos\<AAAA-MM-DD>\auto_<HHmm>\` con `bd.dump` y `documentos\`, comprueba que el volcado se puede leer y conserva solo los **últimos 14** respaldos `auto_*` (los `antes_NNN.dump` que haces a mano antes de una migración no se borran).

Variables de entorno opcionales: `RESPALDO_DIR`, `RESPALDO_CONSERVAR`, `MIGRAR_CONTENEDOR`, `DB_USERNAME`, `DB_DATABASE`, `DOCUMENTOS_DIR`. Si en tu `.env` el `DOCUMENTOS_DIR` es otra carpeta, defínelo también en la tarea programada (el script no lee el `.env`).

## Dónde guardarlos y cómo cifrarlos
- **No guardes los respaldos en una carpeta sincronizada con la nube** (OneDrive, Google Drive, Dropbox): contienen datos personales y documentos de clientes, y sincronizarlos los copia a servidores de terceros sin anonimizar. Si necesitas una copia externa, que sea un disco propio o un archivo **cifrado**.
- Cifrado con 7-Zip (AES-256, también cifra los nombres de archivo). Desde PowerShell, con la contraseña en un gestor aparte:
  ```
  & "C:\Program Files\7-Zip\7z.exe" a -t7z -mhe=on -p "C:\Users\Pedro\bufete-cifrados\2026-12-21.7z" "C:\Users\Pedro\bufete-respaldos\2026-12-21"
  ```
  (`-p` pregunta la contraseña; `-mhe=on` cifra también la lista de archivos.) Para abrirlo: `7z x archivo.7z`. La carpeta `bufete-cifrados` tampoco debe estar sincronizada con la nube; solo el `.7z` cifrado puede ir a un disco externo.
- Un respaldo que no puedes abrir no sirve: prueba la restauración de vez en cuando.

## Programarlo con el Programador de tareas de Windows
1. Abre «Programador de tareas» > «Crear tarea básica».
2. Nombre: `Respaldo Bufete`. Desencadenador: diario, por ejemplo 22:00 (con el equipo encendido y Docker Desktop en marcha).
3. Acción «Iniciar un programa»:
   - Programa: `node`
   - Argumentos: `scripts\respaldo.js`
   - Iniciar en: `C:\Users\Pedro\bufete\backend_bufete`
4. En Propiedades > General marca «Ejecutar tanto si el usuario inició sesión como si no» si quieres que corra sin sesión abierta; en Condiciones, desmarca «Iniciar solo con corriente alterna» si es un portátil.
5. Prueba con clic derecho > «Ejecutar» y revisa que aparezca una carpeta nueva `auto_...`.
6. Copia de vez en cuando la carpeta `bufete-respaldos` a un disco externo (o solo el `.7z` cifrado, nunca la carpeta tal cual, a la nube): un respaldo en el mismo equipo no protege de un fallo del disco.

## Restaurar
1. **Detén la API.**
2. Si la base existe y quieres reemplazarla, hazle antes un respaldo nuevo (`node scripts/respaldo.js`).
3. Restaurar la base (reemplaza los datos actuales):
   ```
   docker exec -i bufete-postgres pg_restore -U postgres -d bufete_genesis --clean --if-exists --no-owner < C:\Users\Pedro\bufete-respaldos\<fecha>\auto_<hora>\bd.dump
   ```
   Para una base nueva y vacía: `CREATE DATABASE bufete_restaurada;` y el mismo comando con `-d bufete_restaurada`.
4. Restaurar los documentos: copia el contenido de `...\auto_<hora>\documentos\` a `DOCUMENTOS_DIR`.
5. Comprueba que `ANONIMIZACION_CLAVE` del `.env` es la misma de siempre.
6. `node scripts/migrar.js --estado` (debe decir que no hay pendientes) y arranca la API; `GET /api/salud` debe responder `{"estado":"ok","bd":"ok"}`.

## Migraciones
- `migrations/NNN_nombre.sql`: cada cambio de esquema es un archivo con su propio `BEGIN/COMMIT`, sin borrar datos.
- `node scripts/migrar.js` aplica en orden las pendientes y las anota en la tabla `schema_migrations`; `--estado` solo las lista.
- **Antes de aplicar una, haz un respaldo con un nombre nuevo** (nunca sobrescribas uno anterior): `docker exec bufete-postgres pg_dump -U postgres -Fc bufete_genesis > C:\Users\Pedro\bufete-respaldos\<fecha>\antes_NNN.dump`.
- La primera vez, en una base que ya tenía el esquema, marca como aplicadas las migraciones que ya tiene (001 a 017, y la 018 si existe `usuarios.token_version`).

## Instalación nueva
```
CREATE DATABASE bufete_genesis;                       -- en psql, como superusuario
psql -U postgres -d bufete_genesis -v ON_ERROR_STOP=1 -f database.sql
ADMIN_PASSWORD_INICIAL=<10+ caracteres> node scripts/seed-dev.js   -- (el seed también añade datos de prueba ficticios; en producción, asigna la contraseña del admin a mano)
```
`database.sql` ya trae el esquema al día, los catálogos y la tabla `schema_migrations` marcada. El admin se crea sin contraseña utilizable hasta ejecutar el seed.

## Contraseña olvidada
No hay recuperación por correo. El admin abre Cuentas, pulsa «Enlace de acceso» y se lo envía al abogado, que crea su contraseña. Vale una vez y 48 horas; al usarlo se cierran las sesiones de esa cuenta.

## Regenerar `database.sql`
Tras una migración nueva:
1. `docker exec bufete-postgres pg_dump -U postgres --schema-only --no-owner --no-privileges bufete_genesis > esquema.sql`
2. `docker exec bufete-postgres pg_dump -U postgres --data-only --column-inserts --no-owner -t oficinas -t areas_derecho -t tipos_cita -t tipos_caso bufete_genesis > catalogos.sql`
3. Rehacer `database.sql` = cabecera + esquema (sin las líneas `\restrict`/`\unrestrict`) + `SET search_path TO public;` + admin sin contraseña + INSERT de catálogos y planes + INSERT en `schema_migrations` de todas las migraciones.
4. Probarlo: crear una base `bufete_prueba_instalacion`, cargarlo con `-v ON_ERROR_STOP=1`, comprobar que `migrar.js` no ve pendientes y borrarla.
