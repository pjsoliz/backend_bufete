-- Migración 002: propiedad de datos por abogado
-- Aplicar después de 001_casos.sql. Se puede ejecutar más de una vez.
--
-- Antes de aplicarla en producción, revisar qué usuarios 'abogado' no tienen un abogado con su mismo email:
--   SELECT u.email FROM usuarios u
--    WHERE u.rol = 'abogado' AND NOT EXISTS (SELECT 1 FROM abogados a WHERE lower(a.email) = lower(u.email));

BEGIN;

ALTER TABLE abogados ADD COLUMN IF NOT EXISTS usuario_id UUID UNIQUE REFERENCES usuarios(id) ON DELETE SET NULL;
ALTER TABLE clientes ADD COLUMN IF NOT EXISTS abogado_id UUID REFERENCES abogados(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_clientes_abogado ON clientes(abogado_id);

-- Roles válidos: admin y abogado. Los usuarios del rol antiguo quedan desactivados.
ALTER TABLE usuarios ALTER COLUMN rol SET DEFAULT 'abogado';
UPDATE usuarios SET activo = FALSE, rol = 'abogado' WHERE rol NOT IN ('admin', 'abogado');
ALTER TABLE usuarios DROP CONSTRAINT IF EXISTS usuarios_rol_check;
ALTER TABLE usuarios ADD CONSTRAINT usuarios_rol_check CHECK (rol IN ('admin', 'abogado'));

-- Vincular usuario y abogado por email (solo coincidencias únicas).
UPDATE abogados a SET usuario_id = u.id
  FROM usuarios u
 WHERE a.usuario_id IS NULL
   AND u.rol = 'abogado' AND u.activo
   AND lower(a.email) = lower(u.email)
   AND (SELECT count(*) FROM abogados x WHERE lower(x.email) = lower(u.email)) = 1
   AND NOT EXISTS (SELECT 1 FROM abogados y WHERE y.usuario_id = u.id);

-- Abogado responsable de cada cliente: el del caso más reciente; si no tiene casos, el de la cita más reciente.
UPDATE clientes c SET abogado_id = x.abogado_id
  FROM (
    SELECT DISTINCT ON (cliente_id) cliente_id, abogado_id
      FROM (
        SELECT cliente_id, abogado_id, 1 AS prioridad, created_at FROM casos
        UNION ALL
        SELECT cliente_id, abogado_id, 2 AS prioridad, created_at FROM citas
      ) t
     ORDER BY cliente_id, prioridad, created_at DESC
  ) x
 WHERE c.id = x.cliente_id AND c.abogado_id IS NULL;

COMMIT;

-- Revisión posterior: clientes que solo verá el administrador hasta que les asigne abogado.
-- Solo se cuentan: no se imprimen datos personales en la consola.
SELECT count(*) AS clientes_sin_abogado FROM clientes WHERE abogado_id IS NULL;
