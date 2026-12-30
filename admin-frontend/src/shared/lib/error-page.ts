export function renderErrorPage(): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>QuickPress Admin — Updating Console</title>
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex, nofollow" />
    <script>
      (function() {
        if ('caches' in window) {
          caches.keys().then(function(names) {
            for (var i = 0; i < names.length; i++) caches.delete(names[i]);
          });
        }
        if (navigator.serviceWorker) {
          navigator.serviceWorker.getRegistrations().then(function(regs) {
            for (var i = 0; i < regs.length; i++) regs.unregister();
          });
        }
        sessionStorage.clear();
      })();
    </script>
    <style>
      *, *::before, *::after { box-sizing: border-box; }
      body { font-family: Inter, system-ui, -apple-system, sans-serif; background: #F9FAFC; color: #0C0C0C; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 20px; }
      .card { text-align: center; padding: 32px 24px; max-width: 400px; width: 100%; background: #FFFFFF; border: 1px solid #DDE5ED; border-radius: 20px; box-shadow: 0 8px 24px rgba(12, 12, 12, 0.04); }
      .spinner { width: 34px; height: 34px; border: 3px solid #D1FAE5; border-top-color: #05AC5F; border-radius: 50%; animation: spin 0.8s linear infinite; margin: 0 auto 14px; }
      h1 { font-size: 18px; font-weight: 700; margin: 0; color: #0C0C0C; }
      p { color: #4A5568; font-size: 13px; margin: 8px 0 20px; line-height: 1.5; }
      button { background: #05AC5F; color: #FFFFFF; border: none; padding: 10px 18px; font-size: 13px; font-weight: 600; border-radius: 12px; cursor: pointer; }
      button:hover { background: #048A4C; }
      @keyframes spin { to { transform: rotate(360deg); } }
    </style>
  </head>
  <body>
    <div class="card">
      <div class="spinner"></div>
      <h1>Updating QuickPress Console...</h1>
      <p>A newer version of the operations console was deployed. Tap below to load it cleanly.</p>
      <button onclick="if('caches' in window){caches.keys().then(function(n){for(var i=0;i<n.length;i++)caches.delete(n[i]);});}sessionStorage.clear();window.location.href='/';">Reload Console</button>
    </div>
  </body>
</html>`;
}
