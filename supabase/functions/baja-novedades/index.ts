import { createClient } from "npm:@supabase/supabase-js@2";

// ═══════════════════════════════════════════════════════════════
// La baja de los mails de novedades
//
// Pública (sin sesión): la llaman los programas de correo (baja de un
// clic, RFC 8058: POST a la dirección del encabezado List-Unsubscribe) y
// la página de baja (/baja.html de la web del sistema), con la clave al
// azar del contacto. Sólo da de baja un POST: los antivirus y las vistas
// previas abren los enlaces con GET, y eso no puede dar de baja a nadie.
//
// Responde siempre lo mismo, exista o no la clave: no sirve para
// averiguar si una dirección está en la lista. La baja no toca los mails
// del pedido ni la factura.
// ═══════════════════════════════════════════════════════════════

const ORIGENES = new Set([
  "https://empresa.agroveterinariagross.com.ar",
  "https://gross-sistema.pages.dev",
]);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function cabeceras(req: Request): Record<string, string> {
  const origen = req.headers.get("origin") ?? "";
  return {
    "Content-Type": "application/json",
    ...(ORIGENES.has(origen)
      ? { "Access-Control-Allow-Origin": origen, "Access-Control-Allow-Methods": "POST", "Access-Control-Allow-Headers": "content-type", Vary: "Origin" }
      : {}),
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cabeceras(req) });
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ ok: false }), { status: 405, headers: cabeceras(req) });
  }

  // La clave viene en la dirección (un clic) o en el cuerpo (la página).
  let token = new URL(req.url).searchParams.get("t") ?? "";
  if (!token && (req.headers.get("content-type") ?? "").includes("application/json")) {
    const cuerpo = await req.json().catch(() => ({}));
    token = typeof cuerpo?.t === "string" ? cuerpo.t : "";
  }

  if (UUID.test(token)) {
    const servidor = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { error } = await servidor.rpc("novedades_baja", { p_token: token });
    if (error) {
      console.error("baja-novedades:", error.message);
      return new Response(JSON.stringify({ ok: false }), { status: 500, headers: cabeceras(req) });
    }
  }

  return new Response(JSON.stringify({ ok: true }), { status: 200, headers: cabeceras(req) });
});
