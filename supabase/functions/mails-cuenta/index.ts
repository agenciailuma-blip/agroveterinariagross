import { createClient } from "npm:@supabase/supabase-js@2";
import { armarMailDeCuenta, correoValido, errorDelCorreo, type TipoDeMailDeCuenta } from "../enviar-factura/reglas.ts";

// ═══════════════════════════════════════════════════════════════
// Los mails de cuenta que pide la tienda: verificá tu correo, elegí una
// contraseña nueva, arrepentimiento, compra programada.
//
// La tienda los pide por POST /mails (api_tienda_mail, en
// 20261201170000_mails_de_la_tienda.sql); la base los anota en
// mail_cuenta y llama a esta función con la clave del Vault (encabezado
// x-aviso), que revisa mails_cuenta_tomar. Como mails-pedidos: no recibe
// datos, toma lo pendiente, y llamarla de más no manda nada de más.
//
// No son novedades: salen aunque estén apagadas y no llevan baja. Sólo
// los frena el interruptor general del envío. El enlace es de un solo
// uso: no se escribe en ningún registro y se borra apenas sale el mail.
//
// La clave de Resend está en los secretos del proyecto (RESEND_API_KEY).
// ═══════════════════════════════════════════════════════════════

const RESEND = "https://api.resend.com/emails";
const ESPERA_MS = 20000;

function responder(cuerpo: unknown, status = 200): Response {
  return new Response(JSON.stringify(cuerpo), { status, headers: { "Content-Type": "application/json" } });
}

interface MailDeCuenta {
  id: string;
  tipo: TipoDeMailDeCuenta;
  email: string;
  nombre: string | null;
  enlace: string | null;
  datos: Record<string, unknown> | null;
  errores: number;
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return responder({ ok: false }, 405);

  const servidor = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  const { data: tomados, error } = await servidor.rpc("mails_cuenta_tomar", {
    p_clave: req.headers.get("x-aviso") ?? "",
    p_limite: 10,
  });
  if (error) {
    console.error("mails-cuenta: tomar", error.message);
    return responder({ ok: false }, 500);
  }
  const mails = (tomados ?? []) as MailDeCuenta[];
  if (mails.length === 0) return responder({ ok: true });

  const anotar = async (id: string, cambios: Record<string, unknown>) => {
    const { error } = await servidor.from("mail_cuenta").update(cambios).eq("id", id);
    if (error) console.error("mails-cuenta: anotar", id, error.message);
  };

  const { data: config } = await servidor
    .from("configuracion")
    .select("clave, valor")
    .in("clave", ["correo.envio_activo", "correo.remitente", "correo.responder_a", "correo.logo",
      "comercio.nombre_fantasia", "comercio.razon_social", "comercio.domicilio", "comercio.localidad", "comercio.telefono"]);
  const crudo = (k: string) => (config as { clave: string; valor: unknown }[] | null)?.find((x) => x.clave === k)?.valor;
  const valor = (k: string) => String(crudo(k) ?? "").trim();

  const apagado = crudo("correo.envio_activo") === false || crudo("correo.envio_activo") === "false";
  const clave = Deno.env.get("RESEND_API_KEY");
  if (apagado || !clave) {
    for (const m of mails) {
      await anotar(m.id, apagado
        ? { estado: "descartado", enlace: null, error: "El envío de mails está apagado en Configuración." }
        : { estado: "error", error: "Falta la clave de Resend en el servidor." });
    }
    return responder({ ok: true });
  }

  const responderA = valor("correo.responder_a");
  const comercio = valor("comercio.nombre_fantasia") || valor("comercio.razon_social") || "Agroveterinaria Gross";
  const domicilio = [valor("comercio.domicilio"), valor("comercio.localidad")].filter(Boolean).join(", ");
  const texto = (v: unknown) => (typeof v === "string" ? v : "");

  for (const m of mails) {
    try {
      if (!correoValido(m.email)) {
        await anotar(m.id, { estado: "descartado", enlace: null, error: "La dirección de correo no es válida." });
        continue;
      }
      const datos = m.datos ?? {};
      const mail = armarMailDeCuenta({
        tipo: m.tipo,
        nombre: m.nombre ?? "",
        enlace: m.enlace ?? "",
        codigo: texto(datos.codigo),
        pedido: texto(datos.pedido),
        estado: texto(datos.estado),
        fecha: texto(datos.fecha),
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
          "Idempotency-Key": `mail-cuenta/${m.id}/${m.errores}`,
        },
        body: JSON.stringify({
          from: valor("correo.remitente") || "Agroveterinaria Gross <onboarding@resend.dev>",
          to: [m.email],
          ...(responderA ? { reply_to: responderA } : {}),
          subject: mail.asunto,
          html: mail.html,
          text: mail.texto,
        }),
        signal: AbortSignal.timeout(ESPERA_MS),
      });
      const cuerpo = await r.json().catch(() => ({}));

      if (r.ok) {
        await anotar(m.id, { estado: "enviado", enlace: null, referencia: String(cuerpo?.id ?? ""), error: null, enviado_en: new Date().toISOString() });
      } else if (r.status === 409 && cuerpo?.name === "concurrent_idempotent_requests") {
        await anotar(m.id, { estado: "error", error: "Había otro envío en curso; se reintenta." });
      } else if (r.status === 409) {
        await anotar(m.id, { estado: "descartado", enlace: null, error: "El correo ya lo había recibido en un intento anterior." });
      } else {
        await anotar(m.id, { estado: "error", errores: m.errores + 1, error: errorDelCorreo(r.status, String(cuerpo?.message ?? cuerpo?.error ?? "")) });
      }
    } catch (err) {
      // Sin el detalle del mail: el enlace no tiene que quedar en ningún registro.
      console.error("mails-cuenta:", m.id, err instanceof Error ? err.name : "error");
      await anotar(m.id, { estado: "error", error: err instanceof Error ? err.message : String(err) });
    }
  }

  return responder({ ok: true });
});
