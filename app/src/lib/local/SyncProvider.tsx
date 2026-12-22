import { createContext, use, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { liveQuery } from 'dexie'
import { db } from '@/lib/local/db'
import { hayDatosLocales } from '@/lib/local/consultas'
import { avisosDeLaCola, borrarCostosGuardados, pendientes, recuperarHuerfanas, sincronizar } from '@/lib/local/sync'
import { useQueryClient } from '@tanstack/react-query'
import { entregarALaCaja, guardarLoQueLlego, ponerseAEscuchar } from '@/lib/local/red'
import type { EntregaALaCaja, MensajeDelLocal } from '@/lib/local/red'
import { alLlegarDeLaRed, cerrarPuntoDeEncuentro, enEscritorio } from '@/lib/escritorio'
import { useConexion } from '@/lib/useConexion'
import { useTerminal } from '@/lib/terminal'
import { supabase } from '@/lib/supabase'
import {
  BaseLocalBloqueada,
  cifrarLoQueQuedoEnClaro,
  obtenerLlave,
  rehacerBaseLocal,
} from '@/lib/local/cifrado'

interface EstadoSync {
  /** Hay copia local utilizable: la terminal puede trabajar sin conexión. */
  listo: boolean
  sincronizando: boolean
  ultimaSync: Date | null
  sinSubir: number
  error: string | null
  enLinea: boolean
  /** Esta terminal es la que escucha a las demás, y está escuchando. */
  escuchando: boolean
  /*
    Cómo le fue a la última entrega a la caja por la red del local.

    Está acá arriba y no escondido adentro de la red porque es lo que
    hay que poder mirar cuando la venta no aparece en la caja: sin esto,
    el 17/09 no hubo nada que revisar.
  */
  entrega: EntregaALaCaja | null
  entregaEn: Date | null
  sincronizar: () => Promise<void>
  /** La llave de la base local no aparece: sin ella no se puede leer ni vender. */
  bloqueada: BaseLocalBloqueada | null
  /** Rehace la base de esta PC desde el servidor. Se niega si hay operaciones sin subir. */
  rehacer: () => Promise<void>
}

const Contexto = createContext<EstadoSync | null>(null)

const INTERVALO_MS = 60_000

export function SyncProvider({ children }: { children: ReactNode }) {
  const { estado: conexion } = useConexion()
  const { terminal } = useTerminal()
  const qc = useQueryClient()

  const [listo, setListo] = useState(false)
  const [sincronizando, setSincronizando] = useState(false)
  const [ultimaSync, setUltimaSync] = useState<Date | null>(null)
  const [sinSubir, setSinSubir] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [escuchando, setEscuchando] = useState(false)
  const [entrega, setEntrega] = useState<EntregaALaCaja | null>(null)
  const [entregaEn, setEntregaEn] = useState<Date | null>(null)
  const [bloqueada, setBloqueada] = useState<BaseLocalBloqueada | null>(null)
  const corriendo = useRef(false)

  const enLinea = conexion === 'en_linea'

  const refrescarPendientes = useCallback(async () => {
    setSinSubir(await pendientes())
  }, [])

  const correr = useCallback(async () => {
    // Una sola sincronización a la vez. Dos en paralelo se pisan los
    // cursores y una de las dos pierde cambios.
    if (corriendo.current || !enLinea) return
    corriendo.current = true
    setSincronizando(true)
    try {
      const r = await sincronizar(terminal?.prefijo)
      setUltimaSync(new Date())
      setError(null)
      setListo(await hayDatosLocales())

      if (terminal) {
        // Deja constancia en el servidor, que es de donde sale la
        // frescura del stock que después consume la tienda online.
        await supabase.rpc('registrar_sincronizacion', {
          p_terminal_id: terminal.id,
          p_direccion: 'completa',
          p_registros_enviados: r.enviadas,
          p_registros_recibidos: r.bajados,
          p_duracion_ms: r.duracion,
          p_resultado: r.fallidas ? 'parcial' : 'ok',
          p_error_mensaje: r.fallidas ? r.trabada?.slice(0, 500) : undefined,
        })
      }
    } catch (e) {
      if (e instanceof BaseLocalBloqueada) setBloqueada(e)
      const mensaje = e instanceof Error ? e.message : 'No se pudo sincronizar.'
      setError(mensaje)

      /*
        Una sincronización que falla también deja constancia en el
        servidor.

        Hasta el 24/09 sólo se avisaba cuando salía bien, y por eso una
        terminal que no podía bajar nada se veía desde el servidor igual
        que una apagada. Así estuvo seis días el CAEA sin llegar a
        ninguna máquina —la bajada se cortaba con un error— sin que
        nadie lo notara. Ahora ese error aparece en La red del local, en
        el diagnóstico, y hace que la tienda online deje de confiar en
        el stock.
      */
      if (terminal) {
        try {
          await supabase.rpc('registrar_sincronizacion', {
            p_terminal_id: terminal.id,
            p_direccion: 'completa',
            p_resultado: 'error',
            p_error_mensaje: mensaje.slice(0, 500),
          })
        } catch {
          // Si tampoco se puede avisar, no hay nada que hacer: es el
          // caso en que no hay servidor del otro lado.
        }
      }
    } finally {
      await refrescarPendientes()
      setSincronizando(false)
      corriendo.current = false
    }
  }, [enLinea, terminal, refrescarPendientes])

  /*
    La base local se abre al arrancar, no la primera vez que alguien
    busca un producto. Si IndexedDB estuviera bloqueado —modo privado,
    permisos, disco lleno— hay que enterarse ahora y decirlo, no cuando
    el vendedor tenga a alguien esperando en el mostrador.
  */
  useEffect(() => {
    let vigente = true
    db.open()
      .then(async () => {
        if (!vigente) return
        // Lo que quedó a medio enviar en la sesión anterior vuelve a la
        // cola. Reenviar es seguro; perder una venta no.
        await recuperarHuerfanas()

        /*
          La llave, al arrancar y no cuando alguien busca un cliente.

          Si no aparece, conviene saberlo antes de que haya un cliente
          esperando en el mostrador, con un aviso que diga qué hacer.
        */
        try {
          await obtenerLlave()
          setBloqueada(null)
          // Lo que las versiones anteriores dejaron en claro se cifra de
          // fondo. Si falla, se reintenta la próxima vez que se abra.
          void cifrarLoQueQuedoEnClaro().catch((e) =>
            console.error('[base local] no se pudo terminar de cifrar', e),
          )
        } catch (e) {
          if (e instanceof BaseLocalBloqueada) setBloqueada(e)
          else throw e
        }

        setListo(await hayDatosLocales())
        await refrescarPendientes()
      })
      .catch((e) => {
        if (!vigente) return
        setError(
          `Esta computadora no puede guardar datos localmente (${
            e instanceof Error ? e.message : e
          }). Sin eso no va a poder trabajar sin conexión.`,
        )
      })
    return () => {
      vigente = false
    }
  }, [refrescarPendientes])

  /*
    El contador de pendientes se sigue solo desde la base local.

    Antes se refrescaba dentro de la sincronización, que no corre cuando
    no hay conexión — es decir, dejaba de actualizarse exactamente
    cuando más importa. El vendedor guardaba una venta sin internet y el
    indicador seguía diciendo que no había nada esperando.
  */
  useEffect(() => {
    const sub = liveQuery(() => pendientes()).subscribe({
      next: setSinSubir,
      error: () => {},
    })
    return () => sub.unsubscribe()
  }, [])

  useEffect(() => {
    if (!enLinea) return
    correr()
    const timer = setInterval(correr, INTERVALO_MS)
    return () => clearInterval(timer)
  }, [enLinea, correr])

  /*
    ─────────────────────────────────────────────────────────────
    La red del local

    Todo lo de acá abajo corre JUSTAMENTE cuando lo de arriba no puede:
    sin internet. Es lo que hace que la venta que arma un vendedor
    llegue igual a la caja, que es lo único que faltaba para que "el
    mostrador funciona sin conexión" se cumpla entero.
    ─────────────────────────────────────────────────────────────
  */

  useEffect(() => {
    borrarCostosGuardados().catch((e) => console.error('No se pudieron borrar los costos guardados en la PC:', e))
  }, [])

  // La terminal de la caja se pone a escuchar y queda escuchando: no
  // depende de que haya o no internet, porque el día que se corte no
  // hay quien la prenda.
  //
  // Depende de si escucha y no del objeto de la terminal: cada pantalla
  // que la consulta con internet la refresca, y reiniciar la escucha por
  // eso la dejaba muerta —el puerto seguía tomado al reabrir—. Pasó en el
  // local el 01/10: la caja dejó de escuchar al volver internet.
  const esPuntoDeEncuentro = !!terminal?.es_punto_de_encuentro
  useEffect(() => {
    if (!enEscritorio || !esPuntoDeEncuentro) return

    let vigente = true
    ponerseAEscuchar()
      .then(() => {
        if (vigente) setEscuchando(true)
      })
      .catch((e) => {
        // No se pisa el error de sincronización: son dos cosas
        // distintas y el de arriba es más urgente.
        console.error('No se pudo abrir el punto de encuentro:', e)
        if (vigente) setEscuchando(false)
      })

    return () => {
      vigente = false
      void cerrarPuntoDeEncuentro()
      setEscuchando(false)
    }
  }, [esPuntoDeEncuentro])

  // Y atiende lo que le mandan las demás.
  useEffect(() => {
    if (!enEscritorio || !esPuntoDeEncuentro) return

    let soltar: (() => void) | null = null
    let vigente = true

    alLlegarDeLaRed((mensaje) => {
      // La venta que llega se muestra ya, sin esperar el repaso de la
      // cola de la caja, que es cada ocho segundos.
      void guardarLoQueLlego(mensaje as MensajeDelLocal).then((n) => {
        if (n) void qc.invalidateQueries({ queryKey: ['cola-caja'] })
      })
    }).then((f) => {
      if (vigente) soltar = f
      else f()
    })

    return () => {
      vigente = false
      soltar?.()
    }
  }, [esPuntoDeEncuentro])

  /*
    Los mostradores le entregan a la caja lo que todavía no pudieron
    subir. Se intenta siempre, con o sin internet: con conexión no hay
    nada pendiente y no cuesta nada, y sin conexión es el único camino.

    Un fallo acá no se muestra en pantalla. Que la caja esté apagada es
    normal —de noche, por ejemplo— y no es algo que el vendedor tenga
    que resolver: la venta ya está guardada y va a subir igual cuando
    vuelva internet.
  */
  useEffect(() => {
    if (!enEscritorio || !terminal || terminal.es_punto_de_encuentro) return

    /*
      El resultado se guarda SIEMPRE, salga bien o mal.

      Un fallo no interrumpe al vendedor —que la caja esté apagada de
      noche es normal, y la venta va a subir igual cuando vuelva
      internet—, pero tiene que quedar a la vista en algún lado. Hasta
      el 17/09 se descartaba con un catch vacío, y el día que la venta
      no llegó a la caja no había ni un dato para mirar.
    */
    const entregar = () =>
      entregarALaCaja(terminal)
        .then((r) => {
          setEntrega(r)
          setEntregaEn(new Date())
        })
        .catch((e) => {
          setEntrega({
            estado: 'no_contesta',
            esperando: 0,
            motivo: e instanceof Error ? e.message : String(e),
          })
          setEntregaEn(new Date())
        })

    /*
      Una entrega por vez. Si se pide otra mientras sale una, se hace al
      terminar: dos a la vez mandarían lo mismo dos veces.
    */
    let enCurso = false
    let otraVez = false
    const entregarUnaPorVez = () => {
      if (enCurso) {
        otraVez = true
        return
      }
      enCurso = true
      entregar().finally(() => {
        enCurso = false
        if (otraVez) {
          otraVez = false
          entregarUnaPorVez()
        }
      })
    }

    /*
      Y apenas el vendedor manda la venta, sin esperar al minuto.

      Dos intentos: al segundo y medio, que es lo normal, y a los
      catorce. El segundo es para cuando internet se acaba de cortar y
      todavía no se sabe: el mostrador primero intenta subir la venta al
      servidor, y ese intento puede tardar doce segundos en rendirse.
      Mientras tanto la venta no sale, para que no viaje a medias. Con el
      corte ya conocido, ese intento falla en el acto (lib/cortacircuito.ts):
      hasta el 16/10 cada quince segundos le tocaba a alguien esperar los
      doce, y la venta llegaba a los catorce.
    */
    let pronto: ReturnType<typeof setTimeout> | undefined
    let despues: ReturnType<typeof setTimeout> | undefined
    const alEncolar = () => {
      clearTimeout(pronto)
      clearTimeout(despues)
      pronto = setTimeout(entregarUnaPorVez, 1500)
      despues = setTimeout(entregarUnaPorVez, 14_000)
    }
    avisosDeLaCola.addEventListener('encolada', alEncolar)

    entregarUnaPorVez()
    const timer = setInterval(entregarUnaPorVez, INTERVALO_MS)
    return () => {
      clearInterval(timer)
      clearTimeout(pronto)
      clearTimeout(despues)
      avisosDeLaCola.removeEventListener('encolada', alEncolar)
    }
  }, [terminal])

  // Al volver la conexión se sincroniza enseguida: lo que se vendió sin
  // internet no puede quedar esperando al próximo ciclo.
  useEffect(() => {
    function alVolver() {
      void correr()
    }
    window.addEventListener('online', alVolver)
    return () => window.removeEventListener('online', alVolver)
  }, [correr])

  const rehacer = useCallback(async () => {
    await rehacerBaseLocal()
    await obtenerLlave()
    setBloqueada(null)
    setListo(false)
    await correr()
  }, [correr])

  const valor = useMemo(
    () => ({
      listo,
      sincronizando,
      ultimaSync,
      sinSubir,
      error,
      enLinea,
      escuchando,
      entrega,
      entregaEn,
      sincronizar: correr,
      bloqueada,
      rehacer,
    }),
    [
      listo,
      sincronizando,
      ultimaSync,
      sinSubir,
      error,
      enLinea,
      escuchando,
      entrega,
      entregaEn,
      correr,
      bloqueada,
      rehacer,
    ],
  )

  return <Contexto value={valor}>{children}</Contexto>
}

export function useSync() {
  const ctx = use(Contexto)
  if (!ctx) throw new Error('useSync debe usarse dentro de SyncProvider')
  return ctx
}
