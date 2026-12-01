/*
  Desde cierto importe, una factura necesita saber quién compra.

  ARCA rechaza la factura B de $10.000.000 o más sin documento, y el cobro
  ya había pasado: la venta quedaba cobrada y sin factura (30/11). Se pide
  antes. Sólo toca a la factura; la proforma sale igual. La A ya exige CUIT.

  Si ARCA cambia el importe, se cambia acá.
*/
export const IMPORTE_QUE_PIDE_COMPRADOR = 10_000_000

interface Comprador {
  numero_documento: string | null
  tipo_documento_id: number | null
}

// El «sin identificar» de ARCA. Con ese tipo rechaza aunque haya número.
const SIN_IDENTIFICAR = 99

/** `total` con percepción. Sin saber quién es el cliente, no frena nada. */
export function faltaElComprador(total: number, cliente: Comprador | null | undefined): boolean {
  if (!cliente) return false
  const alCentavo = Math.round(total * 100) / 100
  if (alCentavo < IMPORTE_QUE_PIDE_COMPRADOR) return false
  // Hacen falta el tipo y el número, que es lo que lee la factura. Un
  // número vacío o en cero es no tenerlo.
  return (
    (cliente.tipo_documento_id ?? SIN_IDENTIFICAR) === SIN_IDENTIFICAR ||
    !/[1-9]/.test(cliente.numero_documento ?? '')
  )
}

export const FALTA_EL_COMPRADOR = 'Para facturar desde $10.000.000 hace falta el DNI o CUIT del comprador.'

/*
  Lo que dice el cobro, que no puede cambiar de comprador. A Consumidor
  Final no se le carga un documento: las facturas siguientes saldrían a
  ese nombre.
*/
export function avisoEnElCobro(cliente: { codigo: string | null }, hayProforma: boolean) {
  const salida =
    cliente.codigo === 'CF'
      ? 'Rehacé la venta en el mostrador eligiendo al comprador.'
      : 'Cargale el tipo y el número de documento en su ficha de Clientes.'
  return `${FALTA_EL_COMPRADOR} ${salida}${hayProforma ? ' O elegí Proforma.' : ''}`
}

/** La pregunta del mostrador. De entrada, el cursor queda en elegir al comprador. */
export const preguntaPorElComprador = {
  titulo: 'Falta el DNI o CUIT del comprador',
  detalle: `${FALTA_EL_COMPRADOR}\nSi no está cargado, dalo de alta en Clientes: la venta queda armada.`,
  aceptar: 'Seguir sin factura',
  cancelar: 'Elegir el comprador',
  soloConBoton: true,
}
