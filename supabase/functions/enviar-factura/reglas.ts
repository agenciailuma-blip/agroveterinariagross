// ═══════════════════════════════════════════════════════════════
// Las reglas del mail de la factura, el recibo y el pedido, sin red: se
// prueban desde la app (app/src/lib/api/facturaPorMail.prueba.ts).
// ═══════════════════════════════════════════════════════════════

/** Una dirección de correo que vale la pena intentar: algo@algo.algo, sin espacios. */
export function correoValido(correo: string): boolean {
  const c = correo.trim();
  return c.length <= 254 && /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]{2,}$/.test(c);
}

export interface DatosDelMail {
  tipo: string; // «Factura B»
  numero: string; // «0001-00000123»
  fecha: string; // «2026-10-16»
  total: number;
  receptor: string;
  comercio: string; // nombre de fantasía
  domicilio: string;
  telefono: string;
  /** El isotipo en blanco, publicado con la web: los correos no muestran SVG. */
  logo: string;
  /** Si hay una casilla del local para las respuestas. */
  respondible: boolean;
  /** Un recibo de pago en vez de una factura: cambian las palabras, no el diseño. */
  esRecibo?: boolean;
}

const pesos = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS" });
const importe = (n: number) => pesos.format(n).replace(/\u00a0/g, " ");
const fechaCorta = (iso: string) => {
  const [a, m, d] = iso.split("-");
  return d && m && a ? `${d}/${m}/${a}` : iso;
};

