// Asistente de redacción OPCIONAL para el panel de editores.
// El panel funciona igual sin esta función: si no está desplegada, el botón ✨
// prepara el encargo para pegarlo en Claude a mano.
//
// Desplegar (una vez):
//   supabase functions deploy asistente
//   supabase secrets set ANTHROPIC_API_KEY=sk-ant-...
// y poner ASISTENTE_IA: true en editor/config.js.
import Anthropic from "npm:@anthropic-ai/sdk";
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const IDIOMAS: Record<string, string> = { en: "inglés", fr: "francés", de: "alemán", pt: "portugués", it: "italiano", ro: "rumano" };

// Los encargos se construyen aquí (no en el navegador) para que la función
// solo sirva para estas tareas y no como acceso libre a Claude.
function encargo(t: Record<string, string>): string {
  const destino = t.destino || "el destino";
  const texto = (t.texto || "").slice(0, 4000);
  const contexto = (t.contexto || "").slice(0, 2000);
  switch (t.tarea) {
    case "mejorar":
      return `Eres el guía local de ${destino}. Reescribe este texto para la app de rutas Guiana Explorer. Tono: cercano, claro y práctico, como un guía experto que acompaña al usuario. Nada de exageraciones publicitarias. Máximo 70 palabras, en español. Conserva todos los datos concretos.\n\nDatos de contexto:\n${contexto || "-"}\n\nTexto actual:\n${texto || "(vacío: escríbelo desde los datos de contexto)"}\n\nDevuelve solo el texto final, sin comillas ni explicaciones.`;
    case "aviso":
      return `Eres el guía local de ${destino} y vas hablando al oído del usuario mientras recorre la ruta (audioguiado, no audioguía: solo información útil en el momento justo). Convierte esta nota en un aviso hablado de máximo 20 palabras, directo y natural, en español. Si es de seguridad, empieza por la acción.\n\nTipo de aviso: ${t.tipo || "-"}\nContexto: ${contexto || "-"}\nNota del editor: ${texto}\n\nDevuelve solo la frase que dirá la app.`;
    case "traducir":
      return `Traduce al ${IDIOMAS[t.idioma] || t.idioma} este texto de una app de rutas outdoor (${destino}). Mantén el tono cercano y los nombres propios de lugares y senderos sin traducir. Usa la terminología habitual del ${t.actividad || "MTB"} en ese idioma.\n\nTexto:\n${texto}\n\nDevuelve solo la traducción.`;
    case "comercio":
      return `Redacta en español una ficha breve (máximo 45 palabras) para este negocio dentro de la app Guiana Explorer, pensada para ${t.actividad || "ciclistas"} que visitan ${destino}. Destaca lo útil para ellos y la oferta si la hay. Sin exagerar.\n\nDatos:\n${contexto}\n\nDevuelve solo el texto.`;
    default:
      throw new Error("Tarea no admitida");
  }
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    // Solo editores, coordinadores y admin con sesión iniciada
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    });
    const { data: rol } = await sb.rpc("mi_rol");
    if (!["editor", "coordinador", "admin"].includes(rol)) return json({ error: "Sin permiso" }, 403);

    const body = await req.json();
    const prompt = encargo(body);

    const client = new Anthropic(); // lee ANTHROPIC_API_KEY de los secretos de Supabase
    const msg = await client.beta.messages.create({
      model: "claude-opus-5-5",
      max_tokens: 2000,
      output_config: { effort: "low" },
      // si el modelo rechaza la petición, la API la reintenta con otro modelo
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      messages: [{ role: "user", content: prompt }],
    });
    if (msg.stop_reason === "refusal") return json({ error: "Claude no ha podido ayudar con este texto" }, 422);
    const texto = msg.content.filter((b) => b.type === "text").map((b) => b.text).join("").trim();
    return json({ texto });
  } catch (e) {
    console.error(e);
    return json({ error: e instanceof Error ? e.message : "Error del asistente" }, 500);
  }
});
