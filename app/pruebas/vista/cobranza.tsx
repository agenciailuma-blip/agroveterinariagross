import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import ModalCobranza from '@/components/ModalCobranza'
import type { MedioPago } from '@/lib/api/precios'
import '@/index.css'

/*
  La ventana de cobranza de la cuenta corriente, sin iniciar sesión y con
  datos inventados. ?saldo=-1500 para un cliente con saldo a favor,
  ?saldo=0 para uno sin deuda. «Emitir el recibo» no hace nada acá.
*/

const saldo = Number(new URLSearchParams(location.search).get('saldo') ?? '12000')

function medio(id: string, nombre: string, tipo: string, afecta_caja: boolean, orden: number): MedioPago {
  return { id, nombre, tipo, lista_precio_id: null, admite_cuotas: false, cuotas_maximas: 1, afecta_caja, orden, activo: true, medio_pago_cuota: [] }
}

const cliente = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } })
cliente.setQueryData(['precios'], {
  listas: [],
  medios: [
    medio('ef', 'Efectivo', 'efectivo', true, 1),
    medio('tr', 'Transferencia', 'transferencia', false, 2),
    medio('ch', 'Cheque', 'cheque', false, 3),
  ],
})

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={cliente}>
    <ModalCobranza
      cliente={{ id: 'x', nombre: 'Juan Pérez (inventado)' }}
      saldo={saldo}
      cajaId="caja-de-prueba"
      onListo={() => {}}
      onCancelar={() => {}}
    />
  </QueryClientProvider>,
)
