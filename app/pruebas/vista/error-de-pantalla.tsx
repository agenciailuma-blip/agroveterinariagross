import { createRoot } from 'react-dom/client'
import { ErrorDePantalla } from '@/components/ErrorDePantalla'
import '@/index.css'

/*
  Una pantalla que se rompe al dibujarse, como la del Mostrador 1 el
  15/12, para mirar el cartel sin iniciar sesión. Se guarda una venta a
  medio armar de mentira para ver que «Empezar de cero» la borra.
*/

// Sólo la primera vez en la pestaña: después de «Empezar de cero» se tiene que ver que no quedó nada.
if (!sessionStorage.getItem('vista-error-ya')) {
  sessionStorage.setItem('vista-error-ya', 'si')
  localStorage.setItem('gross.venta-en-curso', JSON.stringify([{ id: 'x', descripcion: 'Renglón de prueba' }]))
}

function PantallaRota(): never {
  const venta = undefined as unknown as { cliente: { nombre: string } }
  throw new TypeError(`Cannot read properties of undefined (reading '${venta?.cliente ?? 'cliente'}')`)
}

const completa = new URLSearchParams(location.search).has('completa')

createRoot(document.getElementById('root')!).render(
  completa ? (
    <ErrorDePantalla completa>
      <PantallaRota />
    </ErrorDePantalla>
  ) : (
    <div className="flex min-h-screen">
      <aside className="hidden w-56 shrink-0 bg-marca-950 p-4 text-sm text-white md:block">Menú (sigue andando)</aside>
      <main className="flex-1 p-4 md:p-6">
        <p className="mb-2 text-xs text-piedra-400">
          Guardado en esta PC: {localStorage.getItem('gross.venta-en-curso') ? 'hay una venta a medio armar' : 'nada'}
        </p>
        <ErrorDePantalla reiniciarCon="/ventas">
          <PantallaRota />
        </ErrorDePantalla>
      </main>
    </div>
  ),
)
