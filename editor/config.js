// Configuración del panel de editores.
//
// Con SUPABASE_URL configurado, el panel trabaja con la base de datos real.
// El MODO DEMO sigue disponible siempre en editor/?demo (o con el enlace
// «Ver la demo» de la pantalla de entrada): datos de ejemplo guardados solo
// en ese navegador, para presentaciones y pruebas.
//
// Para trabajar de verdad (varios editores, datos compartidos con la app):
//   1. Crea un proyecto gratis en https://supabase.com
//   2. Ejecuta supabase/schema.sql en su SQL Editor
//   3. Copia aquí la "Project URL" y la clave publicable (sb_publishable_…)
//      o la antigua "anon public". Es pública por diseño: la seguridad la ponen las reglas
//      de la base de datos. NUNCA pongas aquí la clave secreta (sb_secret_…
//      o "service_role").
window.GE_CONFIG = {
  SUPABASE_URL: 'https://lidouipnsrqrztqrogvq.supabase.co',
  SUPABASE_ANON_KEY: 'sb_publishable_PF5EptGMkVm1Gyu67UFxMg_tkcHxsvj',
  // true si has desplegado la función supabase/functions/asistente con tu
  // clave de Claude. Si es false, el botón de IA prepara el texto para
  // pegarlo en Claude a mano (sigue funcionando, solo que no es automático).
  ASISTENTE_IA: false,
  IDIOMAS: ['en', 'fr', 'de', 'pt', 'it', 'ro'],
};
