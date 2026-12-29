#!/bin/bash
# Corre crud-checks contra una COPIA temporal de la base, con su propia API e IA simulada (no gasta cuota ni toca datos).
# Uso: npm run build && bash scripts/pruebas-aisladas.sh <n> <suite...>
#   p. ej. bash scripts/pruebas-aisladas.sh 1 ia normas & bash scripts/pruebas-aisladas.sh 2 agente personas & wait
# <n> (1-9) distingue instancias en paralelo: API en el puerto 310<n> y base bufete_tmp_prueba_<n> (se borra al terminar).
# `ia` prueba los topes de uso: que vaya la primera de su instancia y con TOPE_U=50000. El resto usa 150000.
export MSYS_NO_PATHCONV=1
n=$1; shift
cd "$(dirname "$0")/.." || exit 1
db="bufete_tmp_prueba_$n"; puerto=$((3100 + n)); tmp=$(mktemp -d)
px() { docker exec bufete-postgres "$@"; }
px createdb -U postgres "$db" || exit 1
trap 'kill "$pid" 2>/dev/null; sleep 1; px dropdb -U postgres --force "$db"' EXIT
px sh -c "pg_dump -U postgres bufete_genesis | psql -q -U postgres -d $db" >/dev/null 2>&1
(export DB_DATABASE=$db; node scripts/migrar.js) >/dev/null || exit 1  # la copia prueba también las migraciones aún sin aplicar
px psql -q -U postgres -d "$db" -c "DELETE FROM dos_pasos" >/dev/null  # en la copia: los scripts entran solo con contraseña
export DB_DATABASE=$db PORT=$puerto IA_PROVEEDOR=falso NODE_ENV=development THROTTLE_EXCLUIR_LOCAL=true
# Correo apagado salvo CORREO=1: entonces los envíos van a un buzón falso que abre la propia prueba.
if [ -n "$CORREO" ]; then
  export BREVO_API_KEY=clave-de-prueba CORREO_REMITENTE=pruebas@example.com WEB_URL=http://localhost:4200 BREVO_URL=http://localhost:$((3200 + n))/correo
else export BREVO_API_KEY=; fi
# Textos legales en borrador salvo LEGAL=1.
if [ -n "$LEGAL" ]; then
  export LEGAL_VIGENTE_DESDE=2026-12-01 LEGAL_TITULAR="Titular Ficticio" LEGAL_NIT=000 LEGAL_DOMICILIO="Calle Ficticia 1" LEGAL_CORREO=legal@example.com LEGAL_CIUDAD=Cochabamba LEGAL_ALOJAMIENTO=Ficticio
else export LEGAL_VIGENTE_DESDE=; fi
export IA_TOPE_DIARIO_TOKENS_USUARIO=${TOPE_U:-150000} API_BASE_URL=http://localhost:$puerto/api
DOCUMENTOS_DIR="$(cygpath -m "$tmp" 2>/dev/null || echo "$tmp")/docs"; export DOCUMENTOS_DIR
node dist/main.js > "$tmp/api.log" 2>&1 & pid=$!
for _ in $(seq 40); do curl -sf "localhost:$puerto/api/salud" >/dev/null && break; sleep 0.5; done
fallos=0
for s in "$@"; do
  node "scripts/crud-check-$s.js" </dev/null > "$tmp/$s.log" 2>&1 || fallos=1
  echo "== $s"; grep -E "❌|🎉|Error" "$tmp/$s.log" | head -12
done
exit $fallos
