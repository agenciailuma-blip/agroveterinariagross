import { createClient } from "npm:@supabase/supabase-js@2";
import { armarMailPedidoNuevo, armarMailPedidoWeb, type AvisoDelPedidoWeb, correoValido, errorDelCorreo } from "../enviar-factura/reglas.ts";

// ═══════════════════════════════════════════════════════════════
// Los avisos por mail de los pedidos de la tienda
//
// Decidido con Gross el 27/11: todo mail al comprador lo manda el
// sistema. Cuando un pedido entra o cambia de estado, la base anota el
// aviso en pedido_tienda_mail y llama a esta función
// (20261130120000_los_mails_del_pedido_web.sql).
//
// La llama la base, sin usuario: por eso no pide sesión, sino la clave
// que la base guarda en el Vault (encabezado x-aviso), y la revisa
// mails_pedidos_tomar. No recibe datos; toma lo pendiente de la tabla y
// lo marca «enviando» para que no lo tome otro. Llamarla de más no manda
// nada de más, y la respuesta no dice nada.
//
// El saludo va sin nombre: el cliente se reconoce por el documento, y
// quien pone el documento de otro no tiene que enterarse de su nombre.
//
// El aviso «nuevo» no es para el comprador: es para quien atiende las
// ventas online en el local (aviso_pedido_web, pedido de Lucas del 09/12).
// Ese sí lleva el nombre del cliente y su contacto: va a gente del local.
//
// La clave de Resend está en los secretos del proyecto (RESEND_API_KEY).
// ═══════════════════════════════════════════════════════════════

const RESEND = "https://api.resend.com/emails";
const ESPERA_MS = 20000;

const uno = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);

function responder(cuerpo: unknown, status = 200): Response {
  return new Response(JSON.stringify(cuerpo), { status, headers: { "Content-Type": "application/json" } });
}

interface Aviso {
  id: string;
  pedido_id: string;
  tipo: AvisoDelPedidoWeb | "nuevo";
  destinatario: string;
  errores: number;
}

