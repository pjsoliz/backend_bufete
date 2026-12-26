-- Migración 019: los abogados que aún tenían Telegram como canal pasan a WhatsApp (Telegram se descartó).
-- Aplicar después de 018_sesion_cierre_indices.sql (con `node scripts/migrar.js`). Se puede ejecutar más de una vez.

BEGIN;

UPDATE abogados SET plataforma_notificacion = 'whatsapp' WHERE plataforma_notificacion = 'telegram';

COMMIT;
