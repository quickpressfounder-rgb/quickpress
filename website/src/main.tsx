import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { initWebsiteSentry, WebsiteErrorBoundary } from './utils/sentry'
import './index.css'

initWebsiteSentry()

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <WebsiteErrorBoundary
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-[#F9FAFC] px-4 text-center">
          <div className="max-w-md rounded-2xl border border-[#DDE5ED] bg-white p-6">
            <h1 className="text-lg font-bold text-[#0C0C0C]">Something went wrong</h1>
            <p className="mt-2 text-sm text-[#4A5568]">
              Please reload the page to continue using QuickPress.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-4 rounded-xl bg-[#05AC5F] px-5 py-2.5 text-sm font-semibold text-white cursor-pointer"
            >
              Reload Page
            </button>
          </div>
        </div>
      }
    >
      <App />
    </WebsiteErrorBoundary>
  </React.StrictMode>,
)
