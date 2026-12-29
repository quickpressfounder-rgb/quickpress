package com.quickpress.customer;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.content.Intent;
import android.app.PendingIntent;
import androidx.core.app.NotificationCompat;
import android.os.Build;
import android.os.Bundle;
import android.view.Display;
import android.view.View;
import android.view.WindowManager;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.Toast;
import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import com.getcapacitor.BridgeActivity;
import com.google.android.gms.auth.api.signin.GoogleSignIn;
import com.google.android.gms.auth.api.signin.GoogleSignInAccount;
import com.google.android.gms.auth.api.signin.GoogleSignInClient;
import com.google.android.gms.auth.api.signin.GoogleSignInOptions;
import com.google.android.gms.auth.api.signin.GoogleSignInStatusCodes;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.tasks.Task;
import org.json.JSONObject;
import java.util.ArrayList;
import java.util.List;

public class MainActivity extends BridgeActivity {
    private long lastBackPressTime = 0;
    private RazorpayCustomBridge razorpayCustomBridge = null;
    private GoogleSignInClient googleSignInClient = null;
    private ActivityResultLauncher<Intent> googleSignInLauncher = null;

    private String resolveWebClientId() {
        int resId = getResources().getIdentifier("default_web_client_id", "string", getPackageName());
        if (resId != 0) {
            String val = getString(resId);
            if (val != null && !val.trim().isEmpty()) {
                return val.trim();
            }
        }
        int customResId = getResources().getIdentifier("google_oauth_web_client_id", "string", getPackageName());
        if (customResId != 0) {
            String val = getString(customResId);
            if (val != null && !val.trim().isEmpty()) {
                return val.trim();
            }
        }
        return "";
    }

    private void initNativeGoogleSignIn() {
        try {
            String clientId = resolveWebClientId();
            GoogleSignInOptions.Builder gsoBuilder =
                new GoogleSignInOptions.Builder(GoogleSignInOptions.DEFAULT_SIGN_IN).requestEmail();
            if (!clientId.isEmpty()) {
                gsoBuilder.requestIdToken(clientId);
            }
            googleSignInClient = GoogleSignIn.getClient(this, gsoBuilder.build());
            googleSignInLauncher = registerForActivityResult(
                new ActivityResultContracts.StartActivityForResult(),
                result -> {
                    try {
                        Task<GoogleSignInAccount> task = GoogleSignIn.getSignedInAccountFromIntent(result.getData());
                        GoogleSignInAccount account = task.getResult(ApiException.class);
                        String idToken = account != null ? account.getIdToken() : null;
                        if (idToken != null && !idToken.isEmpty()) {
                            JSONObject detail = new JSONObject();
                            detail.put("idToken", idToken);
                            if (account.getEmail() != null) {
                                detail.put("email", account.getEmail());
                            }
                            dispatchGoogleAuthEvent(detail);
                        } else {
                            JSONObject err = new JSONObject();
                            err.put("error", "Google Sign-In did not return an ID token.");
                            dispatchGoogleAuthEvent(err);
                        }
                    } catch (ApiException e) {
                        JSONObject err = new JSONObject();
                        try {
                            int code = e.getStatusCode();
                            err.put("code", code);
                            if (code == GoogleSignInStatusCodes.SIGN_IN_CANCELLED || code == 16) {
                                err.put("cancelled", true);
                                err.put("error", "Sign in was cancelled.");
                            } else if (code == GoogleSignInStatusCodes.DEVELOPER_ERROR) {
                                err.put("error", "Google Sign-In configuration error (SHA-1 missing in Firebase Console).");
                            } else if (code == GoogleSignInStatusCodes.NETWORK_ERROR) {
                                err.put("error", "Network error connecting to Google Play Services.");
                            } else {
                                err.put("error", "Google Sign-In failed (" + code + ").");
                            }
                        } catch (Exception ignored) {}
                        dispatchGoogleAuthEvent(err);
                    } catch (Exception e) {
                        JSONObject err = new JSONObject();
                        try {
                            err.put("error", e.getMessage() != null ? e.getMessage() : "Google Sign-In failed.");
                        } catch (Exception ignored) {}
                        dispatchGoogleAuthEvent(err);
                    }
                }
            );
        } catch (Throwable t) {
            android.util.Log.w("MainActivity", "Native Google Sign-In init notice: " + t.getMessage());
        }
    }

