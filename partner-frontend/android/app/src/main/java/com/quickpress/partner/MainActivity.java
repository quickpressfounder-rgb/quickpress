package com.quickpress.partner;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.provider.Settings;
import android.view.Display;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.Toast;
import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.app.NotificationCompat;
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
    public static final int NOTIFICATION_ID_STORE_STATUS = 1001;
    public static final int NOTIFICATION_ID_URGENT_ORDER = 2001;
    public static final int NOTIFICATION_ID_CANCELLED_ORDER = 2009;

    private long lastBackPressTime = 0;
    private RazorpayCustomBridge razorpayCustomBridge = null;
    private static MediaPlayer backgroundAlarmPlayer = null;
    private static MediaPlayer cancelBellPlayer = null;
    private static PowerManager.WakeLock orderAlarmWakeLock = null;
    public static boolean isAlarmRinging = false;
    private static String pendingOrderAction = null;
    private static String pendingOrderCode = null;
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
                            Task<GoogleSignInAccount> task = GoogleSignIn
                                    .getSignedInAccountFromIntent(result.getData());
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
                                    err.put("error",
                                            "Google Sign-In configuration error (SHA-1 missing in Firebase Console).");
                                } else if (code == GoogleSignInStatusCodes.NETWORK_ERROR) {
                                    err.put("error", "Network error connecting to Google Play Services.");
                                } else {
                                    err.put("error", "Google Sign-In failed (" + code + ").");
                                }
                            } catch (Exception ignored) {
                            }
                            dispatchGoogleAuthEvent(err);
                        } catch (Exception e) {
                            JSONObject err = new JSONObject();
                            try {
                                err.put("error", e.getMessage() != null ? e.getMessage() : "Google Sign-In failed.");
                            } catch (Exception ignored) {
                            }
                            dispatchGoogleAuthEvent(err);
                        }
                    });
        } catch (Throwable t) {
            android.util.Log.w("MainActivity", "Native Google Sign-In init notice: " + t.getMessage());
        }
    }

    private void dispatchGoogleAuthEvent(JSONObject detail) {
        runOnUiThread(() -> {
            WebView webView = getBridge() != null ? getBridge().getWebView() : null;
            if (webView != null) {
                String js = "window.dispatchEvent(new CustomEvent('qp:google-auth-result', { detail: "
                        + detail.toString() + " }));";
                webView.evaluateJavascript(js, null);
            }
        });
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        razorpayCustomBridge = new RazorpayCustomBridge(this, () -> getBridge() != null ? getBridge().getWebView() : null);

        // 1. Enable Hardware Acceleration at the Window level and Keep Screen On for
        // Merchant Orders
        getWindow().setFlags(
                WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED,
                WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        // Turn Screen On & Show Over Lockscreen for Incoming Orders (Zomato / Swiggy
        // style)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        } else {
            getWindow().addFlags(
                    WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED |
                            WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON |
                            WindowManager.LayoutParams.FLAG_DISMISS_KEYGUARD);
        }

        // 2. Unlock Highest Supported Display Refresh Rate (90Hz / 120Hz / 144Hz)
        unlockHighRefreshRate();

        // 3. Request Android 13+ Notification Permission & Urgent Channels
        requestDevicePermissions();
        createNotificationChannels();
        initNativeGoogleSignIn();

        // 4. Initialize FCM Push Registration
        try {
            com.google.firebase.messaging.FirebaseMessaging.getInstance().getToken()
                    .addOnCompleteListener(task -> {
                        if (task.isSuccessful() && task.getResult() != null) {
                            String token = task.getResult();
                            android.util.Log.d("MainActivity", "FCM token retrieved: " + token);
                            SecurePrefsHelper.get(getApplicationContext())
                                    .edit().putString("fcm_token", token).apply();
                            QuickPressFirebaseService.syncTokenToBackend(getApplicationContext(), token);
                        }
                    });
        } catch (Throwable t) {
            android.util.Log.w("MainActivity", "FCM init notice: " + t.getMessage());
        }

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
                                    "    var rawPath = window.location.pathname || '/';" +
                                    "    var path = rawPath.length > 1 ? rawPath.replace(/\\/+$/, '') : rawPath;" +
                                    "    if (path === '/' || path === '/orders' || path === '/dashboard' || path === '/auth' || path === '/otp' || path === '/permissions' || path === '/registration' || path === '/registration-submitted' || path === '/suspended') {" +
                                    "      return 'EXIT';" +
                                    "    }" +
                                    "    var tsrIdx = (window.history.state && typeof window.history.state.__TSR_index === 'number') ? window.history.state.__TSR_index : null;" +
                                    "    if ((tsrIdx !== null && tsrIdx <= 0) || window.history.length <= 1) {" +
                                    "      return 'EXIT';" +
                                    "    }" +
                                    "    window.history.back();" +
                                    "    return 'NAVIGATED_BACK';" +
                                    "  }" +
                                    "  return 'HANDLED';" +
                                    "})()",
                            value -> {
                                if ("\"EXIT\"".equals(value)) {
                                    if (System.currentTimeMillis() - lastBackPressTime < 2000) {
                                        finish();
                                    } else {
                                        lastBackPressTime = System.currentTimeMillis();
                                        Toast.makeText(MainActivity.this, "Press back again to exit",
                                                Toast.LENGTH_SHORT).show();
                                    }
                                }
                            });
                } else {
                    if (System.currentTimeMillis() - lastBackPressTime < 2000) {
                        finish();
                    } else {
                        lastBackPressTime = System.currentTimeMillis();
                        Toast.makeText(MainActivity.this, "Press back again to exit",
                                Toast.LENGTH_SHORT).show();
                    }
                }
            }
        });
        // 4. API Reachability Auto-Fix for Live Railway Production
        startPeriodicApiFix();

        // 5. Handle Intent Actions (Go Online, Accept Order, etc.)
        handleActionIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleActionIntent(intent);
    }

    @Override
    public void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (razorpayCustomBridge != null) {
            razorpayCustomBridge.onActivityResult(requestCode, resultCode, data);
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    @Override
    public void onDestroy() {
        stopBackgroundOrderRingNative();
        super.onDestroy();
    }

    private void handleActionIntent(Intent intent) {
        if (intent == null)
            return;
        final String action = intent.getStringExtra("qp_action");
        if (action == null)
            return;

        final String code = intent.getStringExtra("order_code");
        if ("accept_order".equals(action) || "view_order".equals(action)) {
            pendingOrderAction = action;
            pendingOrderCode = code != null ? code : "";
        }
        if ("accept_order".equals(action)) {
            stopBackgroundOrderRingNative();
        }

        android.os.Handler handler = new android.os.Handler(android.os.Looper.getMainLooper());
        Runnable dispatchTask = new Runnable() {
            int attempts = 0;

            @Override
            public void run() {
                try {
                    WebView webView = getBridge() != null ? getBridge().getWebView() : null;
                    if (webView == null) {
                        if (attempts++ < 15)
                            handler.postDelayed(this, 350);
                        return;
                    }

                    if ("go_online".equals(action)) {
                        webView.evaluateJavascript(
                                "(function(){window.dispatchEvent(new CustomEvent('qp:partner:go_online'));})();",
                                null);
                        return;
                    }

                    final String safeCode = (code != null ? code : "").replace("'", "");
                    final String eventName = "accept_order".equals(action)
                            ? "qp:partner:accept_order"
                            : "qp:partner:view_order";
                    webView.evaluateJavascript(
                            "(function(){"
                                    + "if(window.__qpPartnerOrdersReady){"
                                    + "  window.dispatchEvent(new CustomEvent('" + eventName + "',{detail:{code:'"
                                    + safeCode + "'}}));"
                                    + "  return 'READY';"
                                    + "}"
                                    + "return 'WAIT';"
                                    + "})()",
                            res -> {
                                if ("\"READY\"".equals(res)) {
                                    pendingOrderAction = null;
                                    pendingOrderCode = null;
                                } else if (attempts++ < 15) {
                                    handler.postDelayed(this, 350);
                                }
                            });
                } catch (Exception ignored) {
                }
            }
        };
        handler.postDelayed(dispatchTask, 250);
    }

    public static synchronized void stopBackgroundOrderRingDirectly(final Context context) {
        try {
            isAlarmRinging = false;
            PartnerOrderRingService.stopRing(context);
            if (backgroundAlarmPlayer != null) {
                try {
                    if (backgroundAlarmPlayer.isPlaying()) {
                        backgroundAlarmPlayer.stop();
                    }
                    backgroundAlarmPlayer.release();
                } catch (Exception ignored) {
                }
                backgroundAlarmPlayer = null;
            }

            try {
                Vibrator v = (Vibrator) context.getSystemService(Context.VIBRATOR_SERVICE);
                if (v != null) {
                    v.cancel();
                }
            } catch (Exception ignored) {
            }

            if (orderAlarmWakeLock != null && orderAlarmWakeLock.isHeld()) {
                try {
                    orderAlarmWakeLock.release();
                } catch (Exception ignored) {
                }
                orderAlarmWakeLock = null;
            }

            NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager != null) {
                manager.cancel(NOTIFICATION_ID_URGENT_ORDER);
                manager.cancel(PartnerOrderRingService.NOTIFICATION_ID_RING);
            }
        } catch (Exception ignored) {
        }
    }

    public static synchronized void startOrderAlarmDirectly(final Context context, final String orderCode,
            final String amount, final String customerName) {
        try {
            if (isAlarmRinging)
                return;
            isAlarmRinging = true;
            PartnerOrderRingService.startRing(
                    context,
                    orderCode != null ? orderCode : "NEW",
                    amount != null ? amount : "",
                    customerName != null ? customerName : "QuickPress Customer",
                    "",
                    "1",
                    "Laundry Care",
                    "false");
        } catch (Exception e) {
            e.printStackTrace();
        }
    }

    public static synchronized void triggerCancelBellNotification(final Context context, final String orderCode,
            final String reason, final String cancelledBy) {
        try {
            stopBackgroundOrderRingDirectly(context);

            try {
                PowerManager pm = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
                if (pm != null) {
                    PowerManager.WakeLock wl = pm.newWakeLock(
                            PowerManager.SCREEN_BRIGHT_WAKE_LOCK |
                                    PowerManager.ACQUIRE_CAUSES_WAKEUP |
                                    PowerManager.ON_AFTER_RELEASE,
                            "quickpress:merchant_cancel_wakeup");
                    wl.acquire(5000);
                }
            } catch (Exception ignored) {
            }

            try {
                if (cancelBellPlayer != null) {
                    try {
                        if (cancelBellPlayer.isPlaying())
                            cancelBellPlayer.stop();
                        cancelBellPlayer.release();
                    } catch (Exception ignored) {
                    }
                    cancelBellPlayer = null;
                }
                Uri bellUri = Uri.parse("android.resource://" + context.getPackageName() + "/" + R.raw.qp_cancel_bell);
                cancelBellPlayer = new MediaPlayer();
                cancelBellPlayer.setDataSource(context, bellUri);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                    cancelBellPlayer.setAudioAttributes(
                            new AudioAttributes.Builder()
                                    .setUsage(AudioAttributes.USAGE_NOTIFICATION_EVENT)
                                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                                    .build());
                } else {
                    cancelBellPlayer.setAudioStreamType(AudioManager.STREAM_NOTIFICATION);
                }
                cancelBellPlayer.setLooping(false);
                cancelBellPlayer.setOnCompletionListener(mp -> {
                    try {
                        mp.release();
                    } catch (Exception ignored) {
                    }
                    if (cancelBellPlayer == mp)
                        cancelBellPlayer = null;
                });
                cancelBellPlayer.prepare();
                cancelBellPlayer.start();
            } catch (Exception audioErr) {
                audioErr.printStackTrace();
            }

            try {
                Vibrator v = (Vibrator) context.getSystemService(Context.VIBRATOR_SERVICE);
                if (v != null) {
                    long[] pattern = new long[] { 0, 320, 140, 420 };
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        v.vibrate(VibrationEffect.createWaveform(pattern, -1));
                    } else {
                        v.vibrate(pattern, -1);
                    }
                }
            } catch (Exception ignored) {
            }

            NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager != null) {
                int flags = PendingIntent.FLAG_UPDATE_CURRENT;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    flags |= PendingIntent.FLAG_IMMUTABLE;
                }
                Intent viewIntent = new Intent(context, MainActivity.class);
                viewIntent.setAction("com.quickpress.partner.ACTION_VIEW_ORDER");
                viewIntent.putExtra("qp_action", "view_order");
                viewIntent.putExtra("order_code", orderCode);
                viewIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP
                        | Intent.FLAG_ACTIVITY_NEW_TASK);
                PendingIntent viewPendingIntent = PendingIntent.getActivity(context, 209, viewIntent, flags);

                String displayCode = (orderCode != null && !orderCode.trim().isEmpty()) ? orderCode.trim() : "";
                String actorLabel = "admin".equalsIgnoreCase(cancelledBy)
                        ? "Admin"
                        : ("system".equalsIgnoreCase(cancelledBy) ? "System" : "Customer");
                String msgBody = "Cancelled by " + actorLabel
                        + (reason != null && !reason.trim().isEmpty() ? (" · " + reason.trim()) : "");

                NotificationCompat.Builder builder = new NotificationCompat.Builder(context,
                        "quickpress_order_cancelled")
                        .setSmallIcon(R.mipmap.ic_launcher)
                        .setContentTitle(
                                displayCode.isEmpty() ? "Order Cancelled" : ("Order #" + displayCode + " Cancelled"))
                        .setContentText(msgBody)
                        .setPriority(NotificationCompat.PRIORITY_HIGH)
                        .setCategory(NotificationCompat.CATEGORY_STATUS)
                        .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                        .setContentIntent(viewPendingIntent)
                        .setAutoCancel(true);

                manager.notify(NOTIFICATION_ID_CANCELLED_ORDER, builder.build());
            }
        } catch (Exception e) {
            e.printStackTrace();
        }
    }

    private void stopBackgroundOrderRingNative() {
        runOnUiThread(() -> stopBackgroundOrderRingDirectly(MainActivity.this));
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
    }

    private void injectApiUrlFix() {
        try {
            WebView webView = getBridge() != null ? getBridge().getWebView() : null;
            if (webView != null) {
                String apiBaseUrl = getString(R.string.api_base_url).trim().replaceAll("/+$", "");
                String hostOnly = apiBaseUrl.replaceFirst("^https?://", "");
                String script = "(function() {" +
                        "  var _base = '" + apiBaseUrl + "';" +
                        "  window.__QUICKPRESS_CONFIG__ = { API_BASE_URL: _base };" +
                        "  if (!window.__qp_fetch_patched) {" +
                        "    window.__qp_fetch_patched = true;" +
                        "    var _origFetch = window.fetch;" +
                        "    window.fetch = function(input, init) {" +
                        "      if (typeof input === 'string') {" +
                        "        input = input.replace(/quickpress-api-production-3292\\.up\\.railway\\.app/g, '"
                        + hostOnly + "');" +
                        "        if (input.startsWith('/api/')) {" +
                        "          input = _base + input;" +
                        "        }" +
                        "      } else if (input && input.url) {" +
                        "        try {" +
                        "          var newUrl = input.url.replace(/quickpress-api-production-3292\\.up\\.railway\\.app/g, '"
                        + hostOnly + "');" +
                        "          if (newUrl.startsWith('/api/')) { newUrl = _base + newUrl; }" +
                        "          input = new Request(newUrl, input);" +
                        "        } catch(e) {}" +
                        "      }" +
                        "      return _origFetch.call(this, input, init);" +
                        "    };" +
                        "    var _origOpen = XMLHttpRequest.prototype.open;" +
                        "    XMLHttpRequest.prototype.open = function(method, url) {" +
                        "      if (typeof url === 'string') {" +
                        "        url = url.replace(/quickpress-api-production-3292\\.up\\.railway\\.app/g, '" + hostOnly
                        + "');" +
                        "        if (url.startsWith('/api/')) { url = _base + url; }" +
                        "      }" +
                        "      return _origOpen.apply(this, arguments);" +
                        "    };" +
                        "  }" +
                        "})();";
                webView.evaluateJavascript(script, null);
            }
        } catch (Exception ignored) {
        }
    }

    private void startPeriodicApiFix() {
        android.os.Handler handler = new android.os.Handler(android.os.Looper.getMainLooper());
        int[] delays = new int[] { 50, 150, 300, 600, 1000, 1500, 2500, 4000, 6000, 9000, 15000 };
        for (int delay : delays) {
            handler.postDelayed(this::injectApiUrlFix, delay);
        }
    }

    /**
     * Configures the Android display manager to run at 120Hz / highest available
     * FPS.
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
     * Configures Android WebView for 120 FPS compositor pipeline,
     * pre-rasterization,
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
                settings.setMediaPlaybackRequiresUserGesture(false);
                WebView.setWebContentsDebuggingEnabled(debuggableApp);

                // Register Native Merchant Bridge for Physical WakeLock & Battery Optimization
                QuickPressMerchantBridge merchantBridge = new QuickPressMerchantBridge();
                webView.addJavascriptInterface(merchantBridge, "QuickPressNativeBridge");
                webView.addJavascriptInterface(merchantBridge, "QuickPressMerchantBridge");
                if (razorpayCustomBridge != null) {
                    razorpayCustomBridge.attachToWebView(webView);
                }

                // Register Native Fast Google Sign-In Bridge
                webView.addJavascriptInterface(new Object() {
                    @JavascriptInterface
                    public boolean isAvailable() {
                        return isTrustedQuickPressWebView()
                                && googleSignInClient != null && googleSignInLauncher != null;
                    }

                    @JavascriptInterface
                    public void signIn() {
                        if (!isTrustedQuickPressWebView()) {
                            return;
                        }
                        runOnUiThread(() -> {
                            if (googleSignInClient == null || googleSignInLauncher == null) {
                                JSONObject err = new JSONObject();
                                try {
                                    err.put("error", "Native Google Sign-In is unavailable on this device.");
                                } catch (Exception ignored) {
                                }
                                dispatchGoogleAuthEvent(err);
                                return;
                            }
                            googleSignInClient.signOut().addOnCompleteListener(MainActivity.this, t -> {
                                try {
                                    googleSignInLauncher.launch(googleSignInClient.getSignInIntent());
                                } catch (Exception e) {
                                    JSONObject err = new JSONObject();
                                    try {
                                        err.put("error", e.getMessage() != null ? e.getMessage()
                                                : "Unable to launch Google Sign-In.");
                                    } catch (Exception ignored) {
                                    }
                                    dispatchGoogleAuthEvent(err);
                                }
                            });
                        });
                    }

                    @JavascriptInterface
                    public void signOut() {
                        if (!isTrustedQuickPressWebView()) {
                            return;
                        }
                        runOnUiThread(() -> {
                            try {
                                if (googleSignInClient != null) {
                                    googleSignInClient.signOut();
                                }
                            } catch (Exception ignored) {
                            }
                        });
                    }
                }, "QuickPressGoogleAuth");

                // Expose Native File Downloader & Viewer (saves PDFs/CSVs to Downloads and opens viewer)
                webView.addJavascriptInterface(new Object() {
                    @JavascriptInterface
                    public boolean isAvailable() {
                        return isTrustedQuickPressWebView();
                    }

                    @JavascriptInterface
                    public String saveAndOpenBase64File(String base64Data, String fileName, String mimeType) {
                        if (!isTrustedQuickPressWebView()) {
                            return "{\"ok\":false,\"error\":\"Untrusted origin\"}";
                        }
                        return handleNativeFileDownload(base64Data, fileName, mimeType, true);
                    }

                    @JavascriptInterface
                    public String saveBase64File(String base64Data, String fileName, String mimeType) {
                        if (!isTrustedQuickPressWebView()) {
                            return "{\"ok\":false,\"error\":\"Untrusted origin\"}";
                        }
                        return handleNativeFileDownload(base64Data, fileName, mimeType, false);
                    }
                }, "QuickPressFileDownloader");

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
                        request.setDestinationInExternalPublicDir(android.os.Environment.DIRECTORY_DOWNLOADS, "QuickPress-Partner/" + guessedName);
                        android.app.DownloadManager dm = (android.app.DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
                        if (dm != null) {
                            dm.enqueue(request);
                            runOnUiThread(() -> Toast.makeText(MainActivity.this, "Downloading " + guessedName, Toast.LENGTH_SHORT).show());
                        }
                    } catch (Throwable ignored) {}
                });

                // Safely enable offscreen pre-rasterization via reflection if supported by
                // Chromium engine
                try {
                    java.lang.reflect.Method m = webView.getClass().getMethod("setOffscreenPreRaster", boolean.class);
                    m.invoke(webView, true);
                } catch (Throwable ignored) {
                }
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
                values.put(android.provider.MediaStore.Downloads.RELATIVE_PATH, android.os.Environment.DIRECTORY_DOWNLOADS + "/QuickPress-Partner");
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
            if (checkSelfPermission(
                    android.Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                perms.add(android.Manifest.permission.POST_NOTIFICATIONS);
            }
        }
        if (checkSelfPermission(
                android.Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            perms.add(android.Manifest.permission.ACCESS_FINE_LOCATION);
        }
        if (checkSelfPermission(
                android.Manifest.permission.ACCESS_COARSE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            perms.add(android.Manifest.permission.ACCESS_COARSE_LOCATION);
        }
        if (!perms.isEmpty()) {
            requestPermissions(perms.toArray(new String[0]), 1001);
        }
    }

    private void createNotificationChannels() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager == null)
                return;

            // 1. High-Priority Urgent Dispatch Channel for Partner (Locksceen +
            // FullScreenIntent,
            // silent channel so PartnerOrderRingService's single MediaPlayer owns the ring
            // sound without double-bell)
            NotificationChannel urgentChannelV2 = new NotificationChannel(
                    "quickpress_urgent_dispatch_v2",
                    "QuickPress Urgent Order Alerts",
                    NotificationManager.IMPORTANCE_HIGH);
            urgentChannelV2.setDescription("Loud alerts for incoming orders requiring store acceptance");
            urgentChannelV2.enableVibration(false);
            urgentChannelV2.setLockscreenVisibility(android.app.Notification.VISIBILITY_PUBLIC);
            urgentChannelV2.setBypassDnd(true);
            urgentChannelV2.setSound(null, null);
            manager.createNotificationChannel(urgentChannelV2);

            // Legacy channel kept compatible if old notifications arrive
            NotificationChannel urgentChannel = new NotificationChannel(
                    "quickpress_urgent_dispatch",
                    "QuickPress Legacy Order Alerts",
                    NotificationManager.IMPORTANCE_HIGH);
            urgentChannel.setSound(null, null);
            urgentChannel.enableVibration(false);
            urgentChannel.setLockscreenVisibility(android.app.Notification.VISIBILITY_PUBLIC);
            manager.createNotificationChannel(urgentChannel);

            // 2. Standard Orders Channel
            NotificationChannel ordersChannel = new NotificationChannel(
                    "quickpress_orders",
                    "QuickPress Order Updates",
                    NotificationManager.IMPORTANCE_HIGH);
            ordersChannel.setDescription("Status updates for store orders");
            ordersChannel.enableVibration(true);
            ordersChannel.setLockscreenVisibility(android.app.Notification.VISIBILITY_PUBLIC);
            manager.createNotificationChannel(ordersChannel);

            // 3. Persistent Store Status Channel (Silent, low priority, lockscreen public)
            NotificationChannel statusChannel = new NotificationChannel(
                    "quickpress_store_status",
                    "QuickPress Store Status",
                    NotificationManager.IMPORTANCE_LOW);
            statusChannel.setDescription("Persistent status notification when store is online or offline");
            statusChannel.setShowBadge(false);
            statusChannel.setLockscreenVisibility(android.app.Notification.VISIBILITY_PUBLIC);
            statusChannel.setSound(null, null);
            statusChannel.enableVibration(false);
            manager.createNotificationChannel(statusChannel);

            // 4. Dedicated Order Cancelled Bell Channel
            NotificationChannel cancelChannel = new NotificationChannel(
                    "quickpress_order_cancelled",
                    "QuickPress Order Cancellations",
                    NotificationManager.IMPORTANCE_HIGH);
            cancelChannel.setDescription("Distinct cancel bell alert when a store order is cancelled");
            cancelChannel.enableVibration(true);
            cancelChannel.setVibrationPattern(new long[] { 0, 320, 140, 420 });
            cancelChannel.setLockscreenVisibility(android.app.Notification.VISIBILITY_PUBLIC);
            Uri cancelUri = Uri.parse("android.resource://" + getPackageName() + "/" + R.raw.qp_cancel_bell);
            AudioAttributes cancelAttrs = new AudioAttributes.Builder()
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .setUsage(AudioAttributes.USAGE_NOTIFICATION_EVENT)
                    .build();
            cancelChannel.setSound(cancelUri, cancelAttrs);
            manager.createNotificationChannel(cancelChannel);
        }
    }

    /**
     * Native Android Merchant Bridge:
     * Handles Lockscreen Wakeup, Battery Optimization Whitelisting, and Overlay
     * Permissions.
     */
    public class QuickPressMerchantBridge {
        @JavascriptInterface
        public void wakeScreen() {
            runOnUiThread(() -> {
                try {
                    PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                    if (pm != null) {
                        PowerManager.WakeLock wl = pm.newWakeLock(
                                PowerManager.SCREEN_BRIGHT_WAKE_LOCK |
                                        PowerManager.ACQUIRE_CAUSES_WAKEUP |
                                        PowerManager.ON_AFTER_RELEASE,
                                "quickpress:merchant_order_wakeup");
                        wl.acquire(20000); // 20 seconds bright wakeup
                    }
                } catch (Exception ignored) {
                }
            });
        }

        @JavascriptInterface
        public boolean isBatteryOptimizationIgnored() {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                return pm != null && pm.isIgnoringBatteryOptimizations(getPackageName());
            }
            return true;
        }

        @JavascriptInterface
        public void requestIgnoreBatteryOptimization() {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    try {
                        PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                        if (pm != null && !pm.isIgnoringBatteryOptimizations(getPackageName())) {
                            Intent intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
                            intent.setData(Uri.parse("package:" + getPackageName()));
                            startActivity(intent);
                        }
                    } catch (Exception e) {
                        try {
                            Intent intent = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                            startActivity(intent);
                        } catch (Exception ignored) {
                        }
                    }
                }
            });
        }

        @JavascriptInterface
        public boolean canDrawOverlays() {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                return Settings.canDrawOverlays(MainActivity.this);
            }
            return true;
        }

        @JavascriptInterface
        public void requestOverlayPermission() {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    try {
                        if (!Settings.canDrawOverlays(MainActivity.this)) {
                            Intent intent = new Intent(
                                    Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                                    Uri.parse("package:" + getPackageName()));
                            startActivity(intent);
                        }
                    } catch (Exception ignored) {
                    }
                }
            });
        }

        @JavascriptInterface
        public boolean areNotificationsEnabled() {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                return checkSelfPermission(
                        android.Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED;
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                return manager != null && manager.areNotificationsEnabled();
            }
            return true;
        }

        @JavascriptInterface
        public void openNotificationSettings() {
            runOnUiThread(() -> {
                try {
                    Intent intent = new Intent();
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        intent.setAction(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                        intent.putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName());
                    } else {
                        intent.setAction(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                        intent.setData(Uri.parse("package:" + getPackageName()));
                    }
                    startActivity(intent);
                } catch (Exception ignored) {
                }
            });
        }

        @JavascriptInterface
        public boolean isLocationGranted() {
            return checkSelfPermission(
                    android.Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED ||
                    checkSelfPermission(
                            android.Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
        }

        @JavascriptInterface
        public void requestLocationPermission() {
            runOnUiThread(() -> {
                requestPermissions(new String[] {
                        android.Manifest.permission.ACCESS_FINE_LOCATION,
                        android.Manifest.permission.ACCESS_COARSE_LOCATION
                }, 1002);
            });
        }

        @JavascriptInterface
        public boolean isCameraGranted() {
            return checkSelfPermission(android.Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED;
        }

        @JavascriptInterface
        public void requestCameraPermission() {
            runOnUiThread(() -> {
                requestPermissions(new String[] { android.Manifest.permission.CAMERA }, 1003);
            });
        }

        @JavascriptInterface
        public void openAppSettings() {
            runOnUiThread(() -> {
                try {
                    Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                    intent.setData(Uri.parse("package:" + getPackageName()));
                    startActivity(intent);
                } catch (Exception ignored) {
                }
            });
        }

        @JavascriptInterface
        public void requestAllPermissions() {
            runOnUiThread(() -> {
                requestDevicePermissions();
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                    if (pm != null && !pm.isIgnoringBatteryOptimizations(getPackageName())) {
                        try {
                            Intent intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
                            intent.setData(Uri.parse("package:" + getPackageName()));
                            startActivity(intent);
                        } catch (Exception ignored) {
                        }
                    }
                }
            });
        }

        @JavascriptInterface
        public void postStoreStatusNotification(final String title, final String body, final boolean isOffline) {
            runOnUiThread(() -> {
                try {
                    NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                    if (manager == null)
                        return;

                    Intent openIntent = new Intent(MainActivity.this, MainActivity.class);
                    openIntent.setAction(Intent.ACTION_MAIN);
                    openIntent.addCategory(Intent.CATEGORY_LAUNCHER);
                    openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);

                    int flags = PendingIntent.FLAG_UPDATE_CURRENT;
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                        flags |= PendingIntent.FLAG_IMMUTABLE;
                    }
                    PendingIntent openPendingIntent = PendingIntent.getActivity(
                            MainActivity.this, 100, openIntent, flags);

                    String notifTitle = (title != null && !title.trim().isEmpty())
                            ? title.trim()
                            : (isOffline ? "🔴 Your store is temporarily offline" : "🟢 Your store is Online");
                    String notifBody = (body != null && !body.trim().isEmpty())
                            ? body.trim()
                            : (isOffline ? "Go online now to receive orders" : "Accepting incoming customer orders");

                    NotificationCompat.Builder builder = new NotificationCompat.Builder(MainActivity.this,
                            "quickpress_store_status")
                            .setSmallIcon(R.mipmap.ic_launcher)
                            .setContentTitle(notifTitle)
                            .setContentText(notifBody)
                            .setPriority(NotificationCompat.PRIORITY_LOW)
                            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                            .setContentIntent(openPendingIntent)
                            .setOngoing(isOffline)
                            .setAutoCancel(!isOffline)
                            .setOnlyAlertOnce(true);

                    if (isOffline) {
                        Intent goOnlineIntent = new Intent(MainActivity.this, MainActivity.class);
                        goOnlineIntent.setAction("com.quickpress.partner.ACTION_GO_ONLINE");
                        goOnlineIntent.putExtra("qp_action", "go_online");
                        goOnlineIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);

                        PendingIntent goOnlinePendingIntent = PendingIntent.getActivity(
                                MainActivity.this, 101, goOnlineIntent, flags);

                        builder.addAction(R.mipmap.ic_launcher, "Go Online", goOnlinePendingIntent);
                    }

                    manager.notify(NOTIFICATION_ID_STORE_STATUS, builder.build());
                } catch (Exception e) {
                    e.printStackTrace();
                }
            });
        }

        @JavascriptInterface
        public void clearStoreStatusNotification() {
            runOnUiThread(() -> {
                try {
                    NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                    if (manager != null) {
                        manager.cancel(NOTIFICATION_ID_STORE_STATUS);
                    }
                } catch (Exception ignored) {
                }
            });
        }

        @JavascriptInterface
        public void startBackgroundOrderRing(final String orderCode, final String amount, final String customerName) {
            if (!isTrustedQuickPressWebView()) {
                return;
            }
            runOnUiThread(() -> startOrderAlarmDirectly(MainActivity.this, orderCode, amount, customerName));
        }

        @JavascriptInterface
        public void stopBackgroundOrderRing() {
            if (!isTrustedQuickPressWebView()) {
                return;
            }
            stopBackgroundOrderRingNative();
        }

        @JavascriptInterface
        public String getNativeFcmToken() {
            if (!isTrustedQuickPressWebView()) {
                return "";
            }
            try {
                return SecurePrefsHelper.get(getApplicationContext())
                        .getString("fcm_token", "");
            } catch (Exception e) {
                return "";
            }
        }

        @JavascriptInterface
        public void setPartnerAuthIdentity(final String partnerId, final String userId, final String phone,
                final String authToken) {
            if (!isTrustedQuickPressWebView()) {
                return;
            }
            try {
                SharedPreferences prefs = SecurePrefsHelper.get(getApplicationContext());
                SharedPreferences.Editor editor = prefs.edit()
                        .putString("partner_id", partnerId != null ? partnerId : "")
                        .putString("user_id", userId != null ? userId : "")
                        .putString("phone", phone != null ? phone : "");
                if (authToken != null && !authToken.trim().isEmpty()) {
                    editor.putString("auth_token", authToken.trim());
                } else if (authToken != null) {
                    editor.remove("auth_token");
                }
                editor.apply();
                String storedAuth = prefs.getString("auth_token", "");
                if (storedAuth == null || storedAuth.trim().isEmpty()) {
                    return;
                }
                String savedToken = prefs.getString("fcm_token", "");
                if (savedToken != null && !savedToken.isEmpty()) {
                    QuickPressFirebaseService.syncTokenToBackend(getApplicationContext(), savedToken);
                } else {
                    com.google.firebase.messaging.FirebaseMessaging.getInstance().getToken()
                            .addOnCompleteListener(task -> {
                                if (task.isSuccessful() && task.getResult() != null) {
                                    String tok = task.getResult();
                                    prefs.edit().putString("fcm_token", tok).apply();
                                    QuickPressFirebaseService.syncTokenToBackend(getApplicationContext(), tok);
                                }
                            });
                }
            } catch (Exception ignored) {
            }
        }

        @JavascriptInterface
        public void setPartnerIdentity(final String partnerId, final String userId, final String phone) {
            setPartnerAuthIdentity(partnerId, userId, phone, null);
        }

        @JavascriptInterface
        public void clearPartnerIdentity() {
            if (!isTrustedQuickPressWebView()) {
                return;
            }
            try {
                SharedPreferences prefs = SecurePrefsHelper.get(getApplicationContext());
                prefs.edit()
                        .remove("partner_id")
                        .remove("user_id")
                        .remove("phone")
                        .remove("auth_token")
                        .apply();
            } catch (Exception ignored) {
            }
            runOnUiThread(() -> {
                stopBackgroundOrderRingNative();
                PartnerStoreOnlineService.stop(MainActivity.this);
            });
        }

        @JavascriptInterface
        public void startStoreOnlineService() {
            runOnUiThread(() -> PartnerStoreOnlineService.start(MainActivity.this));
        }

        @JavascriptInterface
        public void stopStoreOnlineService() {
            runOnUiThread(() -> PartnerStoreOnlineService.stop(MainActivity.this));
        }

        @JavascriptInterface
        public String consumePendingOrderAction() {
            String act = pendingOrderAction;
            String code = pendingOrderCode;
            pendingOrderAction = null;
            pendingOrderCode = null;
            if (act == null || code == null || code.isEmpty()) {
                return "";
            }
            try {
                JSONObject json = new JSONObject();
                json.put("action", act);
                json.put("code", code);
                return json.toString();
            } catch (Exception e) {
                return "";
            }
        }

        @JavascriptInterface
        public boolean canUseFullScreenIntent() {
            if (Build.VERSION.SDK_INT >= 34) {
                try {
                    NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                    return manager == null || manager.canUseFullScreenIntent();
                } catch (Exception ignored) {
                }
            }
            return true;
        }

        @JavascriptInterface
        public void requestFullScreenIntentPermission() {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT >= 34) {
                    try {
                        NotificationManager manager = (NotificationManager) getSystemService(
                                Context.NOTIFICATION_SERVICE);
                        if (manager != null && !manager.canUseFullScreenIntent()) {
                            Intent intent = new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT);
                            intent.setData(Uri.parse("package:" + getPackageName()));
                            startActivity(intent);
                        }
                    } catch (Exception ignored) {
                    }
                }
            });
        }
        @JavascriptInterface
        public String getIntegritySignals() {
            if (!isTrustedQuickPressWebView()) {
                return "{}";
            }
            return AppIntegrityHelper.collectIntegritySignalsJson(getApplicationContext());
        }

        @JavascriptInterface
        public String requestPlayIntegrityToken(final String nonce) {
            if (!isTrustedQuickPressWebView()) {
                return "untrusted";
            }
            WebView webView = getBridge() != null ? getBridge().getWebView() : null;
            AppIntegrityHelper.requestPlayIntegrityToken(MainActivity.this, webView, nonce);
            return "pending";
        }
    }
}