/* Un aviso reintentado puede haber quedado viejo: no se avisa «listo» de un pedido cancelado. */
function sigueVigente(aviso: AvisoDelPedidoWeb | "nuevo", estado: string): boolean {
  if (aviso === "cancelado") return estado === "cancelado";
  if (aviso === "salio" || aviso === "retirado") return estado === "entregado";
  if (aviso === "listo") return estado === "preparado";
  return estado === "recibido" || estado === "preparado";
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return responder({ ok: false }, 405);

  const servidor = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  const { data: tomados, error } = await servidor.rpc("mails_pedidos_tomar", {
    p_clave: req.headers.get("x-aviso") ?? "",
    p_limite: 10,
  });
  if (error) {
    console.error("mails-pedidos: tomar", error.message);
    return responder({ ok: false }, 500);
  }
  const avisos = (tomados ?? []) as Aviso[];
  if (avisos.length === 0) return responder({ ok: true });

  const anotar = async (id: string, cambios: Record<string, unknown>) => {
    const { error } = await servidor.from("pedido_tienda_mail").update(cambios).eq("id", id);
    if (error) console.error("mails-pedidos: anotar", id, error.message);
  };

  const { data: config } = await servidor
    .from("configuracion")
    .select("clave, valor")
    .in("clave", ["correo.envio_activo", "correo.remitente", "correo.responder_a", "correo.logo",
      "transferencia.titular", "transferencia.cuit", "transferencia.alias",
      "comercio.nombre_fantasia", "comercio.razon_social", "comercio.domicilio", "comercio.localidad", "comercio.telefono"]);
  const crudo = (k: string) => (config as { clave: string; valor: unknown }[] | null)?.find((x) => x.clave === k)?.valor;
  const valor = (k: string) => String(crudo(k) ?? "").trim();

  // Con el envío apagado en Configuración, lo anotado no sale (ni después, al prenderlo).
  const apagado = crudo("correo.envio_activo") === false || crudo("correo.envio_activo") === "false";
  const clave = Deno.env.get("RESEND_API_KEY");
  if (apagado || !clave) {
    for (const a of avisos) {
      await anotar(a.id, apagado
        ? { estado: "descartado", error: "El envío de mails está apagado en Configuración." }
        : { estado: "error", error: "Falta la clave de Resend en el servidor." });
    }
    return responder({ ok: true });
  }

  const responderA = valor("correo.responder_a");
  const comercio = valor("comercio.nombre_fantasia") || valor("comercio.razon_social") || "Agroveterinaria Gross";
  const domicilio = [valor("comercio.domicilio"), valor("comercio.localidad")].filter(Boolean).join(", ");

  for (const a of avisos) {
    try {
      if (!correoValido(a.destinatario)) {
        await anotar(a.id, { estado: "descartado", error: "La dirección de correo no es válida." });
        continue;
      }

      const { data: p } = await servidor
        .from("pedido_tienda")
        .select(`id, estado, numero_externo, entrega, pagado_en_la_web, medio_pago, domicilio, localidad, contacto,
                 venta:venta_id(total, estado, cliente:cliente_id(nombre), lineas:venta_linea(orden, descripcion, cantidad, importe))`)
        .eq("id", a.pedido_id)
        .maybeSingle();
      if (!p) {
        await anotar(a.id, { estado: "descartado", error: "No se encontró el pedido." });
        continue;
      }
      if (!sigueVigente(a.tipo, String(p.estado))) {
        await anotar(a.id, { estado: "descartado", error: `El pedido ya está ${p.estado}.` });
        continue;
      }

      const venta = uno(p.venta as never) as
        | {
          total: number;
          estado: string;
          cliente: { nombre: string } | { nombre: string }[] | null;
          lineas: { orden: number; descripcion: string; cantidad: number; importe: number }[];
        }
        | null;
      const lineas = (venta?.lineas ?? [])
        .sort((x, y) => x.orden - y.orden)
        .map((l) => ({ nombre: String(l.descripcion ?? ""), cantidad: Number(l.cantidad), importe: Number(l.importe) }));
      const destino = [p.domicilio, p.localidad].filter((x) => String(x ?? "").trim()).join(", ");
      let reintegro = 0;
      if (a.tipo === "cancelado" && p.pagado_en_la_web) {
        const { data: r } = await servidor
          .from("pedido_reintegro")
          .select("importe")
          .eq("pedido_id", p.id)
          .eq("motivo", "cancelacion");
        reintegro = ((r ?? []) as { importe: number }[]).reduce((t, x) => t + Number(x.importe), 0);
      }

      const mail = a.tipo === "nuevo" ? armarMailPedidoNuevo({
        numero: String(p.numero_externo),
        cliente: String(uno(venta?.cliente ?? null)?.nombre ?? ""),
        contacto: String(p.contacto ?? ""),
        entrega: p.entrega === "envio" ? "envio" : "retira",
        destino,
        pagado: !!p.pagado_en_la_web,
        lineas,
        total: Number(venta?.total ?? 0),
        comercio,
        domicilio,
        telefono: valor("comercio.telefono"),
        logo: valor("correo.logo") || "https://gross-sistema.pages.dev/marca/correo-isotipo-blanco.png",
      }) : armarMailPedidoWeb({
        aviso: a.tipo,
        numero: String(p.numero_externo),
        receptor: "",
        entrega: p.entrega === "envio" ? "envio" : "retira",
        // Al retirarlo, la constancia de pago vale también si se cobró en el local.
        pagado: !!p.pagado_en_la_web || (a.tipo === "retirado" && venta?.estado === "cobrada"),
        destino,
        lineas,
        total: Number(venta?.total ?? 0),
        reintegro,
        // Con transferencia, el mail de «recibido» dice a dónde: lo mismo que la tienda leyó de GET /transferencia.
        transferencia: p.medio_pago === "transferencia"
          ? { titular: valor("transferencia.titular"), cuit: valor("transferencia.cuit"), alias: valor("transferencia.alias") }
          : null,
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
          // Si la función se corta después de que el correo lo aceptó, el reintento no lo repite.
          // Cambia después de cada rechazo, para que el reintento no reciba el mismo rechazo guardado.
          "Idempotency-Key": `pedido-tienda-mail/${a.id}/${a.errores}`,
        },
        body: JSON.stringify({
          from: valor("correo.remitente") || "Agroveterinaria Gross <onboarding@resend.dev>",
          to: [a.destinatario],
          ...(responderA ? { reply_to: responderA } : {}),
          subject: mail.asunto,
          html: mail.html,
          text: mail.texto,
        }),
        signal: AbortSignal.timeout(ESPERA_MS),
      });
      const cuerpo = await r.json().catch(() => ({}));

      if (r.ok) {
        await anotar(a.id, { estado: "enviado", referencia: String(cuerpo?.id ?? ""), error: null, enviado_en: new Date().toISOString() });
      } else if (r.status === 409) {
        // La misma clave con otro contenido (cambió la configuración entre intentos):
        // el primero ya había salido, así que no se cambia la clave para no repetirlo.
        await anotar(a.id, { estado: "descartado", error: "El correo ya lo había recibido en un intento anterior." });
      } else {
        await anotar(a.id, { estado: "error", errores: a.errores + 1, error: errorDelCorreo(r.status, String(cuerpo?.message ?? cuerpo?.error ?? "")) });
      }
    } catch (err) {
      console.error("mails-pedidos:", a.id, err);
      // Un corte de red puede haber dejado el mail aceptado: misma clave en el reintento.
      await anotar(a.id, { estado: "error", error: err instanceof Error ? err.message : String(err) });
    }
  }

  return responder({ ok: true });
});
