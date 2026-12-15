import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '@/auth/AuthProvider'
import { confirmar } from '@/components/Dialogo'
import EncabezadoOrdenable from '@/components/EncabezadoOrdenable'
import Paginador from '@/components/Paginador'
import {
  conTotales,
  guardarCategoria,
  listarCategorias,
  moverProductos,
  posiblesMadres,
  quitarCategoria,
} from '@/lib/api/categorias'
import type { CategoriaEnArbol } from '@/lib/api/categorias'
import { enCastellano } from '@/lib/errores'
import { ordenarFilas } from '@/lib/orden'
import type { Columnas } from '@/lib/orden'
import { numero } from '@/lib/tipos'
import { useOrdenElegido } from '@/lib/useOrden'
import { usePaginaEnPantalla } from '@/lib/usePagina'
import { boton, botonChico, campo } from '@/estilos'

/*
  Categorías — el árbol del catálogo.

  Pedido de Lucas (audio del 15/12): armar «Alimentos» → «Alimento seco»,
  «Alimento húmedo». Antes una categoría sólo se creaba con el «+» de la
  ficha del producto, sin madre, sin poder renombrarla ni ordenarla.

  Dos niveles: categoría y subcategoría. Filtrar por una categoría trae
  también lo de sus subcategorías, y una subcategoría sin aviso de stock
  ni días de reposición propios usa los de su madre.

  La tienda recibe las categorías solas; la barra de arriba de la tienda
  se arma aparte, en su propio administrador.
*/

interface Formulario {
  nombre: string
  padreId: string
  orden: string
}

/*
  El orden de la tabla sin romper el árbol: las principales se ordenan
  por la columna elegida y cada una lleva sus subcategorías debajo,
  ordenadas igual. Sin columna elegida, el orden cargado a mano.
*/
function ordenarArbol(filas: CategoriaEnArbol[], orden: ReturnType<typeof useOrdenElegido>['orden'], columnas: Columnas<CategoriaEnArbol>) {
  if (!orden) return filas
  const principales = ordenarFilas(
    filas.filter((f) => f.nivel === 0),
    orden,
    columnas,
  )
  const salida: CategoriaEnArbol[] = []
  const agregar = (madre: CategoriaEnArbol) => {
    salida.push(madre)
    for (const h of ordenarFilas(
      filas.filter((f) => f.padre_id === madre.id),
      orden,
      columnas,
    ))
      agregar(h)
  }
  principales.forEach(agregar)
  // Por si quedó alguna colgada de una madre que no está en la lista.
  for (const f of filas) if (!salida.includes(f)) salida.push(f)
  return salida
}

function CamposDeCategoria({
  valor,
  onCambio,
  madres,
  conOrden,
  bloqueaMadre,
  autoFoco,
}: {
  valor: Formulario
  onCambio: (v: Formulario) => void
  madres: CategoriaEnArbol[]
  conOrden: boolean
  /** Por qué no se puede poner dentro de otra (tiene subcategorías). */
  bloqueaMadre?: string | null
  autoFoco?: boolean
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,2fr)_6rem]">
      <label className="block">
        <span className="mb-1 block text-xs font-medium text-piedra-600">Nombre</span>
        <input
          value={valor.nombre}
          onChange={(e) => onCambio({ ...valor, nombre: e.target.value })}
          className={campo}
          placeholder="Por ejemplo, Alimento seco"
          autoFocus={autoFoco}
          maxLength={80}
        />
      </label>
      <label className="block">
        <span className="mb-1 block text-xs font-medium text-piedra-600">Va dentro de</span>
        <select
          value={valor.padreId}
          onChange={(e) => onCambio({ ...valor, padreId: e.target.value })}
          disabled={!!bloqueaMadre}
          className={`${campo} disabled:bg-piedra-50 disabled:text-piedra-400`}
        >
          <option value="">Es una categoría principal</option>
          {madres.map((m) => (
            <option key={m.id} value={m.id}>
              {m.nombre}
            </option>
          ))}
        </select>
        {bloqueaMadre && <span className="mt-1 block text-xs text-piedra-500">{bloqueaMadre}</span>}
      </label>
      {conOrden && (
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-piedra-600">Orden</span>
          <input
            type="number"
            step="1"
            value={valor.orden}
            onChange={(e) => onCambio({ ...valor, orden: e.target.value })}
            className={`${campo} text-right tabular-nums`}
          />
          <span className="mt-1 block text-xs text-piedra-400">Va primero el número más chico</span>
        </label>
      )}
    </div>
  )
}

