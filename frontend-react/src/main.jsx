import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import ErrorBoundary from './components/ErrorBoundary.jsx'
import { instalarModoDeSeleccion } from './lib/modoDeSeleccion.js'
// El último: ocupa el lugar del <style> que insertaba el CDN de Tailwind, tras el CSS de la app.
import './tailwind-congelado.css'

// Sello de LIVE-RELOAD: solo en modo desarrollo (dev server). En el APK de
// obra vite compila con DEV=false y el sello desaparece — antes era un texto
// fijo que salía SIEMPRE y mentía sobre desde dónde cargaba la app.
;(() => {
  if (!import.meta.env.DEV) return
  const ID = '__live_badge__'
  if (typeof document === 'undefined' || document.getElementById(ID)) return
  const b = document.createElement('div')
  b.id = ID
  b.textContent = '🟢 LIVE-RELOAD · ' + new Date().toLocaleTimeString()
  b.style.cssText = 'position:fixed;top:0;left:50%;transform:translateX(-50%);z-index:2147483647;background:#16a34a;color:#fff;font:bold 12px monospace;padding:3px 10px;border-radius:0 0 8px 8px;pointer-events:none'
  document.body.appendChild(b)
})()

// Clic en un NWC/NWD = el elemento, como en Navisworks; frentes solo de Revit, como siempre (docs/rendimiento/11).
instalarModoDeSeleccion(window)

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary scope="app">
      <App />
    </ErrorBoundary>
  </StrictMode>,
)
