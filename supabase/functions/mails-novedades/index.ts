import { createClient } from "npm:@supabase/supabase-js@2";
import { armarMailNovedad, correoValido, errorDelCorreo, type FichaDeProducto, type TipoDeNovedad } from "../enviar-factura/reglas.ts";

// ═══════════════════════════════════════════════════════════════
// Los mails de novedades: «se te está por terminar», «¿cómo te fue?»,
// la bienvenida, el carrito abandonado y «¿te sigue interesando?».
//
// Los arma la base (app.planificar_mails_novedades, en
// 20261130150000_mails_de_novedades.sql y 20261201170000_mails_de_la_tienda.sql;
// la bienvenida, al llegar la cuenta nueva), los anota en mail_novedad y
// llama a esta función con la clave que guarda en el Vault (encabezado
// x-aviso), que revisa mails_novedades_tomar. Como mails-pedidos: no
// recibe datos, toma lo pendiente, y llamarla de más no manda nada de más.
//
// Antes de mandar vuelve a mirar que las novedades sigan prendidas y que
// la persona no se haya dado de baja. Cada mail lleva la baja al pie y los
// encabezados de baja de un clic (RFC 8058), que apuntan a baja-novedades.
//
// La clave de Resend está en los secretos del proyecto (RESEND_API_KEY).
// ═══════════════════════════════════════════════════════════════

const RESEND = "https://api.resend.com/emails";
const ESPERA_MS = 20000;
const BAJA_UN_CLIC = "https://ywggnhoifhtoncnxrodh.supabase.co/functions/v1/baja-novedades";
const PAGINA_DE_BAJA = "https://empresa.agroveterinariagross.com.ar/baja.html";

function responder(cuerpo: unknown, status = 200): Response {
  return new Response(JSON.stringify(cuerpo), { status, headers: { "Content-Type": "application/json" } });
}

interface Novedad {
  id: string;
  email: string;
  tipo: TipoDeNovedad;
  productos: string[];
  datos: { cupon?: string; enlace?: string; etapa?: number } | null;
  errores: number;
}

const CON_FICHAS: TipoDeNovedad[] = ["bienvenida_2", "carrito", "visto"];