    private void dispatchGoogleAuthEvent(JSONObject detail) {
        runOnUiThread(() -> {
            WebView webView = getBridge() != null ? getBridge().getWebView() : null;
            if (webView != null) {
                String js = "window.dispatchEvent(new CustomEvent('qp:google-auth-result', { detail: " + detail.toString() + " }));";
                webView.evaluateJavascript(js, null);
            }
        });
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        razorpayCustomBridge = new RazorpayCustomBridge(this, () -> getBridge() != null ? getBridge().getWebView() : null);

        // 1. Enable Hardware Acceleration at the Window level
        getWindow().setFlags(
            WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED,
            WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED
        );

        // 2. Unlock Highest Supported Display Refresh Rate (90Hz / 120Hz / 144Hz)
        unlockHighRefreshRate();

        // 3. Request Android 13+ Notification Permission and GPS Location Permission
        requestDevicePermissions();
        createNotificationChannels();
        initNativeGoogleSignIn();

        // 3. Android Back Button Interception with Double-Tap to Exit
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (razorpayCustomBridge != null && razorpayCustomBridge.handleBackPressed()) {
                    return;
                }
                WebView webView = getBridge() != null ? getBridge().getWebView() : null;
                if (webView != null) {
                    webView.evaluateJavascript(
                        "(function() {" +
                        "  var evt = new CustomEvent('qp:android-back', { cancelable: true });" +
                        "  var notCancelled = window.dispatchEvent(evt);" +
                        "  if (notCancelled) {" +
                        "    var path = window.location.pathname;" +
                        "    if (path === '/' || path === '/home' || path === '/login') {" +
                        "      return 'EXIT';" +
                        "    } else {" +
                        "      window.history.back();" +
                        "      return 'NAVIGATED_BACK';" +
                        "    }" +
                        "  }" +
                        "  return 'HANDLED';" +
                        "})()",
                        value -> {
                            if ("\"EXIT\"".equals(value)) {
                                if (System.currentTimeMillis() - lastBackPressTime < 2000) {
                                    finish();
                                } else {
                                    lastBackPressTime = System.currentTimeMillis();
                                    Toast.makeText(MainActivity.this, "Press back again to exit", Toast.LENGTH_SHORT).show();
                                }
                            }
                        }
                    );
                } else {
                    finish();
                }
            }
        });
        // 4. API Reachability Auto-Fix for Live Railway Production
        startPeriodicApiFix();
    }

    @Override
    public void onStart() {
        super.onStart();
        optimizeWebView();
        startPeriodicApiFix();
    }

    @Override
    public void onResume() {
        super.onResume();
        unlockHighRefreshRate();
        optimizeWebView();
        startPeriodicApiFix();
        handleNotificationIntent(getIntent());
    }

    private void injectApiUrlFix() {
        try {
            WebView webView = getBridge() != null ? getBridge().getWebView() : null;
            if (webView != null) {
                String apiBaseUrl = getString(R.string.api_base_url).trim().replaceAll("/+$", "");
                String hostOnly = apiBaseUrl.replaceFirst("^https?://", "");
                String script = 
                    "(function() {" +
                    "  var _base = '" + apiBaseUrl + "';" +
                    "  window.__QUICKPRESS_CONFIG__ = { API_BASE_URL: _base };" +
                    "  if (!window.__qp_fetch_patched) {" +
                    "    window.__qp_fetch_patched = true;" +
                    "    var _origFetch = window.fetch;" +
                    "    window.fetch = function(input, init) {" +
                    "      if (typeof input === 'string') {" +
                    "        input = input.replace(/quickpress-api-production-3292\\.up\\.railway\\.app/g, '" + hostOnly + "');" +
                    "        if (input.startsWith('/api/')) {" +
                    "          input = _base + input;" +
                    "        }" +
                    "      } else if (input && input.url) {" +
                    "        try {" +
                    "          var newUrl = input.url.replace(/quickpress-api-production-3292\\.up\\.railway\\.app/g, '" + hostOnly + "');" +
                    "          if (newUrl.startsWith('/api/')) { newUrl = _base + newUrl; }" +
                    "          input = new Request(newUrl, input);" +
                    "        } catch(e) {}" +
                    "      }" +
                    "      return _origFetch.call(this, input, init);" +
                    "    };" +
                    "    var _origOpen = XMLHttpRequest.prototype.open;" +
                    "    XMLHttpRequest.prototype.open = function(method, url) {" +
                    "      if (typeof url === 'string') {" +
                    "        url = url.replace(/quickpress-api-production-3292\\.up\\.railway\\.app/g, '" + hostOnly + "');" +
                    "        if (url.startsWith('/api/')) { url = _base + url; }" +
                    "      }" +
                    "      return _origOpen.apply(this, arguments);" +
                    "    };" +
                    "  }" +
                    "})();";
                webView.evaluateJavascript(script, null);
            }
        } catch (Exception ignored) {}
    }

    private void startPeriodicApiFix() {
        android.os.Handler handler = new android.os.Handler(android.os.Looper.getMainLooper());
        int[] delays = new int[]{50, 150, 300, 600, 1000, 1500, 2500, 4000, 6000, 9000, 15000};
        for (int delay : delays) {
            handler.postDelayed(this::injectApiUrlFix, delay);
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleNotificationIntent(intent);
    }

    private void handleNotificationIntent(Intent intent) {
        if (intent != null && intent.hasExtra("orderId")) {
            String orderId = intent.getStringExtra("orderId");
            if (orderId != null && !orderId.trim().isEmpty()) {
                runOnUiThread(() -> {
                    WebView webView = getBridge() != null ? getBridge().getWebView() : null;
                    if (webView != null) {
                        webView.evaluateJavascript(
                            "if (window.location.pathname !== '/track/" + orderId.trim() + "') { window.location.href = '/track/" + orderId.trim() + "'; }",
                            null
                        );
                    }
                });
            }
        }
    }

    /**
     * Configures the Android display manager to run at 120Hz / highest available FPS.
     */
    private void unlockHighRefreshRate() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            try {
                Display display = getWindowManager().getDefaultDisplay();
                Display.Mode[] modes = display.getSupportedModes();
                Display.Mode maxMode = null;
                float maxRate = 60.0f;
                for (Display.Mode mode : modes) {
                    if (mode.getRefreshRate() > maxRate) {
                        maxRate = mode.getRefreshRate();
                        maxMode = mode;
                    }
                }
                if (maxMode != null) {
                    WindowManager.LayoutParams layoutParams = getWindow().getAttributes();
                    layoutParams.preferredDisplayModeId = maxMode.getModeId();
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                        layoutParams.preferredRefreshRate = maxRate;
                    }
                    getWindow().setAttributes(layoutParams);
                }
            } catch (Exception ignored) {
                // Device does not support dynamic mode switching
            }
        }
    }

    private boolean isDebuggableApp() {
        try {
            return (getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        } catch (Exception ignored) {
            return false;
        }
    }

    private boolean isTrustedQuickPressWebView() {
        final WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView == null) {
            return false;
        }
        final String[] urlHolder = new String[1];
        if (android.os.Looper.myLooper() == android.os.Looper.getMainLooper()) {
            urlHolder[0] = webView.getUrl();
        } else {
            final java.util.concurrent.CountDownLatch latch = new java.util.concurrent.CountDownLatch(1);
            runOnUiThread(() -> {
                try {
                    urlHolder[0] = webView.getUrl();
                } catch (Exception ignored) {
                    urlHolder[0] = null;
                } finally {
                    latch.countDown();
                }
            });
            try {
                latch.await(500, java.util.concurrent.TimeUnit.MILLISECONDS);
            } catch (InterruptedException ignored) {
                Thread.currentThread().interrupt();
                return false;
            }
        }
        return isTrustedUrlString(urlHolder[0]);
    }

    private boolean isTrustedUrlString(String rawUrl) {
        if (rawUrl == null || rawUrl.trim().isEmpty()) {
            return false;
        }
        try {
            Uri uri = Uri.parse(rawUrl.trim());
            String scheme = uri.getScheme() != null ? uri.getScheme().toLowerCase(java.util.Locale.ROOT) : "";
            String host = uri.getHost() != null ? uri.getHost().toLowerCase(java.util.Locale.ROOT) : "";
            if ("capacitor".equals(scheme) && "localhost".equals(host)) {
                return true;
            }
            if ("https".equals(scheme)) {
                return "localhost".equals(host)
                        || "127.0.0.1".equals(host)
                        || "withquickpress.com".equals(host)
                        || host.endsWith(".withquickpress.com")
                        || "quickpress.online".equals(host)
                        || host.endsWith(".quickpress.online");
            }
            if ("http".equals(scheme) && isDebuggableApp()) {
                return "localhost".equals(host)
                        || "127.0.0.1".equals(host)
                        || "10.0.2.2".equals(host);
            }
            return false;
        } catch (Exception ignored) {
            return false;
        }
    }

    /**
     * Configures Android WebView for 120 FPS compositor pipeline, pre-rasterization,
     * and zero touch jitter.
     */
    private void optimizeWebView() {
        try {
            WebView webView = getBridge() != null ? getBridge().getWebView() : null;
            if (webView != null) {
                final boolean debuggableApp = isDebuggableApp();
                webView.setLayerType(View.LAYER_TYPE_HARDWARE, null);
                webView.setOverScrollMode(View.OVER_SCROLL_NEVER);

                WebSettings settings = webView.getSettings();
                settings.setRenderPriority(WebSettings.RenderPriority.HIGH);
                settings.setCacheMode(WebSettings.LOAD_DEFAULT);
                settings.setDomStorageEnabled(true);
                settings.setDatabaseEnabled(true);
                settings.setGeolocationEnabled(true);
                settings.setMixedContentMode(
                        debuggableApp ? WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
                                : WebSettings.MIXED_CONTENT_NEVER_ALLOW);
                WebView.setWebContentsDebuggingEnabled(debuggableApp);

                // Safely enable offscreen pre-rasterization via reflection if supported by Chromium engine
                try {
                    java.lang.reflect.Method m = webView.getClass().getMethod("setOffscreenPreRaster", boolean.class);
                    m.invoke(webView, true);
                } catch (Throwable ignored) {}

                // Expose Native Fast Google Sign-In Bridge
                webView.addJavascriptInterface(new Object() {
                    @android.webkit.JavascriptInterface
                    public boolean isAvailable() {
                        return isTrustedQuickPressWebView()
                                && googleSignInClient != null && googleSignInLauncher != null;
                    }

                    @android.webkit.JavascriptInterface
                    public void signIn() {
                        if (!isTrustedQuickPressWebView()) {
                            return;
                        }
                        runOnUiThread(() -> {
                            if (googleSignInClient == null || googleSignInLauncher == null) {
                                JSONObject err = new JSONObject();
                                try { err.put("error", "Native Google Sign-In is unavailable on this device."); } catch (Exception ignored) {}
                                dispatchGoogleAuthEvent(err);
                                return;
                            }
                            googleSignInClient.signOut().addOnCompleteListener(MainActivity.this, t -> {
                                try {
                                    googleSignInLauncher.launch(googleSignInClient.getSignInIntent());
                                } catch (Exception e) {
                                    JSONObject err = new JSONObject();
                                    try { err.put("error", e.getMessage() != null ? e.getMessage() : "Unable to launch Google Sign-In."); } catch (Exception ignored) {}
                                    dispatchGoogleAuthEvent(err);
                                }
                            });
                        });
                    }

                    @android.webkit.JavascriptInterface
                    public void signOut() {
                        if (!isTrustedQuickPressWebView()) {
                            return;
                        }
                        runOnUiThread(() -> {
                            try {
                                if (googleSignInClient != null) {
                                    googleSignInClient.signOut();
                                }
                            } catch (Exception ignored) {}
                        });
                    }
                }, "QuickPressGoogleAuth");

                // Expose high-speed Native UPI App Launcher directly to Web JavaScript
                webView.addJavascriptInterface(new Object() {
                    @android.webkit.JavascriptInterface
                    public boolean openUpiApp(String uriStr, String packageName) {
                        if (!isTrustedQuickPressWebView() || uriStr == null) {
                            return false;
                        }
                        String cleanedUri = uriStr.trim();
                        if (!cleanedUri.toLowerCase(java.util.Locale.ROOT).startsWith("upi://pay")) {
                            return false;
                        }
                        try {
                            android.content.Intent intent = new android.content.Intent(android.content.Intent.ACTION_VIEW);
                            intent.setData(android.net.Uri.parse(cleanedUri));
                            if (packageName != null && !packageName.trim().isEmpty()) {
                                String cleanPkg = packageName.trim();
                                if (!cleanPkg.matches("^[a-zA-Z0-9._-]+$")) {
                                    return false;
                                }
                                intent.setPackage(cleanPkg);
                            }
                            intent.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK);
                            startActivity(intent);
                            return true;
                        } catch (Exception e) {
                            try {
                                android.content.Intent fallback = new android.content.Intent(android.content.Intent.ACTION_VIEW, android.net.Uri.parse(cleanedUri));
                                fallback.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK);
                                startActivity(fallback);
                                return true;
                            } catch (Exception ignored) {}
                            return false;
                        }
                    }

                    @android.webkit.JavascriptInterface
                    public String getInstalledUpiApps() {
                        if (!isTrustedQuickPressWebView()) {
                            return "[]";
                        }
                        try {
                            android.content.pm.PackageManager pm = getPackageManager();
                            android.content.Intent intent = new android.content.Intent(android.content.Intent.ACTION_VIEW);
                            intent.setData(android.net.Uri.parse("upi://pay"));

                            java.util.List<android.content.pm.ResolveInfo> activities = pm.queryIntentActivities(intent, 0);
                            org.json.JSONArray appList = new org.json.JSONArray();
                            java.util.Set<String> seenPackages = new java.util.HashSet<>();

                            String[][] popularUpi = {
                                {"com.google.android.apps.nbu.paisa.user", "Google Pay", "gpay"},
                                {"com.phonepe.app", "PhonePe", "phonepe"},
                                {"net.one97.paytm", "Paytm", "paytm"},
                                {"com.dreamplug.androidapp", "CRED", "cred"},
                                {"in.supermoney.android", "super.money", "supermoney"},
                                {"com.famorganizer", "FamApp", "famapp"},
                                {"in.amazon.mShop.android.shopping", "Amazon Pay", "amazonpay"},
                                {"in.org.npci.upiapp", "BHIM", "bhim"},
                                {"com.whatsapp", "WhatsApp Pay", "whatsapp"},
                                {"com.naviapp", "Navi UPI", "navi"}
                            };

                            for (String[] upi : popularUpi) {
                                String pkg = upi[0];
                                try {
                                    pm.getPackageInfo(pkg, 0);
                                    if (!seenPackages.contains(pkg)) {
                                        seenPackages.add(pkg);
                                        org.json.JSONObject obj = new org.json.JSONObject();
                                        obj.put("packageName", pkg);
                                        obj.put("appName", upi[1]);
                                        obj.put("appId", upi[2]);
                                        String iconB64 = encodeAppIconBase64(pm, pkg);
                                        if (iconB64 != null) obj.put("icon", iconB64);
                                        appList.put(obj);
                                    }
                                } catch (android.content.pm.PackageManager.NameNotFoundException ignored) {}
                            }

                            if (activities != null) {
                                for (android.content.pm.ResolveInfo info : activities) {
                                    if (info.activityInfo != null) {
                                        String pkg = info.activityInfo.packageName;
                                        if (!seenPackages.contains(pkg)) {
                                            seenPackages.add(pkg);
                                            org.json.JSONObject obj = new org.json.JSONObject();
                                            obj.put("packageName", pkg);
                                            obj.put("appName", info.loadLabel(pm).toString());
                                            obj.put("appId", pkg.toLowerCase());
                                            String iconB64 = encodeAppIconBase64(pm, pkg);
                                            if (iconB64 != null) obj.put("icon", iconB64);
                                            appList.put(obj);
                                        }
                                    }
                                }
                            }
                            return appList.toString();
                        } catch (Exception e) {
                            return "[]";
                        }
                    }

                    private String encodeAppIconBase64(android.content.pm.PackageManager pm, String packageName) {
                        try {
                            android.graphics.drawable.Drawable drawable = pm.getApplicationIcon(packageName);
                            int size = 96;
                            android.graphics.Bitmap bitmap = android.graphics.Bitmap.createBitmap(
                                size, size, android.graphics.Bitmap.Config.ARGB_8888
                            );
                            android.graphics.Canvas canvas = new android.graphics.Canvas(bitmap);
                            drawable.setBounds(0, 0, size, size);
                            drawable.draw(canvas);
                            java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
                            bitmap.compress(android.graphics.Bitmap.CompressFormat.PNG, 90, out);
                            bitmap.recycle();
                            return "data:image/png;base64," + android.util.Base64.encodeToString(
                                out.toByteArray(), android.util.Base64.NO_WRAP
                            );
                        } catch (Throwable ignored) {
                            return null;
                        }
                    }
                }, "AndroidUpiLauncher");

                // Expose Native Razorpay Custom UI SDK to Web JavaScript
                if (razorpayCustomBridge != null) {
                    razorpayCustomBridge.attachToWebView(webView);
                }

                // Expose Native Android OS Notifications directly to Web JavaScript
                webView.addJavascriptInterface(new Object() {
                    @android.webkit.JavascriptInterface
                    public boolean showNotification(String title, String message, String orderId) {
                        if (!isTrustedQuickPressWebView()) {
                            return false;
                        }
                        return showNotificationWithUrl(title, message, orderId, null);
                    }

                    @android.webkit.JavascriptInterface
                    public boolean showNotificationWithUrl(String title, String message, String orderId, String url) {
                        if (!isTrustedQuickPressWebView()) {
                            return false;
                        }
                        try {
                            NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                            if (manager == null) return false;

                            createNotificationChannels();

                            Intent intent = new Intent(MainActivity.this, MainActivity.class);
                            intent.setFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                            if (orderId != null && !orderId.trim().isEmpty()) {
                                intent.putExtra("orderId", orderId.trim());
                            }
                            if (url != null && !url.trim().isEmpty()) {
                                intent.putExtra("url", url.trim());
                            }

                            int flags = PendingIntent.FLAG_UPDATE_CURRENT;
                            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                                flags |= PendingIntent.FLAG_IMMUTABLE;
                            }

                            PendingIntent pendingIntent = PendingIntent.getActivity(
                                MainActivity.this,
                                (int) (System.currentTimeMillis() & 0xfffffff),
                                intent,
                                flags
                            );

                            String channelId = "quickpress_orders";
                            String combined = (title + " " + message).toLowerCase();
                            if (combined.contains("support") || combined.contains("ticket") || combined.contains("chat")) {
                                channelId = "quickpress_support";
                            } else if (combined.contains("offer") || combined.contains("discount") || combined.contains("sale") || combined.contains("announcement") || combined.contains("coupon")) {
                                channelId = "quickpress_alerts";
                            }

                            androidx.core.app.NotificationCompat.Builder builder = new androidx.core.app.NotificationCompat.Builder(MainActivity.this, channelId)
                                .setSmallIcon(R.mipmap.ic_launcher)
                                .setContentTitle(title != null && !title.trim().isEmpty() ? title.trim() : "QuickPress")
                                .setContentText(message != null && !message.trim().isEmpty() ? message.trim() : "")
                                .setStyle(new androidx.core.app.NotificationCompat.BigTextStyle().bigText(message != null ? message.trim() : ""))
                                .setPriority(androidx.core.app.NotificationCompat.PRIORITY_HIGH)
                                .setVisibility(androidx.core.app.NotificationCompat.VISIBILITY_PUBLIC)
                                .setDefaults(androidx.core.app.NotificationCompat.DEFAULT_ALL)
                                .setAutoCancel(true)
                                .setContentIntent(pendingIntent);

                            manager.notify((int) (System.currentTimeMillis() % 100000), builder.build());
                            return true;
                        } catch (Exception e) {
                            return false;
                        }
                    }
                }, "AndroidNotification");

                // Expose Native File Downloader & Viewer (saves PDFs/CSVs to Downloads and opens viewer)
                webView.addJavascriptInterface(new Object() {
                    @android.webkit.JavascriptInterface
                    public boolean isAvailable() {
                        return isTrustedQuickPressWebView();
                    }

                    @android.webkit.JavascriptInterface
                    public String saveAndOpenBase64File(String base64Data, String fileName, String mimeType) {
                        if (!isTrustedQuickPressWebView()) {
                            return "{\"ok\":false,\"error\":\"Untrusted origin\"}";
                        }
                        return handleNativeFileDownload(base64Data, fileName, mimeType, true);
                    }

                    @android.webkit.JavascriptInterface
                    public String saveBase64File(String base64Data, String fileName, String mimeType) {
                        if (!isTrustedQuickPressWebView()) {
                            return "{\"ok\":false,\"error\":\"Untrusted origin\"}";
                        }
                        return handleNativeFileDownload(base64Data, fileName, mimeType, false);
                    }
                }, "QuickPressFileDownloader");

                // Expose Device Integrity & Play Integrity attestation bridge (guarded by trusted origin)
                webView.addJavascriptInterface(new Object() {
                    @android.webkit.JavascriptInterface
                    public String getIntegritySignals() {
                        if (!isTrustedQuickPressWebView()) {
                            return "{}";
                        }
                        return AppIntegrityHelper.collectIntegritySignalsJson(getApplicationContext());
                    }

                    @android.webkit.JavascriptInterface
                    public String requestPlayIntegrityToken(final String nonce) {
                        if (!isTrustedQuickPressWebView()) {
                            return "untrusted";
                        }
                        AppIntegrityHelper.requestPlayIntegrityToken(MainActivity.this, webView, nonce);
                        return "pending";
                    }
                }, "QuickPressIntegrityBridge");

                webView.setDownloadListener((url, userAgent, contentDisposition, mimetype, contentLength) -> {
                    try {
                        if (url == null || url.startsWith("blob:") || url.startsWith("data:")) {
                            return;
                        }
                        android.app.DownloadManager.Request request = new android.app.DownloadManager.Request(Uri.parse(url));
                        String guessedName = android.webkit.URLUtil.guessFileName(url, contentDisposition, mimetype);
                        request.setMimeType(mimetype != null ? mimetype : "application/pdf");
                        request.addRequestHeader("User-Agent", userAgent);
                        request.setNotificationVisibility(android.app.DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                        request.setDestinationInExternalPublicDir(android.os.Environment.DIRECTORY_DOWNLOADS, "QuickPress/" + guessedName);
                        android.app.DownloadManager dm = (android.app.DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
                        if (dm != null) {
                            dm.enqueue(request);
                            runOnUiThread(() -> Toast.makeText(MainActivity.this, "Downloading " + guessedName, Toast.LENGTH_SHORT).show());
                        }
                    } catch (Throwable ignored) {}
                });
            }
        } catch (Exception ignored) {
            // Best effort webview tuning
        }
    }

    private String handleNativeFileDownload(String base64Data, String rawFileName, String rawMimeType, boolean openAfterSave) {
        try {
            if (base64Data == null || base64Data.trim().isEmpty()) {
                return "{\"ok\":false,\"error\":\"Empty file data\"}";
            }
            String cleanBase64 = base64Data.trim();
            int commaIdx = cleanBase64.indexOf(',');
            if (cleanBase64.startsWith("data:") && commaIdx != -1) {
                cleanBase64 = cleanBase64.substring(commaIdx + 1);
            }
            byte[] fileBytes = android.util.Base64.decode(cleanBase64, android.util.Base64.DEFAULT);
            String safeName = (rawFileName != null && !rawFileName.trim().isEmpty())
                ? rawFileName.trim().replaceAll("[^a-zA-Z0-9._-]", "_")
                : "QuickPress-Document.pdf";
            String mimeType = (rawMimeType != null && !rawMimeType.trim().isEmpty())
                ? rawMimeType.trim()
                : (safeName.endsWith(".csv") ? "text/csv" : "application/pdf");

            Uri publicUri = null;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                android.content.ContentValues values = new android.content.ContentValues();
                values.put(android.provider.MediaStore.Downloads.DISPLAY_NAME, safeName);
                values.put(android.provider.MediaStore.Downloads.MIME_TYPE, mimeType);
                values.put(android.provider.MediaStore.Downloads.RELATIVE_PATH, android.os.Environment.DIRECTORY_DOWNLOADS + "/QuickPress");
                values.put(android.provider.MediaStore.Downloads.IS_PENDING, 1);
                android.content.ContentResolver resolver = getContentResolver();
                publicUri = resolver.insert(android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                if (publicUri != null) {
                    try (java.io.OutputStream os = resolver.openOutputStream(publicUri)) {
                        if (os != null) {
                            os.write(fileBytes);
                            os.flush();
                        }
                    }
                    values.clear();
                    values.put(android.provider.MediaStore.Downloads.IS_PENDING, 0);
                    resolver.update(publicUri, values, null, null);
                }
            } else {
                java.io.File dlDir = getExternalFilesDir(android.os.Environment.DIRECTORY_DOWNLOADS);
                if (dlDir != null) {
                    if (!dlDir.exists()) dlDir.mkdirs();
                    java.io.File outFile = new java.io.File(dlDir, safeName);
                    try (java.io.FileOutputStream fos = new java.io.FileOutputStream(outFile)) {
                        fos.write(fileBytes);
                        fos.flush();
                    }
                }
            }

            java.io.File cacheFile = new java.io.File(getCacheDir(), safeName);
            try (java.io.FileOutputStream cfos = new java.io.FileOutputStream(cacheFile)) {
                cfos.write(fileBytes);
                cfos.flush();
            }
            Uri providerUri = androidx.core.content.FileProvider.getUriForFile(
                MainActivity.this,
                getPackageName() + ".fileprovider",
                cacheFile
            );
            final Uri openUri = providerUri != null ? providerUri : publicUri;

            runOnUiThread(() -> {
                Toast.makeText(MainActivity.this, "Saved to Downloads: " + safeName, Toast.LENGTH_SHORT).show();
                if (openAfterSave && openUri != null) {
                    try {
                        Intent viewIntent = new Intent(Intent.ACTION_VIEW);
                        viewIntent.setDataAndType(openUri, mimeType);
                        viewIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(viewIntent);
                    } catch (Throwable noViewer) {
                        try {
                            Intent shareIntent = new Intent(Intent.ACTION_SEND);
                            shareIntent.setType(mimeType);
                            shareIntent.putExtra(Intent.EXTRA_STREAM, openUri);
                            shareIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                            startActivity(Intent.createChooser(shareIntent, "Open or Share " + safeName));
                        } catch (Throwable ignored) {}
                    }
                }
            });
            return "{\"ok\":true,\"fileName\":\"" + safeName + "\"}";
        } catch (Throwable err) {
            return "{\"ok\":false,\"error\":\"" + String.valueOf(err.getMessage()).replace("\"", "'") + "\"}";
        }
    }

    private void requestDevicePermissions() {
        List<String> perms = new ArrayList<>();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                perms.add(android.Manifest.permission.POST_NOTIFICATIONS);
            }
        }
        if (checkSelfPermission(android.Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            perms.add(android.Manifest.permission.ACCESS_FINE_LOCATION);
        }
        if (checkSelfPermission(android.Manifest.permission.ACCESS_COARSE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            perms.add(android.Manifest.permission.ACCESS_COARSE_LOCATION);
        }
        if (!perms.isEmpty()) {
            requestPermissions(perms.toArray(new String[0]), 1001);
        }
    }

    private void createNotificationChannels() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager == null) return;

            NotificationChannel ordersChannel = new NotificationChannel(
                "quickpress_orders",
                "QuickPress Order Updates",
                NotificationManager.IMPORTANCE_HIGH
            );
            ordersChannel.setDescription("Status updates for your laundry orders");
            ordersChannel.enableVibration(true);
            ordersChannel.setLockscreenVisibility(android.app.Notification.VISIBILITY_PUBLIC);
            manager.createNotificationChannel(ordersChannel);

            NotificationChannel alertsChannel = new NotificationChannel(
                "quickpress_alerts",
                "QuickPress Offers & Announcements",
                NotificationManager.IMPORTANCE_HIGH
            );
            alertsChannel.setDescription("Special discounts, seasonal offers, and urgent announcements");
            alertsChannel.enableVibration(true);
            alertsChannel.setLockscreenVisibility(android.app.Notification.VISIBILITY_PUBLIC);
            manager.createNotificationChannel(alertsChannel);

            NotificationChannel supportChannel = new NotificationChannel(
                "quickpress_support",
                "QuickPress Support Desk",
                NotificationManager.IMPORTANCE_HIGH
            );
            supportChannel.setDescription("Live responses from customer support specialists");
            supportChannel.enableVibration(true);
            supportChannel.setLockscreenVisibility(android.app.Notification.VISIBILITY_PUBLIC);
            manager.createNotificationChannel(supportChannel);

            NotificationChannel defaultChannel = new NotificationChannel(
                "quickpress_default",
                "QuickPress General",
                NotificationManager.IMPORTANCE_HIGH
            );
            defaultChannel.setDescription("General notifications from QuickPress");
            defaultChannel.enableVibration(true);
            defaultChannel.setLockscreenVisibility(android.app.Notification.VISIBILITY_PUBLIC);
            manager.createNotificationChannel(defaultChannel);
        }
    }

    @Override
    public void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (razorpayCustomBridge != null) {
            razorpayCustomBridge.onActivityResult(requestCode, resultCode, data);
        }
        super.onActivityResult(requestCode, resultCode, data);
    }
}
