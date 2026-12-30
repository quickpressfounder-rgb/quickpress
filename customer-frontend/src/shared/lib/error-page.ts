export function renderErrorPage(): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>QuickPress — Updating Page</title>
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex, nofollow" />
    <style>
      *, *::before, *::after { box-sizing: border-box; }
      body { font: 14px/1.55 Inter, system-ui, -apple-system, sans-serif; background: #F9FAFC; color: #0C0C0C; display: grid; place-items: center; min-height: 100vh; margin: 0; padding: 20px; }
      .card { max-width: 420px; width: 100%; background: #FFFFFF; border: 1px solid #DDE5ED; border-radius: 20px; text-align: center; padding: 32px 24px; box-shadow: 0 8px 24px rgba(12, 12, 12, 0.04); }
      .mark { width: 48px; height: 48px; margin: 0 auto 14px; border-radius: 14px; background: #ECFDF5; border: 1px solid #A7F3D0; color: #048A4C; display: flex; align-items: center; justify-content: center; font-weight: 800; font-size: 16px; }
      h1 { font-size: 19px; font-weight: 700; margin: 0 0 8px; color: #0C0C0C; }
      p { color: #4A5568; margin: 0 0 22px; font-size: 14px; }
      .actions { display: flex; gap: 10px; justify-content: center; flex-wrap: wrap; }
      a, button { padding: 10px 18px; border-radius: 12px; font: 600 14px/1 Inter, system-ui, sans-serif; cursor: pointer; text-decoration: none; border: 1px solid transparent; }
      .primary { background: #05AC5F; color: #FFFFFF; }
      .primary:hover { background: #048A4C; }
      .secondary { background: #FFFFFF; color: #0C0C0C; border-color: #DDE5ED; }
    </style>
  </head>
  <body>
    <div class="card">
      <div class="mark">QP</div>
      <h1>This page is taking a moment</h1>
      <p>Please try again or head back to the home screen. Your orders and account are completely safe.</p>
      <div class="actions">
        <button class="primary" onclick="location.reload()">Try Again</button>
        <a class="secondary" href="/">Go Home</a>
      </div>
    </div>
  </body>
</html>`;
}