const encendido = (v: unknown) => v === true || v === "true";
const apagado = (v: unknown) => v === false || v === "false";

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return responder({ ok: false }, 405);

  const servidor = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  const { data: tomados, error } = await servidor.rpc("mails_novedades_tomar", {
    p_clave: req.headers.get("x-aviso") ?? "",
    p_limite: 10,
  });
  if (error) {
    console.error("mails-novedades: tomar", error.message);
    return responder({ ok: false }, 500);
  }
  const novedades = (tomados ?? []) as Novedad[];
  if (novedades.length === 0) return responder({ ok: true });

  const anotar = async (id: string, cambios: Record<string, unknown>) => {
    const { error } = await servidor.from("mail_novedad").update(cambios).eq("id", id);
    if (error) console.error("mails-novedades: anotar", id, error.message);
  };

  const { data: config } = await servidor
    .from("configuracion")
    .select("clave, valor")
    .in("clave", ["correo.envio_activo", "novedades.activo", "novedades.enlace_resena", "novedades.enlace_tienda",
      "correo.remitente", "correo.remitente_novedades", "correo.responder_a", "correo.logo",
      "comercio.nombre_fantasia", "comercio.razon_social", "comercio.domicilio", "comercio.localidad", "comercio.telefono"]);
  const crudo = (k: string) => (config as { clave: string; valor: unknown }[] | null)?.find((x) => x.clave === k)?.valor;
  const valor = (k: string) => String(crudo(k) ?? "").trim();

  // Apagado (las novedades o el envío entero): lo anotado no sale, ni después al prenderlo.
  const sinEnvio = apagado(crudo("correo.envio_activo")) || !encendido(crudo("novedades.activo"));
  const clave = Deno.env.get("RESEND_API_KEY");
  if (sinEnvio || !clave) {
    for (const n of novedades) {
      await anotar(n.id, sinEnvio
        ? { estado: "descartado", error: "Los mails de novedades están apagados en Configuración." }
        : { estado: "error", error: "Falta la clave de Resend en el servidor." });
    }
    return responder({ ok: true });
  }

  const responderA = valor("correo.responder_a");
  const comercio = valor("comercio.nombre_fantasia") || valor("comercio.razon_social") || "Agroveterinaria Gross";
  const domicilio = [valor("comercio.domicilio"), valor("comercio.localidad")].filter(Boolean).join(", ");
  const remitente = valor("correo.remitente_novedades") || valor("correo.remitente") || "Agroveterinaria Gross <onboarding@resend.dev>";

  for (const n of novedades) {
    try {
      if (!correoValido(n.email)) {
        await anotar(n.id, { estado: "descartado", error: "La dirección de correo no es válida." });
        continue;
      }

      const { data: contacto } = await servidor
        .from("contacto_mail")
        .select("acepta_novedades, token")
        .eq("email", n.email)
        .maybeSingle();
      if (!contacto?.acepta_novedades) {
        await anotar(n.id, { estado: "descartado", error: "Se dio de baja." });
        continue;
      }

      let productos: string[] = [];
      let fichas: FichaDeProducto[] = [];
      if (CON_FICHAS.includes(n.tipo)) {
        // Sólo los que siguen publicados, con stock y se pueden promocionar, con foto y enlace.
        const { data: filas, error: e } = await servidor.rpc("mails_novedades_productos", { p_ids: n.productos ?? [] });
        if (e) throw new Error(e.message);
        fichas = ((filas ?? []) as FichaDeProducto[]).filter((f) => String(f.nombre ?? "").trim());
        if (fichas.length === 0) {
          await anotar(n.id, { estado: "descartado", error: "Ningún producto se puede promocionar." });
          continue;
        }
      } else if (n.tipo === "reposicion") {
        // Se vuelve a mirar la ficha: un producto que pasó a pedir receta o se dio de baja no va.
        const { data: filas } = await servidor
          .from("producto")
          .select("nombre_publico, nombre_interno, activo, eliminado_en, requiere_receta, es_fitosanitario")
          .in("id", n.productos ?? []);
        productos = ((filas ?? []) as {
          nombre_publico: string | null; nombre_interno: string; activo: boolean; eliminado_en: string | null;
          requiere_receta: boolean; es_fitosanitario: boolean;
        }[])
          .filter((p) => p.activo && !p.eliminado_en && !p.requiere_receta && !p.es_fitosanitario)
          .map((p) => String(p.nombre_publico || p.nombre_interno || "").trim())
          .filter(Boolean)
          .sort((a, b) => a.localeCompare(b, "es"));
        if (productos.length === 0) {
          await anotar(n.id, { estado: "descartado", error: "Ningún producto se puede promocionar." });
          continue;
        }
      } else if (n.tipo === "resena" && !valor("novedades.enlace_resena")) {
        await anotar(n.id, { estado: "descartado", error: "Falta el enlace de reseñas en Configuración." });
        continue;
      }

      const token = String(contacto.token);
      const mail = armarMailNovedad({
        tipo: n.tipo,
        productos,
        fichas,
        cupon: n.datos?.cupon ?? "",
        enlaceCarrito: n.datos?.enlace ?? "",
        etapa: n.datos?.etapa === 2 ? 2 : 1,
        enlaceResena: valor("novedades.enlace_resena"),
        enlaceTienda: valor("novedades.enlace_tienda"),
        enlaceBaja: `${PAGINA_DE_BAJA}?t=${token}`,
        comercio,
        domicilio,
        telefono: valor("comercio.telefono"),
        logo: valor("correo.logo") || "https://gross-sistema.pages.dev/marca/correo-isotipo-blanco.png",
        respondible: !!responderA,
      });

      const r = await fetch(RESEND, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${clave}`,
          "Content-Type": "application/json",
          "Idempotency-Key": `mail-novedad/${n.id}/${n.errores}`,
        },
        body: JSON.stringify({
          from: remitente,
          to: [n.email],
          ...(responderA ? { reply_to: responderA } : {}),
          subject: mail.asunto,
          html: mail.html,
          text: mail.texto,
          headers: {
            "List-Unsubscribe": `<${BAJA_UN_CLIC}?t=${token}>`,
            "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
          },
        }),
        signal: AbortSignal.timeout(ESPERA_MS),
      });
      const cuerpo = await r.json().catch(() => ({}));

      if (r.ok) {
        await anotar(n.id, { estado: "enviado", referencia: String(cuerpo?.id ?? ""), error: null, enviado_en: new Date().toISOString() });
      } else if (r.status === 409 && cuerpo?.name === "concurrent_idempotent_requests") {
        // Otro intento con la misma clave todavía en curso: se reintenta con la misma clave.
        await anotar(n.id, { estado: "error", error: "Había otro envío en curso; se reintenta." });
      } else if (r.status === 409) {
        await anotar(n.id, { estado: "descartado", error: "El correo ya lo había recibido en un intento anterior." });
      } else {
        await anotar(n.id, { estado: "error", errores: n.errores + 1, error: errorDelCorreo(r.status, String(cuerpo?.message ?? cuerpo?.error ?? "")) });
      }
    } catch (err) {
      console.error("mails-novedades:", n.id, err);
      await anotar(n.id, { estado: "error", error: err instanceof Error ? err.message : String(err) });
    }
  }

  return responder({ ok: true });
});