function escapar(t: string): string {
  return t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** El nombre del PDF: «Factura B 0001-00000123.pdf». */
export function nombreDelPdf(d: Pick<DatosDelMail, "tipo" | "numero">): string {
  return `${d.tipo} ${d.numero}.pdf`.replace(/[\\/:*?"<>|]/g, "-");
}

/*
  El mail, con la marca de Gross —pedido del 21/10: «se ve muy plano»—.

  Hecho como se hacen los mails: tablas y estilos escritos en cada
  elemento, porque Gmail, Outlook y los celulares ignoran casi todo lo
  demás. La banda magenta con el isotipo y el nombre, la línea verde de
  la marca, y el resumen de la factura —qué es, de qué día, cuánto— en
  un recuadro, con el total en grande. La factura va adjunta; el mail no
  la repite.

  Si el isotipo no se ve —un correo que bloquea imágenes—, queda el
  nombre escrito, que es texto.
*/
export function armarMail(d: DatosDelMail): { asunto: string; html: string; texto: string } {
  const asunto = `${d.tipo} ${d.numero} · ${d.comercio}`;
  const nombre = d.receptor && !/consumidor final/i.test(d.receptor) ? d.receptor.trim() : "";
  const saludo = nombre ? `Hola, ${nombre}:` : "Hola:";
  const adjunto = d.esRecibo ? "Lo encontrás adjunto en PDF." : "La encontrás adjunta en PDF.";
  const gracias = d.esRecibo ? "Gracias por tu pago." : "Gracias por tu compra.";
  const cuerpo = d.esRecibo
    ? `Te mandamos el recibo ${d.numero} de tu pago por ${importe(d.total)}. ${adjunto}`
    : `Te mandamos tu ${d.tipo} ${d.numero} por ${importe(d.total)}. ${adjunto}`;
  const pie = [d.comercio, d.domicilio, d.telefono ? `Tel. ${d.telefono}` : ""].filter(Boolean).join(" · ");
  const consulta = d.respondible ? "Si tenés alguna consulta, respondé este mail." : "";

  const texto = [saludo, "", cuerpo, "", gracias, "", pie, ...(consulta ? [consulta] : []), ""].join("\n");

  const fila = (k: string, v: string) =>
    `<tr><td style="${F};font-size:13px;color:#554f59;padding:6px 0">${escapar(k)}</td>` +
    `<td align="right" style="${F};font-size:14px;color:#1f2021;padding:6px 0;font-weight:bold">${escapar(v)}</td></tr>`;

  const contenido = `<p style="margin:0 0 10px">${escapar(saludo)}</p>
<p style="margin:0 0 22px">${d.esRecibo ? "Te mandamos el recibo de tu pago." : "Te mandamos tu factura."} ${adjunto}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f0f5f7;border:1px solid #d1e2e8;border-radius:10px">
<tr><td style="padding:14px 18px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
${fila("Comprobante", `${d.tipo} ${d.numero}`)}
${fila("Fecha", fechaCorta(d.fecha))}
<tr><td colspan="2" style="border-top:1px solid #d1e2e8;font-size:0;line-height:0;padding-top:8px">&nbsp;</td></tr>
<tr><td style="${F};font-size:13px;color:#554f59">Total</td>
<td align="right" style="${F};font-size:26px;font-weight:bold;color:#8d0b7b;white-space:nowrap">${escapar(importe(d.total))}</td></tr>
</table>
</td></tr></table>
<p style="margin:24px 0 0">${gracias}</p>`;

  const html = marco(d, asunto, `Tu ${d.esRecibo ? "recibo" : d.tipo} por ${importe(d.total)}, en PDF.`, contenido, consulta);
  return { asunto, html, texto };
}

export interface DatosDelPedido {
  numero: number;
  fecha: string; // «2026-10-29»
  receptor: string;
  /** Quién lo armó, para que el cliente lo reconozca. */
  vendedor: string | null;
  lineas: { nombre: string; cantidad: number; precio: number }[];
  total: number;
  observaciones: string | null;
  comercio: string;
  domicilio: string;
  telefono: string;
  logo: string;
  respondible: boolean;
}

const cantidad = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 3 });

/*
  El pedido mayorista (Fase 03, 5.3): al cliente le llega lo que pidió
  apenas el pedido llega al local. Sin PDF: el detalle va en el mail,
  que es lo que el cliente quiere mirar en el teléfono.
*/
export function armarMailPedido(d: DatosDelPedido): { asunto: string; html: string; texto: string } {
  const asunto = `Pedido N.º ${d.numero} · ${d.comercio}`;
  const saludo = d.receptor.trim() ? `Hola, ${d.receptor.trim()}:` : "Hola:";
  const vendedor = d.vendedor?.trim() ? ` con ${d.vendedor.trim()}` : "";
  const cuerpo = `Recibimos el pedido N.º ${d.numero} que armaste${vendedor} el ${fechaCorta(d.fecha)}. Este es el detalle.`;
  const nota = d.observaciones?.trim() ?? "";
  const pie = [d.comercio, d.domicilio, d.telefono ? `Tel. ${d.telefono}` : ""].filter(Boolean).join(" · ");
  const consulta = d.respondible ? "Si algo no está bien, respondé este mail." : "";
  const subtotal = (l: { cantidad: number; precio: number }) => Math.round(l.cantidad * l.precio * 100) / 100;

  const texto = [
    saludo, "", cuerpo, "",
    ...d.lineas.map((l) => `${cantidad.format(l.cantidad)} × ${l.nombre} (${importe(l.precio)} c/u): ${importe(subtotal(l))}`),
    "", `Total: ${importe(d.total)}`,
    ...(nota ? ["", `Nota: ${nota}`] : []),
    "", "Gracias por tu pedido.", "", pie, ...(consulta ? [consulta] : []), "",
  ].join("\n");

  const renglones = d.lineas.map((l) =>
    `<tr><td style="${F};font-size:14px;color:#1f2021;padding:8px 12px 8px 0;border-bottom:1px solid #d1e2e8">${escapar(l.nombre)}` +
    `<div style="font-size:12px;color:#554f59">${escapar(`${cantidad.format(l.cantidad)} × ${importe(l.precio)}`)}</div></td>` +
    `<td align="right" style="${F};font-size:14px;color:#1f2021;padding:8px 0;border-bottom:1px solid #d1e2e8;white-space:nowrap;vertical-align:top">${escapar(importe(subtotal(l)))}</td></tr>`
  ).join("\n");

  const contenido = `<p style="margin:0 0 10px">${escapar(saludo)}</p>
<p style="margin:0 0 22px">${escapar(cuerpo)}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f0f5f7;border:1px solid #d1e2e8;border-radius:10px">
<tr><td style="padding:10px 18px 14px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
${renglones}
<tr><td style="${F};font-size:13px;color:#554f59;padding-top:12px">Total</td>
<td align="right" style="${F};font-size:26px;font-weight:bold;color:#8d0b7b;white-space:nowrap;padding-top:12px">${escapar(importe(d.total))}</td></tr>
</table>
</td></tr></table>
${nota ? `<p style="margin:18px 0 0;font-size:14px;color:#554f59">Nota: ${escapar(nota)}</p>` : ""}
<p style="margin:24px 0 0">Gracias por tu pedido.</p>`;

  const html = marco(d, asunto, `Tu pedido N.º ${d.numero} por ${importe(d.total)}.`, contenido, consulta);
  return { asunto, html, texto };
}

export interface DatosParaTransferir {
  titular: string;
  cuit: string;
  alias: string;
}

/* Los renglones de la transferencia, sólo si está el alias (sin alias no hay a dónde transferir). */
function renglonesDeTransferencia(t: DatosParaTransferir | null | undefined): [string, string][] {
  if (!t || !t.alias.trim()) return [];
  return ([["Alias", t.alias], ["Titular", t.titular], ["CUIT", t.cuit]] as [string, string][])
    .map(([k, v]) => [k, v.trim()] as [string, string])
    .filter(([, v]) => v);
}

export type AvisoDelPedidoWeb = "recibido" | "listo" | "salio" | "retirado" | "cancelado";

export interface DatosDelPedidoWeb {
  aviso: AvisoDelPedidoWeb;
  numero: string; // el de la tienda: «GR-MX35GJYV914»
  receptor: string;
  entrega: "retira" | "envio";
  pagado: boolean; // pagado en la web
  /** Adónde va, si es con envío. */
  destino: string;
  lineas: { nombre: string; cantidad: number; importe: number }[];
  total: number;
  /** Lo que se le devuelve al cancelar un pedido pagado en la web. */
  reintegro: number;
  /** Con transferencia y sin pagar: a dónde transferir (sólo en «recibido»). */
  transferencia?: DatosParaTransferir | null;
  comercio: string;
  domicilio: string;
  telefono: string;
  logo: string;
  respondible: boolean;
}

/*
  Los avisos del pedido de la tienda (decidido con Gross el 27/11: todo
  mail al comprador lo manda el sistema). Uno por paso: lo recibimos,
  está listo para retirar, salió, se canceló. Todos con el detalle, que
  es lo que el comprador quiere ver en el teléfono.
*/
export function armarMailPedidoWeb(d: DatosDelPedidoWeb): { asunto: string; html: string; texto: string } {
  const n = d.numero.trim();
  const nombre = d.receptor && !/consumidor final/i.test(d.receptor) ? d.receptor.trim() : "";
  const saludo = nombre ? `Hola, ${nombre}:` : "Hola:";
  const destino = d.destino.trim();

  let asunto: string;
  let cuerpo: string;
  let cierre: string;
  if (d.aviso === "recibido") {
    asunto = `Recibimos tu pedido ${n}`;
    cuerpo = `Recibimos tu pedido ${n}. ` +
      (d.entrega === "retira" ? "Te avisamos por mail cuando esté listo para retirar." : "Te avisamos por mail cuando salga.");
    cierre = "Gracias por tu compra.";
  } else if (d.aviso === "listo") {
    asunto = `Tu pedido ${n} está listo para retirar`;
    cuerpo = `Tu pedido ${n} ya está listo. Podés pasar a retirarlo por el local` +
      (d.domicilio.trim() ? `, en ${d.domicilio.trim()}.` : ".");
    cierre = "¡Te esperamos!";
  } else if (d.aviso === "salio") {
    asunto = `Tu pedido ${n} salió`;
    cuerpo = `Tu pedido ${n} ya salió${destino ? ` hacia ${destino}` : ""}.`;
    cierre = "Gracias por tu compra.";
  } else if (d.aviso === "retirado") {
    // La constancia de que pagó y retiró: con proforma no hay otro mail (30/11).
    asunto = `Retiraste tu pedido ${n}`;
    cuerpo = `Retiraste tu pedido ${n} en el local. Te dejamos el detalle.`;
    cierre = "¡Gracias por tu compra!";
  } else {
    asunto = `Tu pedido ${n} se canceló`;
    cuerpo = `Cancelamos tu pedido ${n}.` +
      (d.reintegro > 0 ? ` Te devolvemos ${importe(d.reintegro)} por el mismo medio con el que pagaste.` : "");
    cierre = "";
  }
  asunto = `${asunto} · ${d.comercio}`;

  // Cómo se paga, mientras el pedido sigue en pie. Al retirarlo, sólo si quedó pagado.
  const pago = d.aviso === "cancelado" || d.aviso === "salio"
    ? ""
    : d.aviso === "retirado"
    ? (d.pagado ? "Pagado." : "")
    : d.pagado
    ? "Ya está pagado."
    : d.entrega === "retira"
    ? "Lo pagás al retirarlo."
    : "";

  const transferir = d.aviso === "recibido" && !d.pagado ? renglonesDeTransferencia(d.transferencia) : [];

  const pie = [d.comercio, d.domicilio, d.telefono ? `Tel. ${d.telefono}` : ""].filter(Boolean).join(" · ");
  const consulta = d.respondible ? "Si tenés alguna consulta, respondé este mail." : "";

  const texto = [
    saludo, "", cuerpo, "",
    ...d.lineas.map((l) => `${cantidad.format(l.cantidad)} × ${l.nombre}: ${importe(l.importe)}`),
    "", `Total: ${importe(d.total)}`,
    ...(pago ? [pago] : []),
    ...(transferir.length ? ["", "Para transferir:", ...transferir.map(([k, v]) => `${k}: ${v}`)] : []),
    ...(cierre ? ["", cierre] : []),
    "", pie, ...(consulta ? [consulta] : []), "",
  ].join("\n");

  const renglones = d.lineas.map((l) =>
    `<tr><td style="${F};font-size:14px;color:#1f2021;padding:8px 12px 8px 0;border-bottom:1px solid #d1e2e8">${escapar(l.nombre)}` +
    `<div style="font-size:12px;color:#554f59">${escapar(`${cantidad.format(l.cantidad)} u.`)}</div></td>` +
    `<td align="right" style="${F};font-size:14px;color:#1f2021;padding:8px 0;border-bottom:1px solid #d1e2e8;white-space:nowrap;vertical-align:top">${escapar(importe(l.importe))}</td></tr>`
  ).join("\n");

  const contenido = `<p style="margin:0 0 10px">${escapar(saludo)}</p>
<p style="margin:0 0 22px">${escapar(cuerpo)}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f0f5f7;border:1px solid #d1e2e8;border-radius:10px">
<tr><td style="padding:10px 18px 14px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
${renglones}
<tr><td style="${F};font-size:13px;color:#554f59;padding-top:12px">Total</td>
<td align="right" style="${F};font-size:26px;font-weight:bold;color:#8d0b7b;white-space:nowrap;padding-top:12px">${escapar(importe(d.total))}</td></tr>
</table>
</td></tr></table>
${pago ? `<p style="margin:14px 0 0;font-size:14px;color:#554f59">${escapar(pago)}</p>` : ""}
${transferir.length ? cajaDeTransferencia(transferir) : ""}
${cierre ? `<p style="margin:24px 0 0">${escapar(cierre)}</p>` : ""}`;

  const html = marco(d, asunto, cuerpo, contenido, consulta);
  return { asunto, html, texto };
}

export interface DatosDelPedidoNuevo {
  numero: string;
  cliente: string;
  contacto: string;
  entrega: "retira" | "envio";
  destino: string;
  pagado: boolean;
  lineas: { nombre: string; cantidad: number; importe: number }[];
  total: number;
  comercio: string;
  domicilio: string;
  telefono: string;
  logo: string;
}

/*
  El aviso al local de que entró un pedido (pedido de Lucas, 09/12): para
  quien atiende las ventas online. Lo que hace falta para ponerse a
  prepararlo sin abrir el sistema: quién, qué, cómo se entrega y si ya
  está pagado.
*/
export function armarMailPedidoNuevo(d: DatosDelPedidoNuevo): { asunto: string; html: string; texto: string } {
  const n = d.numero.trim();
  const asunto = `Pedido web nuevo ${n} · ${importe(d.total)}`;
  const cliente = d.cliente.trim() || "Sin nombre";
  const entrega = d.entrega === "envio"
    ? `Con envío${d.destino.trim() ? ` a ${d.destino.trim()}` : ""}`
    : "Retira en el local";
  const pago = d.pagado ? "Ya está pagado." : d.entrega === "retira" ? "Lo paga al retirarlo." : "Todavía no está pagado.";
  const cuerpo = `Entró el pedido ${n} en la tienda. Hay que prepararlo.`;
  const datos: [string, string][] = ([
    ["Cliente", cliente],
    ["Contacto", d.contacto.trim()],
    ["Entrega", entrega],
  ] as [string, string][]).filter(([, v]) => v);

  const texto = [
    cuerpo, "",
    ...datos.map(([k, v]) => `${k}: ${v}`), "",
    ...d.lineas.map((l) => `${cantidad.format(l.cantidad)} × ${l.nombre}: ${importe(l.importe)}`),
    "", `Total: ${importe(d.total)}`, pago,
    "",
  ].join("\n");

  const renglonesDatos = datos.map(([k, v]) =>
    `<tr><td style="${F};font-size:13px;color:#554f59;padding:4px 12px 4px 0;white-space:nowrap;vertical-align:top">${escapar(k)}</td>` +
    `<td style="${F};font-size:14px;color:#1f2021;padding:4px 0;font-weight:bold">${escapar(v)}</td></tr>`
  ).join("\n");
  const renglones = d.lineas.map((l) =>
    `<tr><td style="${F};font-size:14px;color:#1f2021;padding:8px 12px 8px 0;border-bottom:1px solid #d1e2e8">${escapar(l.nombre)}` +
    `<div style="font-size:12px;color:#554f59">${escapar(`${cantidad.format(l.cantidad)} u.`)}</div></td>` +
    `<td align="right" style="${F};font-size:14px;color:#1f2021;padding:8px 0;border-bottom:1px solid #d1e2e8;white-space:nowrap;vertical-align:top">${escapar(importe(l.importe))}</td></tr>`
  ).join("\n");

  const contenido = `<p style="margin:0 0 18px">${escapar(cuerpo)}</p>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 18px">
${renglonesDatos}
</table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f0f5f7;border:1px solid #d1e2e8;border-radius:10px">
<tr><td style="padding:10px 18px 14px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
${renglones}
<tr><td style="${F};font-size:13px;color:#554f59;padding-top:12px">Total</td>
<td align="right" style="${F};font-size:26px;font-weight:bold;color:#8d0b7b;white-space:nowrap;padding-top:12px">${escapar(importe(d.total))}</td></tr>
</table>
</td></tr></table>
<p style="margin:14px 0 0;font-size:14px;color:#554f59">${escapar(pago)}</p>`;

  const html = marco(d, asunto, cuerpo, contenido, "");
  return { asunto, html, texto };
}

function cajaDeTransferencia(renglones: [string, string][]): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:18px 0 0;border:1px solid #d1e2e8;border-radius:10px">
<tr><td style="padding:12px 18px">
<div style="${F};font-size:13px;color:#554f59;margin:0 0 6px">Para transferir</div>
${renglones.map(([k, v]) => `<div style="${F};font-size:15px;color:#1f2021">${escapar(k)}: <strong style="word-break:break-all">${escapar(v)}</strong></div>`).join("\n")}
</td></tr></table>`;
}

export type TipoDeNovedad = "reposicion" | "resena" | "bienvenida" | "bienvenida_2" | "carrito" | "visto";

/** Un producto con foto y enlace a la tienda. */
export interface FichaDeProducto {
  nombre: string;
  imagen: string | null;
  enlace: string | null;
}

export interface DatosDeLaNovedad {
  tipo: TipoDeNovedad;
  /** Los productos que se le están por terminar (reposición). */
  productos: string[];
  /** Los productos con foto y botón (bienvenida_2, carrito, visto). */
  fichas?: FichaDeProducto[];
  /** El cupón de la bienvenida, si vino. */
  cupon?: string;
  /** El enlace al carrito (carrito); vacío, va a la tienda. */
  enlaceCarrito?: string;
  /** Primer o segundo recordatorio del carrito. */
  etapa?: 1 | 2;
  /** El enlace para dejar la reseña (reseña). */
  enlaceResena: string;
  /** El botón a la tienda; vacío, sin botón. */
  enlaceTienda: string;
  /** La página de baja, con la clave del contacto. */
  enlaceBaja: string;
  comercio: string;
  domicilio: string;
  telefono: string;
  logo: string;
  respondible: boolean;
}

/* Sólo enlaces web: lo que viene de la configuración no puede meter otra cosa en un href. */
function enlaceSeguro(url: string): string {
  const u = url.trim();
  return /^https:\/\/[^\s"'<>]+$/i.test(u) ? u : "";
}

/*
  Los mails de novedades: «se te está por terminar» y «¿cómo te fue?».
  No llevan nombre ni importes: van a quien compró y dejó su mail, y lo
  único que cuentan es qué compró. Siempre con la baja al pie.
*/
export function armarMailNovedad(d: DatosDeLaNovedad): { asunto: string; html: string; texto: string } {
  const tienda = enlaceSeguro(d.enlaceTienda);
  const resena = enlaceSeguro(d.enlaceResena);
  const baja = enlaceSeguro(d.enlaceBaja);
  const productos = d.productos.map((p) => p.trim()).filter(Boolean);

  const fichas = (d.fichas ?? []).filter((f) => f.nombre.trim());
  const cupon = /^[A-Za-z0-9_-]{1,40}$/.test(d.cupon ?? "") ? d.cupon! : "";

  let asunto: string;
  let cuerpo: string;
  let boton: { texto: string; url: string } | null;
  if (d.tipo === "bienvenida") {
    asunto = "¡Te damos la bienvenida!";
    cuerpo = cupon
      ? "Gracias por sumarte a la tienda. Para tu primera compra, usá este cupón:"
      : "Gracias por sumarte a la tienda. Cuando quieras, pedís online y lo recibís o lo retirás en el local.";
    boton = tienda ? { texto: "Ir a la tienda", url: tienda } : null;
  } else if (d.tipo === "bienvenida_2") {
    asunto = "Lo más elegido este mes";
    cuerpo = "Te mostramos lo que más se llevaron este mes:";
    boton = tienda ? { texto: "Ver toda la tienda", url: tienda } : null;
  } else if (d.tipo === "carrito") {
    const carrito = enlaceSeguro(d.enlaceCarrito ?? "") || tienda;
    asunto = d.etapa === 2 ? "¿Seguís con tu carrito?" : "Te quedó algo en el carrito";
    cuerpo = d.etapa === 2
      ? "Tus productos siguen en el carrito:"
      : "Dejaste estos productos en el carrito. Te los guardamos:";
    boton = carrito ? { texto: "Volver al carrito", url: carrito } : null;
  } else if (d.tipo === "visto") {
    asunto = fichas.length === 1 ? `¿Te sigue interesando ${fichas[0].nombre.trim()}?` : "¿Te sigue interesando?";
    cuerpo = "Lo miraste hace poco en la tienda. Acá lo tenés:";
    boton = null;
  } else if (d.tipo === "reposicion") {
    asunto = productos.length === 1 ? `¿Se te está por terminar ${productos[0]}?` : "¿Se te está por terminar lo que compraste?";
    cuerpo = productos.length === 1
      ? "Según la última compra, ya se te debe estar por terminar. Para que no te quedes sin:"
      : "Según la última compra, ya se te deben estar por terminar. Para que no te quedes sin:";
    boton = tienda ? { texto: "Pedilo en la tienda", url: tienda } : null;
  } else {
    asunto = "¿Cómo te fue con tu compra?";
    cuerpo = "Gracias por tu compra. Si te atendimos bien, nos ayuda mucho que lo cuentes: son dos minutos.";
    boton = resena ? { texto: "Dejar una reseña", url: resena } : null;
  }
  asunto = `${asunto} · ${d.comercio}`;
  const local = d.domicilio.trim() ? `También lo conseguís en el local, en ${d.domicilio.trim()}.` : "";
  const cierre = d.tipo === "reposicion" ? local
    : d.tipo === "carrito" && d.etapa === 2 && d.respondible ? "Si tenés alguna duda, respondé este mail."
    : d.tipo === "resena" ? "¡Gracias!" : "";

  const pie = [d.comercio, d.domicilio, d.telefono ? `Tel. ${d.telefono}` : ""].filter(Boolean).join(" · ");
  const consulta = d.respondible ? "Si tenés alguna consulta, respondé este mail." : "";

  const texto = [
    "Hola:", "", cuerpo,
    ...(d.tipo === "reposicion" ? ["", ...productos.map((p) => `· ${p}`)] : []),
    ...(cupon ? ["", cupon] : []),
    ...(fichas.length ? ["", ...fichas.map((f) => `· ${f.nombre.trim()}${enlaceSeguro(f.enlace ?? "") ? `: ${enlaceSeguro(f.enlace ?? "")}` : ""}`)] : []),
    ...(boton ? ["", `${boton.texto}: ${boton.url}`] : []),
    ...(cierre ? ["", cierre] : []),
    "", pie, ...(consulta ? [consulta] : []),
    ...(baja ? ["", `No quiero recibir más novedades: ${baja}`] : []), "",
  ].join("\n");

  const lista = d.tipo === "reposicion" && productos.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f0f5f7;border:1px solid #d1e2e8;border-radius:10px;margin:0 0 22px">
<tr><td style="padding:6px 18px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
${productos.map((p, i) => `<tr><td style="${F};font-size:15px;color:#1f2021;padding:10px 0;${i < productos.length - 1 ? "border-bottom:1px solid #d1e2e8" : ""}">${escapar(p)}</td></tr>`).join("\n")}
</table>
</td></tr></table>`
    : "";

  const htmlCupon = cupon
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 22px"><tr>
<td style="border:2px dashed #8d0b7b;border-radius:10px;padding:12px 22px;${F};font-size:22px;font-weight:bold;letter-spacing:2px;color:#8d0b7b">${escapar(cupon)}</td>
</tr></table>`
    : "";

  const htmlFichas = fichas.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 22px">
${fichas.map((f, i) => {
      const enlace = enlaceSeguro(f.enlace ?? "");
      const imagen = enlaceSeguro(f.imagen ?? "");
      const nombre = escapar(f.nombre.trim());
      const borde = i < fichas.length - 1 ? "border-bottom:1px solid #d1e2e8;" : "";
      return `<tr>
<td width="76" style="padding:10px 12px 10px 0;${borde}vertical-align:middle">${imagen
        ? `${enlace ? `<a href="${escapar(enlace)}">` : ""}<img src="${escapar(imagen)}" width="64" height="64" alt="" style="display:block;border:0;border-radius:8px;object-fit:cover">${enlace ? "</a>" : ""}`
        : ""}</td>
<td style="padding:10px 0;${borde}vertical-align:middle;${F};font-size:15px;color:#1f2021">${nombre}${enlace
        ? `<div style="margin-top:4px"><a href="${escapar(enlace)}" style="${F};font-size:14px;font-weight:bold;color:#8d0b7b;text-decoration:none">Ver producto</a></div>`
        : ""}</td>
</tr>`;
    }).join("\n")}
</table>`
    : "";

  const htmlBoton = boton
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 22px"><tr>
<td style="background:#8d0b7b;border-radius:8px"><a href="${escapar(boton.url)}" style="display:inline-block;padding:12px 22px;${F};font-size:15px;font-weight:bold;color:#ffffff;text-decoration:none">${escapar(boton.texto)}</a></td>
</tr></table>`
    : "";

  const contenido = `<p style="margin:0 0 10px">Hola:</p>
<p style="margin:0 0 22px">${escapar(cuerpo)}</p>
${lista}
${htmlCupon}
${htmlFichas}
${htmlBoton}
${cierre ? `<p style="margin:0">${escapar(cierre)}</p>` : ""}`;

  const html = marco(d, asunto, cuerpo, contenido, consulta, baja);
  return { asunto, html, texto };
}

