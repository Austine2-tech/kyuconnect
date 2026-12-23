import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'

// After a new release, an open tab may ask for a module file that no longer exists. Reload once.
window.addEventListener('vite:preloadError', () => {
  try {
    if (Date.now() - Number(window.sessionStorage.getItem('kyu_reloaded') || 0) < 60000) return
    window.sessionStorage.setItem('kyu_reloaded', String(Date.now()))
  } catch {
    return
  }
  window.location.reload()
})

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
