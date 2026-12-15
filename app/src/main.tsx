import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import { ErrorDePantalla } from '@/components/ErrorDePantalla'
import './index.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorDePantalla completa>
      <App />
    </ErrorDePantalla>
  </StrictMode>,
)
