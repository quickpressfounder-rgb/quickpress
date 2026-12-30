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
          <div className="max-w-md w-full rounded-2xl border border-[#DDE5ED] bg-white p-8 shadow-sm">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-base font-extrabold text-[#048A4C]">
              QP
            </div>
            <h1 className="text-lg font-bold text-[#0C0C0C]">QuickPress is taking a quick moment</h1>
            <p className="mt-2 text-sm text-[#4A5568]">
              Please reload the page or return home to continue cleanly.
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="rounded-xl bg-[#05AC5F] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#048A4C] cursor-pointer"
              >
                Reload Page
              </button>
              <a
                href="/"
                className="rounded-xl border border-[#DDE5ED] bg-white px-5 py-2.5 text-sm font-semibold text-[#0C0C0C] hover:bg-[#F9FAFC]"
              >
                Go Home
              </a>
            </div>
          </div>
        </div>
      }
    >
      <App />
    </WebsiteErrorBoundary>
  </React.StrictMode>,
)