export default function Categorias() {
  const { tienePermiso } = useAuth()
  const qc = useQueryClient()
  const puede = tienePermiso('productos.editar')

  const categorias = useQuery({ queryKey: ['categorias'], queryFn: listarCategorias })
  const arbol = useMemo(() => conTotales(categorias.data ?? []), [categorias.data])

  const elegido = useOrdenElegido('categorias')
  const columnas: Columnas<CategoriaEnArbol> = {
    nombre: (c) => c.nombre,
    productos: (c) => c.productosConSubcategorias,
    orden: (c) => c.orden,
  }
  const ordenadas = useMemo(
    () => ordenarArbol(arbol, elegido.orden, columnas),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [arbol, elegido.orden],
  )
  const enPantalla = usePaginaEnPantalla('categorias', ordenadas, [elegido.orden])

  const [nueva, setNueva] = useState<Formulario | null>(null)
  const [editando, setEditando] = useState<{ id: string; valor: Formulario } | null>(null)
  const [pasando, setPasando] = useState<{ id: string; destino: string } | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  // El cartel sale arriba: si la acción fue más abajo en la lista, se lleva a la vista.
  const carteles = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (aviso || error) carteles.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' })
  }, [aviso, error])

  function listo(mensaje: string) {
    setAviso(mensaje)
    setError(null)
    setTimeout(() => setAviso(null), 5000)
    // El árbol se ve en la ficha, en los filtros de Productos y en Avisos.
    qc.invalidateQueries({ queryKey: ['categorias'] })
    qc.invalidateQueries({ queryKey: ['referencias'] })
    qc.invalidateQueries({ queryKey: ['productos'] })
    qc.invalidateQueries({ queryKey: ['avisos-categorias'] })
  }
  const fallo = (e: unknown) => setError(enCastellano(e, 'No se pudo guardar la categoría.'))

  const crear = useMutation({
    mutationFn: (f: Formulario) => guardarCategoria({ nombre: f.nombre, padreId: f.padreId || null }),
    onSuccess: (_id, f) => {
      setNueva(null)
      listo(`Categoría «${f.nombre.trim()}» creada.`)
    },
    onError: fallo,
  })

  const guardar = useMutation({
    mutationFn: ({ id, valor }: { id: string; valor: Formulario }) =>
      guardarCategoria({
        id,
        nombre: valor.nombre,
        padreId: valor.padreId || null,
        orden: valor.orden.trim() === '' ? null : Math.round(Number(valor.orden)),
      }),
    onSuccess: () => {
      setEditando(null)
      listo('Cambios guardados.')
    },
    onError: fallo,
  })

  const quitar = useMutation({
    mutationFn: async ({ id, destino }: { id: string; destino: string | null }) => {
      const pasados = destino ? await moverProductos(id, destino) : 0
      await quitarCategoria(id)
      return pasados
    },
    onSuccess: (pasados, { id }) => {
      setPasando(null)
      const nombre = arbol.find((c) => c.id === id)?.nombre ?? ''
      listo(
        pasados
          ? `${numero.format(pasados)} ${pasados === 1 ? 'producto pasó' : 'productos pasaron'} de categoría y «${nombre}» se quitó.`
          : `Categoría «${nombre}» quitada.`,
      )
    },
    onError: (e) => {
      // Si los productos ya pasaron y lo que falló fue quitarla, la lista tiene que mostrarlo.
      qc.invalidateQueries({ queryKey: ['categorias'] })
      fallo(e)
    },
  })

  const formularioNueva = useRef<HTMLFormElement>(null)
  function abrirNueva(padreId: string) {
    setEditando(null)
    setPasando(null)
    setError(null)
    setNueva({ nombre: '', padreId, orden: '' })
    setTimeout(() => formularioNueva.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' }), 0)
  }

  function abrirEdicion(c: CategoriaEnArbol) {
    setPasando(null)
    setNueva(null)
    setError(null)
    setEditando({ id: c.id, valor: { nombre: c.nombre, padreId: c.padre_id ?? '', orden: String(c.orden) } })
  }

  async function pedirQuitar(c: CategoriaEnArbol) {
    setEditando(null)
    setError(null)
    if (c.subcategorias > 0) {
      setError(
        `«${c.nombre}» tiene ${c.subcategorias === 1 ? 'una subcategoría' : `${c.subcategorias} subcategorías`}: primero quitalas o ponelas en otra.`,
      )
      return
    }
    if (c.productos > 0) {
      setPasando({ id: c.id, destino: '' })
      return
    }
    const ok = await confirmar({
      titulo: `¿Quitar «${c.nombre}»?`,
      detalle: 'No tiene productos. Deja de aparecer en el sistema y en la tienda.',
      aceptar: 'Quitar',
      peligro: true,
    })
    if (ok) quitar.mutate({ id: c.id, destino: null })
  }

  const madresParaNueva = posiblesMadres(arbol)
  const ocupado = crear.isPending || guardar.isPending || quitar.isPending

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-tinta">Categorías</h1>
          <p className="text-sm text-piedra-500">
            Cada categoría puede tener subcategorías: «Alimentos» → «Alimento seco». Al filtrar por una categoría
            aparecen también los productos de sus subcategorías.
          </p>
        </div>
        {puede && !nueva && (
          <button
            onClick={() => abrirNueva('')}
            className={boton.principal}
          >
            Nueva categoría
          </button>
        )}
      </div>

      <div ref={carteles} className="scroll-mt-4 space-y-2 empty:hidden">
        {aviso && (
          <p className="rounded-lg bg-verde-50 px-3 py-2 text-sm text-verde-800 ring-1 ring-verde-200">{aviso}</p>
        )}
        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200">{error}</p>}
      </div>

      {nueva && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (nueva.nombre.trim()) crear.mutate(nueva)
          }}
          ref={formularioNueva}
          className="scroll-mt-4 space-y-3 rounded-xl bg-white p-4 shadow-sm ring-1 ring-borde"
        >
          <h2 className="font-semibold text-tinta">{nueva.padreId ? 'Nueva subcategoría' : 'Nueva categoría'}</h2>
          <CamposDeCategoria valor={nueva} onCambio={setNueva} madres={madresParaNueva} conOrden={false} autoFoco />
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={!nueva.nombre.trim() || ocupado} className={boton.principal}>
              {crear.isPending ? 'Creando…' : 'Crear'}
            </button>
            <button type="button" onClick={() => setNueva(null)} className={boton.suave}>
              Cancelar
            </button>
          </div>
        </form>
      )}

      <section className="overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-borde">
        {categorias.isPending ? (
          <p className="px-4 py-3 text-sm text-piedra-400">Cargando…</p>
        ) : categorias.isError ? (
          <div className="flex flex-wrap items-center gap-3 px-4 py-3">
            <p className="text-sm text-red-700">{enCastellano(categorias.error, 'No se pudieron traer las categorías.')}</p>
            <button onClick={() => categorias.refetch()} className={botonChico.secundario}>
              Reintentar
            </button>
          </div>
        ) : !arbol.length ? (
          <p className="px-4 py-3 text-sm text-piedra-500">Todavía no hay categorías cargadas.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="border-b border-borde bg-piedra-50 text-left text-xs text-piedra-500">
              <tr>
                <EncabezadoOrdenable columna="nombre" orden={elegido} className="px-4 py-2 font-medium">
                  Categoría
                </EncabezadoOrdenable>
                <EncabezadoOrdenable columna="productos" orden={elegido} className="w-24 px-3 py-2 text-right font-medium" derecha>
                  Productos
                </EncabezadoOrdenable>
                <EncabezadoOrdenable
                  columna="orden"
                  orden={elegido}
                  className="hidden w-20 px-3 py-2 text-right font-medium sm:table-cell"
                  derecha
                >
                  Orden
                </EncabezadoOrdenable>
                {puede && (
                  <th className="hidden px-3 py-2 sm:table-cell">
                    <span className="sr-only">Acciones</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-piedra-100">
              {enPantalla.filas.map((c) => {
                const acciones = puede && editando?.id !== c.id && pasando?.id !== c.id && (
                  <div className="flex flex-wrap gap-2 sm:flex-nowrap sm:justify-end">
                    <button onClick={() => abrirEdicion(c)} disabled={ocupado} className={botonChico.secundario}>
                      Editar
                    </button>
                    {c.nivel === 0 && (
                      <button onClick={() => abrirNueva(c.id)} disabled={ocupado} className={botonChico.suave}>
                        + Subcategoría
                      </button>
                    )}
                    <button onClick={() => pedirQuitar(c)} disabled={ocupado} className={botonChico.suave}>
                      Quitar
                    </button>
                  </div>
                )
                const destinos = arbol.filter((x) => x.id !== c.id)
                return (
                  <Fragment key={c.id}>
                    <tr className="align-top">
                      <td className="w-full px-4 py-2.5">
                        <div className={`min-w-0 ${c.nivel > 0 ? 'border-l-2 border-piedra-200 pl-3' : ''}`}>
                          <p className={`break-words text-tinta ${c.nivel === 0 ? 'font-medium' : ''}`}>{c.nombre}</p>
                          {c.nivel === 0 && c.subcategorias > 0 && (
                            <p className="text-xs text-piedra-500">
                              {c.subcategorias === 1 ? '1 subcategoría' : `${c.subcategorias} subcategorías`}
                            </p>
                          )}
                          {/* En el teléfono las acciones van debajo del nombre: una columna más se iría al costado. */}
                          {acciones && <div className="mt-2 sm:hidden">{acciones}</div>}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-tinta">
                        {numero.format(c.productosConSubcategorias)}
                      </td>
                      <td className="hidden px-3 py-2.5 text-right tabular-nums text-piedra-500 sm:table-cell">
                        {c.orden}
                      </td>
                      {puede && <td className="hidden px-3 py-2 whitespace-nowrap sm:table-cell">{acciones}</td>}
                    </tr>

                    {/* Los formularios van debajo y a todo el ancho: en la fila se irían hacia el costado. */}
                    {editando?.id === c.id && (
                      <tr>
                        <td colSpan={4} className="px-4 pb-3">
                          <form
                            onSubmit={(e) => {
                              e.preventDefault()
                              if (editando.valor.nombre.trim()) guardar.mutate(editando)
                            }}
                            className="space-y-3 rounded-lg bg-piedra-50 p-3 ring-1 ring-borde"
                          >
                            <CamposDeCategoria
                              valor={editando.valor}
                              onCambio={(valor) => setEditando({ id: c.id, valor })}
                              madres={posiblesMadres(arbol, c.id)}
                              conOrden
                              autoFoco
                              bloqueaMadre={
                                c.subcategorias > 0
                                  ? 'Tiene subcategorías: sigue siendo principal.'
                                  : null
                              }
                            />
                            <div className="flex flex-wrap gap-2">
                              <button
                                type="submit"
                                disabled={!editando.valor.nombre.trim() || ocupado}
                                className={botonChico.principal}
                              >
                                {guardar.isPending ? 'Guardando…' : 'Guardar'}
                              </button>
                              <button type="button" onClick={() => setEditando(null)} className={botonChico.suave}>
                                Cancelar
                              </button>
                            </div>
                          </form>
                        </td>
                      </tr>
                    )}

                    {pasando?.id === c.id && (
                      <tr>
                        <td colSpan={4} className="px-4 pb-3">
                          <div className="space-y-3 rounded-lg bg-piedra-50 p-3 ring-1 ring-borde">
                            <p className="text-sm text-tinta">
                              «{c.nombre}» tiene {numero.format(c.productos)}{' '}
                              {c.productos === 1 ? 'producto' : 'productos'}. Para quitarla, pasalos a otra categoría.
                            </p>
                            <label className="block sm:w-80">
                              <span className="mb-1 block text-xs font-medium text-piedra-600">Pasarlos a</span>
                              <select
                                value={pasando.destino}
                                onChange={(e) => setPasando({ id: c.id, destino: e.target.value })}
                                className={campo}
                              >
                                <option value="">Elegí una categoría</option>
                                {destinos.map((d) => (
                                  <option key={d.id} value={d.id}>
                                    {d.ruta}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <div className="flex flex-wrap gap-2">
                              <button
                                onClick={async () => {
                                  const destino = arbol.find((d) => d.id === pasando.destino)
                                  const ok = await confirmar({
                                    titulo: `¿Pasar los productos a «${destino?.ruta ?? ''}» y quitar «${c.nombre}»?`,
                                    detalle: `${numero.format(c.productos)} ${c.productos === 1 ? 'producto pasa' : 'productos pasan'} a la otra categoría. «${c.nombre}» deja de aparecer en el sistema y en la tienda.`,
                                    aceptar: 'Pasar y quitar',
                                    peligro: true,
                                  })
                                  if (ok) quitar.mutate({ id: c.id, destino: pasando.destino })
                                }}
                                disabled={!pasando.destino || ocupado}
                                className={botonChico.principal}
                              >
                                {quitar.isPending ? 'Pasando…' : 'Pasar y quitar'}
                              </button>
                              <button onClick={() => setPasando(null)} className={botonChico.suave}>
                                Cancelar
                              </button>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
        )}
        <Paginador pagina={enPantalla.pagina} total={enPantalla.total} className="border-t border-borde px-4 py-2" />
      </section>

      <p className="text-xs text-piedra-500">
        La tienda recibe las categorías nuevas sola. Para que una aparezca en la barra de arriba de la tienda, se agrega
        desde el administrador de la tienda.
      </p>
    </div>
  )
}
