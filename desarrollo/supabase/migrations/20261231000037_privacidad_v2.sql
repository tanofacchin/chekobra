-- Política de privacidad v2: suma asistencia, credencial, foto de referencia, alquiler entre empresas y proveedores.
-- Al aplicarla, todos los usuarios vuelven a aceptar. Va junto con la app (VERSION_PRIVACIDAD en app/js/politica.js):
-- si una de las dos queda en la versión anterior, el panel muestra a todos como si no hubieran aceptado.
create or replace function public.version_privacidad() returns text language sql immutable as $$ select 'v2-2026-12' $$;
