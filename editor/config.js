// Configuración del panel de editores.
//
// Mientras SUPABASE_URL esté vacío, el panel funciona en MODO DEMO: los datos
// se guardan solo en este navegador y sirven para probar y enseñar el panel.
//
// Para trabajar de verdad (varios editores, datos compartidos con la app):
//   1. Crea un proyecto gratis en https://supabase.com
//   2. Ejecuta supabase/schema.sql en su SQL Editor
//   3. Copia aquí la "Project URL" y la clave "anon public" (Settings > API).
//      La clave anon es pública por diseño: la seguridad la ponen las reglas
//      de la base de datos. NUNCA pongas aquí la clave "service_role".
window.GE_CONFIG = {
  SUPABASE_URL: '',
  SUPABASE_ANON_KEY: '',
  // true si has desplegado la función supabase/functions/asistente con tu
  // clave de Claude. Si es false, el botón de IA prepara el texto para
  // pegarlo en Claude a mano (sigue funcionando, solo que no es automático).
  ASISTENTE_IA: false,
  IDIOMAS: ['en', 'fr', 'de', 'pt', 'it', 'ro'],
};
