/*
  ─────────────────────────────────────────────────────────────
  El aviso de pedido web nuevo en pantalla (pedido de Lucas, 09/12)

  José atiende las ventas online y vende con PIN en las PC del
  mostrador, sin sesión propia: por eso el cartel es de la PC y no de la
  persona. Cada PC elige si avisa (Mostrador 1 y 2 sí, la caja no), y lo
  que ya se vio en esta PC no vuelve a saltar.

  Lo «visto» se guarda en esta computadora. Si dos PC avisan, cada una
  muestra su cartel; el cartel se va solo en todas apenas alguien pasa
  el pedido a preparado.
  ─────────────────────────────────────────────────────────────
*/

const CLAVE_ACTIVO = 'gross.avisa_pedidos_web'
const CLAVE_VISTOS = 'gross.pedidos_web_vistos'
/** Los vistos que se recuerdan: más que los pedidos de varios días. */
const MAXIMO_VISTOS = 200
/** Un pedido más viejo que esto ya no salta: está en la campanita. */
const VIGENCIA_MS = 24 * 60 * 60 * 1000

export interface PedidoParaAvisar {
  id: string
  numero: string
  estado: string
  recibido_en: string
  cliente_nombre: string | null
  total: number
  entrega: 'retira' | 'envio'
}

/** Los pedidos que todavía nadie empezó a preparar, el más nuevo primero. */
export function porPreparar<T extends PedidoParaAvisar>(pedidos: T[]): T[] {
  return pedidos
    .filter((p) => p.estado === 'recibido')
    .sort((a, b) => b.recibido_en.localeCompare(a.recibido_en))
}

/** Los que tienen que saltar en esta PC: sin preparar, de las últimas 24 horas y sin ver acá. El más viejo primero. */
export function paraAvisar<T extends PedidoParaAvisar>(pedidos: T[], vistos: ReadonlySet<string>, ahora = Date.now()): T[] {
  return porPreparar(pedidos)
    .filter((p) => !vistos.has(p.id) && ahora - new Date(p.recibido_en).getTime() < VIGENCIA_MS)
    .reverse()
}

/** Suma a los vistos y se queda con los últimos, para que no crezca sin fin. */
export function sumarVistos(vistos: readonly string[], nuevos: readonly string[]): string[] {
  const todos = [...vistos.filter((v) => !nuevos.includes(v)), ...nuevos]
  return todos.slice(-MAXIMO_VISTOS)
}

function leer(clave: string): string | null {
  try {
    return localStorage.getItem(clave)
  } catch {
    return null
  }
}

function escribir(clave: string, valor: string | null) {
  try {
    if (valor === null) localStorage.removeItem(clave)
    else localStorage.setItem(clave, valor)
  } catch {
    // Si no se puede guardar, el aviso anda igual hasta que se cierre el sistema.
  }
}

export function avisaEnEstaPc(): boolean {
  return leer(CLAVE_ACTIVO) === 'si'
}

export function guardarAvisaEnEstaPc(si: boolean) {
  escribir(CLAVE_ACTIVO, si ? 'si' : null)
}

export function vistosEnEstaPc(): string[] {
  try {
    const v = JSON.parse(leer(CLAVE_VISTOS) ?? '[]')
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

export function guardarVistos(ids: string[]) {
  escribir(CLAVE_VISTOS, JSON.stringify(ids))
}

/*
  Un aviso corto, dos tonos, armado en el momento: no hace falta un
  archivo de sonido. Si la PC no deja sonar (sin parlantes, o el sistema
  todavía no tuvo ningún clic), el cartel aparece igual.
*/
let contexto: AudioContext | null = null

export function sonarAviso() {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctx) return
    contexto ??= new Ctx()
    const ctx = contexto
    if (ctx.state === 'suspended') void ctx.resume()
    const inicio = ctx.currentTime + 0.05
    ;[880, 1175].forEach((frecuencia, i) => {
      const osc = ctx.createOscillator()
      const vol = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.value = frecuencia
      const t = inicio + i * 0.22
      vol.gain.setValueAtTime(0.0001, t)
      vol.gain.exponentialRampToValueAtTime(0.35, t + 0.02)
      vol.gain.exponentialRampToValueAtTime(0.0001, t + 0.2)
      osc.connect(vol).connect(ctx.destination)
      osc.start(t)
      osc.stop(t + 0.22)
    })
  } catch {
    // Sin sonido, el cartel alcanza.
  }
}