export type TipoDeMailDeCuenta =
  | "verificacion" | "contrasena" | "arrepentimiento" | "arrepentimiento_estado" | "compra_programada";

export interface DatosDelMailDeCuenta {
  tipo: TipoDeMailDeCuenta;
  /** El nombre que puso en su cuenta; vacío, «Hola:». */
  nombre: string;
  /** El enlace de un solo uso que mandó la tienda. */
  enlace: string;
  codigo: string;
  pedido: string;
  estado: string;
  fecha: string;
  comercio: string;
  domicilio: string;
  telefono: string;
  logo: string;
  respondible: boolean;
}

/*
  Los mails de cuenta que pide la tienda (POST /mails). No son novedades:
  salen siempre y no llevan baja. El enlace lo arma la tienda y es de un
  solo uso; acá sólo se revisa que sea web.
*/
export function armarMailDeCuenta(d: DatosDelMailDeCuenta): { asunto: string; html: string; texto: string } {
  const nombre = d.nombre.trim();
  const saludo = nombre ? `Hola, ${nombre}:` : "Hola:";
  const enlace = enlaceSeguro(d.enlace);
  const pedido = d.pedido.trim();
  const dePedido = pedido ? ` de la compra ${pedido}` : "";

  let asunto: string;
  let cuerpo: string;
  let botonTexto = "";
  let nota = "";
  let dato: [string, string] | null = null;
  if (d.tipo === "verificacion") {
    asunto = "Confirmá tu correo";
    cuerpo = "Para terminar de crear tu cuenta en la tienda, confirmá tu correo.";
    botonTexto = "Confirmar mi correo";
    nota = "Si no creaste una cuenta, ignorá este mail.";
    if (d.codigo.trim()) dato = ["Tu código", d.codigo.trim()];
  } else if (d.tipo === "contrasena") {
    asunto = "Elegí una contraseña nueva";
    cuerpo = "Pediste cambiar la contraseña de tu cuenta en la tienda.";
    botonTexto = "Elegir una contraseña nueva";
    nota = "El enlace vence en poco tiempo. Si no lo pediste, ignorá este mail: tu contraseña sigue igual.";
  } else if (d.tipo === "arrepentimiento") {
    asunto = "Recibimos tu arrepentimiento";
    cuerpo = `Recibimos tu pedido de arrepentimiento${dePedido}. Te vamos a escribir para coordinar la devolución.`;
    botonTexto = "Ver el trámite";
    if (d.codigo.trim()) dato = ["Número de trámite", d.codigo.trim()];
  } else if (d.tipo === "arrepentimiento_estado") {
    asunto = "Novedades de tu arrepentimiento";
    cuerpo = d.estado.trim()
      ? `Tu pedido de arrepentimiento${dePedido} cambió de estado: ${d.estado.trim()}.`
      : `Hay novedades en tu pedido de arrepentimiento${dePedido}.`;
    botonTexto = "Ver el trámite";
    if (d.codigo.trim()) dato = ["Número de trámite", d.codigo.trim()];
  } else {
    asunto = "Tu compra programada está lista";
    cuerpo = d.fecha.trim()
      ? `Tu compra programada del ${d.fecha.trim()} está lista para confirmar.`
      : "Tu compra programada está lista para confirmar.";
    botonTexto = "Ver mi compra";
  }
  asunto = `${asunto} · ${d.comercio}`;
  const boton = enlace && botonTexto ? { texto: botonTexto, url: enlace } : null;

  const pie = [d.comercio, d.domicilio, d.telefono ? `Tel. ${d.telefono}` : ""].filter(Boolean).join(" · ");
  const consulta = d.respondible ? "Si tenés alguna consulta, respondé este mail." : "";

  const texto = [
    saludo, "", cuerpo,
    ...(dato ? ["", `${dato[0]}: ${dato[1]}`] : []),
    ...(boton ? ["", `${boton.texto}: ${boton.url}`] : []),
    ...(nota ? ["", nota] : []),
    "", pie, ...(consulta ? [consulta] : []), "",
  ].join("\n");

  const contenido = `<p style="margin:0 0 10px">${escapar(saludo)}</p>
<p style="margin:0 0 22px">${escapar(cuerpo)}</p>
${dato ? `<p style="margin:0 0 22px;font-size:14px;color:#554f59">${escapar(dato[0])}<br><strong style="font-size:22px;letter-spacing:2px;color:#8d0b7b">${escapar(dato[1])}</strong></p>` : ""}
${boton ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 22px"><tr>
<td style="background:#8d0b7b;border-radius:8px"><a href="${escapar(boton.url)}" style="display:inline-block;padding:12px 22px;${F};font-size:15px;font-weight:bold;color:#ffffff;text-decoration:none">${escapar(boton.texto)}</a></td>
</tr></table>` : ""}
${nota ? `<p style="margin:0;font-size:13px;color:#554f59">${escapar(nota)}</p>` : ""}`;

  const html = marco(d, asunto, cuerpo, contenido, consulta);
  return { asunto, html, texto };
}

const F = "font-family:Ubuntu,'Segoe UI',Arial,Helvetica,sans-serif";

type DelComercio = Pick<DatosDelMail, "comercio" | "domicilio" | "telefono" | "logo">;

/* La banda magenta con la marca, la línea verde y el pie con los datos del local (y la baja, en los de novedades). */
function marco(d: DelComercio, asunto: string, preheader: string, contenido: string, consulta: string, baja = ""): string {
  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light only">
<title>${escapar(asunto)}</title></head>
<body style="margin:0;padding:0;background:#f0f5f7">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapar(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f0f5f7">
<tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;background:#ffffff;border:1px solid #d1e2e8;border-radius:14px;overflow:hidden">
<tr><td style="background:#8d0b7b;padding:22px 28px">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
<td style="vertical-align:middle"><img src="${escapar(d.logo)}" width="44" height="44" alt="" style="display:block;border:0"></td>
<td style="vertical-align:middle;padding-left:14px;${F};color:#ffffff">
<div style="font-size:11px;letter-spacing:3px;text-transform:uppercase;color:#f3d6ee">Agroveterinaria</div>
<div style="font-size:24px;line-height:1.1;font-weight:bold;letter-spacing:2px;color:#ffffff">GROSS</div>
</td></tr></table>
</td></tr>
<tr><td style="background:#64b32e;height:4px;line-height:4px;font-size:0">&nbsp;</td></tr>
<tr><td style="padding:30px 28px 6px;${F};font-size:15px;line-height:1.6;color:#1f2021">
${contenido}
</td></tr>
<tr><td style="padding:22px 28px 26px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
<td style="border-top:1px solid #d1e2e8;padding-top:16px;${F};font-size:12px;line-height:1.6;color:#554f59">
<strong style="color:#8d0b7b">${escapar(d.comercio)}</strong><br>
${[d.domicilio ? escapar(d.domicilio) : "", d.telefono ? `<span style="white-space:nowrap">Tel. ${escapar(d.telefono)}</span>` : "", consulta ? escapar(consulta) : ""].filter(Boolean).join("<br>")}
${baja ? `<div style="margin-top:12px"><a href="${escapar(baja)}" style="color:#554f59;text-decoration:underline">No quiero recibir más novedades</a></div>` : ""}
</td></tr></table>
</td></tr>
</table>
</td></tr></table>
</body></html>`;
}

/*
  Lo que contestó el servicio de correo, en palabras.

  El caso que más va a aparecer al principio: mientras el dominio no
  esté verificado en Resend, sólo deja mandar a la casilla de la cuenta.
*/
export function errorDelCorreo(status: number, mensaje: string): string {
  if (/only send testing emails|verify a domain/i.test(mensaje)) {
    return "Todavía no se puede mandar a clientes: el dominio no está verificado en Resend. Mientras tanto sólo llega a la casilla de la cuenta de Resend.";
  }
  if (status === 401 || (status === 403 && /api key/i.test(mensaje))) {
    return "Resend no aceptó la clave: revisá RESEND_API_KEY en los secretos del servidor.";
  }
  if (status === 429) return "Se mandaron demasiados mails seguidos. Probá en un minuto.";
  if (status === 422 && /to/i.test(mensaje)) return "Resend no acepta esa dirección de correo. Revisala.";
  return `El servicio de correo no lo mandó (${status}): ${mensaje}`;
}

/** Un PDF de verdad: empieza con %PDF y no es enorme. */
export function pdfValido(bytes: Uint8Array): boolean {
  return bytes.length > 100 && bytes.length <= 4 * 1024 * 1024 &&
    bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
}
