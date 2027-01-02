package com.quickpress.rider;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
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
import android.speech.tts.TextToSpeech;
import android.view.Display;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.Toast;
import androidx.activity.OnBackPressedCallback;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;
import com.google.firebase.messaging.FirebaseMessaging;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

public class MainActivity extends BridgeActivity {
    private long lastBackPressTime = 0;
    public static boolean isCaptainOnline = false;
    private boolean isWebViewConfigured = false;
    private boolean apiFixScheduled = false;
    private final QuickPressRiderBridge riderBridge = new QuickPressRiderBridge();
    private RazorpayCustomBridge razorpayCustomBridge = null;

    private static final int NOTIFICATION_ID_URGENT_ORDER = 9001;
    private static final int NOTIFICATION_ID_CANCELLED_ORDER = 9009;
    private static MediaPlayer backgroundAlarmPlayer = null;
    private static MediaPlayer cancelBellPlayer = null;
    private static PowerManager.WakeLock orderAlarmWakeLock = null;
    public static boolean isAlarmRinging = false;
    private static String pendingOfferAction = null;
    private static String pendingOfferCode = null;
    private static String pendingOfferId = null;
    private TextToSpeech navTts = null;
    private volatile boolean navTtsReady = false;
    private BroadcastReceiver locationUpdateReceiver = null;
    private BroadcastReceiver navResultReceiver = null;

    public void startCaptainLocationServiceInternal() {
        try {
            boolean hasFine = checkSelfPermission(
                    android.Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
            boolean hasCoarse = checkSelfPermission(
                    android.Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
            if (!hasFine && !hasCoarse)
                return;
            Intent intent = new Intent(this, CaptainLocationService.class);
            intent.setAction(CaptainLocationService.ACTION_START);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                startForegroundService(intent);
            } else {
                startService(intent);
            }
        } catch (Throwable ignored) {
        }
    }

    public void stopCaptainLocationServiceInternal() {
        try {
            Intent intent = new Intent(this, CaptainLocationService.class);
            intent.setAction(CaptainLocationService.ACTION_STOP);
            stopService(intent);
        } catch (Throwable ignored) {
        }
    }

    private void initNavigationTts() {
        if (navTts != null)
            return;
        try {
            navTts = new TextToSpeech(this, status -> {
                navTtsReady = (status == TextToSpeech.SUCCESS);
                if (navTtsReady && navTts != null) {
                    try {
                        navTts.setLanguage(new Locale("hi", "IN"));
                        navTts.setSpeechRate(1.04f);
                    } catch (Exception ignored) {
                    }
                }
            });
        } catch (Exception ignored) {
        }
    }

    private void registerNativeLocationReceiver() {
        if (locationUpdateReceiver != null)
            return;
        locationUpdateReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                if (intent == null)
                    return;
                double lat = intent.getDoubleExtra("lat", 0.0);
                double lng = intent.getDoubleExtra("lng", 0.0);
                double speed = intent.getDoubleExtra("speed", -1.0);
                double heading = intent.getDoubleExtra("heading", -1.0);
                double accuracy = intent.getDoubleExtra("accuracy", -1.0);
                boolean isMock = intent.getBooleanExtra("isMock", false);
                if (lat == 0.0 && lng == 0.0)
                    return;

                WebView webView = getBridge() != null ? getBridge().getWebView() : null;
                if (webView != null) {
                    final String js = "(function(){window.dispatchEvent(new CustomEvent('qp:native-location',{detail:{"
                            + "lat:" + lat + ",lng:" + lng
                            + ",speed:" + (speed >= 0 ? speed : "null")
                            + ",heading:" + (heading >= 0 ? heading : "null")
                            + ",accuracy:" + (accuracy >= 0 ? accuracy : "null")
                            + ",isMock:" + isMock + "}}));})();";
                    webView.post(() -> webView.evaluateJavascript(js, null));
                }
            }
        };
        try {
            ContextCompat.registerReceiver(
                    this,
                    locationUpdateReceiver,
                    new IntentFilter(CaptainLocationService.ACTION_LOCATION_BROADCAST),
                    ContextCompat.RECEIVER_NOT_EXPORTED);
        } catch (Exception ignored) {
        }

        if (navResultReceiver == null) {
            navResultReceiver = new BroadcastReceiver() {
                @Override
                public void onReceive(Context context, Intent intent) {
                    if (intent == null || !intent.getBooleanExtra(BlinkitNavigationActivity.EXTRA_ARRIVED, false))
                        return;
                    String ordNum = intent.getStringExtra(BlinkitNavigationActivity.EXTRA_ORDER_NUMBER);
                    WebView webView = getBridge() != null ? getBridge().getWebView() : null;
                    if (webView != null) {
                        final String safeOrd = ordNum != null ? ordNum.replace("'", "") : "";
                        final String js = "(function(){window.dispatchEvent(new CustomEvent('qp:native-nav-arrived',{detail:{arrived:true,orderNumber:'"
                                + safeOrd + "'}}));})();";
                        webView.post(() -> webView.evaluateJavascript(js, null));
                    }
                }
            };
            try {
                ContextCompat.registerReceiver(
                        this,
                        navResultReceiver,
                        new IntentFilter(BlinkitNavigationActivity.ACTION_NATIVE_NAV_RESULT),
                        ContextCompat.RECEIVER_NOT_EXPORTED);
            } catch (Exception ignored) {
            }
        }
    }

    public void startFloatingBubbleInternal() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                if (Settings.canDrawOverlays(this)) {
                    Intent intent = new Intent(this, FloatingBubbleService.class);
                    intent.setAction(FloatingBubbleService.ACTION_START);
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        startForegroundService(intent);
                    } else {
                        startService(intent);
                    }
                }
            }
        } catch (Throwable t) {
            android.util.Log.e("MainActivity", "startFloatingBubbleInternal error: " + t.getMessage(), t);
        }
    }

    public void stopFloatingBubbleInternal() {
        try {
            Intent intent = new Intent(this, FloatingBubbleService.class);
            intent.setAction(FloatingBubbleService.ACTION_STOP);
            stopService(intent);
        } catch (Throwable t) {
            android.util.Log.e("MainActivity", "stopFloatingBubbleInternal error: " + t.getMessage(), t);
        }
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        razorpayCustomBridge = new RazorpayCustomBridge(this, () -> getBridge() != null ? getBridge().getWebView() : null);

        // 1. Enable Hardware Acceleration & Lockscreen Wakeup
        getWindow().setFlags(
                WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED,
                WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        } else {
            getWindow().addFlags(
                    WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED |
                            WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        }

        // 2. Unlock Highest Supported Display Refresh Rate (90Hz / 120Hz / 144Hz)
        unlockHighRefreshRate();

        // 3. Request Android 13+ Notification Permission & Urgent Channels
        requestDevicePermissions();
        createNotificationChannels();

        // 3b. Eagerly retrieve & sync FCM token on startup so multi-device alerts never wait on JS registration
        try {
            FirebaseMessaging.getInstance().getToken().addOnCompleteListener(task -> {
                if (task.isSuccessful() && task.getResult() != null) {
                    String tok = task.getResult();
                    SecurePrefsHelper.get(getApplicationContext())
                            .edit().putString(QuickPressFirebaseService.KEY_FCM_TOKEN, tok).apply();
                    QuickPressFirebaseService.syncTokenToBackend(getApplicationContext(), tok);
                }
            });
        } catch (Throwable ignored) {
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
                                    "    if (path === '/' || path === '/dashboard' || path === '/orders' || path === '/auth' || path === '/otp' || path === '/language' || path === '/permissions' || path === '/registration' || path === '/verification' || path === '/suspended') {" +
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
        // 4. API Reachability Auto-Fix for Live Production
        startPeriodicApiFix();

        // 5. Configure WebView once (without View-level LAYER_TYPE_HARDWARE or
        // reflection)
        configureWebViewOnce();

        // 6. Check if launched from Floating Bubble with route
        handleIncomingRoute(getIntent());
        initNavigationTts();
        registerNativeLocationReceiver();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIncomingRoute(intent);
    }

    private void handleIncomingRoute(Intent intent) {
        if (intent == null)
            return;
        final String action = intent.getStringExtra("qp_action");
        final String code = intent.getStringExtra("order_code");
        final String ordId = intent.getStringExtra("order_id");
        final String offId = intent.getStringExtra("offer_id");
        final String targetCode = (code != null && !code.isEmpty()) ? code : (ordId != null ? ordId : "");

        if ("accept_offer".equals(action) || "view_offer".equals(action)) {
            pendingOfferAction = action;
            pendingOfferCode = targetCode;
            pendingOfferId = offId != null ? offId : "";
            if ("accept_offer".equals(action)) {
                stopBackgroundOrderRingDirectly(this);
            }
            android.os.Handler handler = new android.os.Handler(android.os.Looper.getMainLooper());
            Runnable dispatchOffer = new Runnable() {
                int attempts = 0;

                @Override
                public void run() {
                    WebView webView = getBridge() != null ? getBridge().getWebView() : null;
                    if (webView == null) {
                        if (attempts++ < 15)
                            handler.postDelayed(this, 350);
                        return;
                    }
                    final String safeCode = targetCode.replace("'", "");
                    final String safeOffer = (offId != null ? offId : "").replace("'", "");
                    final String evtName = "accept_offer".equals(action)
                            ? "qp:rider:accept_offer"
                            : "qp:rider:view_offer";
                    webView.evaluateJavascript(
                            "(function(){"
                                    + "if(window.__qpRiderOrdersReady){"
                                    + "  window.dispatchEvent(new CustomEvent('" + evtName + "',{detail:{code:'"
                                    + safeCode + "',offerId:'" + safeOffer + "'}}));"
                                    + "  return 'READY';"
                                    + "}"
                                    + "return 'WAIT';"
                                    + "})()",
                            res -> {
                                if ("\"READY\"".equals(res)) {
                                    pendingOfferAction = null;
                                    pendingOfferCode = null;
                                    pendingOfferId = null;
                                } else if (attempts++ < 15) {
                                    handler.postDelayed(this, 350);
                                }
                            });
                }
            };
            handler.postDelayed(dispatchOffer, 250);
        }

        final String route = intent.getStringExtra("route");
        if (route != null && !route.isEmpty()) {
            WebView webView = getBridge() != null ? getBridge().getWebView() : null;
            if (webView != null) {
                webView.postDelayed(() -> {
                    webView.evaluateJavascript(
                            "(function() {" +
                                    "  if (window.__qpNavigate) { window.__qpNavigate('" + route + "'); }" +
                                    "  else { window.dispatchEvent(new CustomEvent('qp:navigate', { detail: { route: '"
                                    + route + "' } })); }" +
                                    "})()",
                            null);
                }, 400);
            }
        }
    }

    @Override
    public void onStart() {
        super.onStart();
        configureWebViewOnce();
    }

    @Override
    public void onResume() {
        super.onResume();
        // Hide floating bubble whenever app is in the foreground
        stopFloatingBubbleInternal();
        configureWebViewOnce();
        ensureWebViewTouchFocus();
        injectApiUrlFix();
    }

    @Override
    public void onPause() {
        super.onPause();
        // Do not spawn overlay bubble in onPause while system permission dialogs may
        // still be on screen.
    }

    @Override
    public void onStop() {
        super.onStop();
        // Show floating bubble only when app actually moves to the background and
        // Captain is online
        if (isCaptainOnline) {
            startFloatingBubbleInternal();
        }
    }

    @Override
    public void onUserLeaveHint() {
        super.onUserLeaveHint();
        if (isCaptainOnline) {
            startFloatingBubbleInternal();
        }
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
        stopBackgroundOrderRingDirectly(this);
        stopCaptainLocationServiceInternal();
        if (locationUpdateReceiver != null) {
            try {
                unregisterReceiver(locationUpdateReceiver);
            } catch (Exception ignored) {
            }
            locationUpdateReceiver = null;
        }
        if (navResultReceiver != null) {
            try {
                unregisterReceiver(navResultReceiver);
            } catch (Exception ignored) {
            }
            navResultReceiver = null;
        }
        if (navTts != null) {
            try {
                navTts.stop();
                navTts.shutdown();
            } catch (Exception ignored) {
            }
            navTts = null;
            navTtsReady = false;
        }
        super.onDestroy();
    }

    public static synchronized void stopBackgroundOrderRingDirectly(final Context context) {
        try {
            isAlarmRinging = false;
            RiderOrderRingService.stopRing(context);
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
                manager.cancel(RiderOrderRingService.NOTIFICATION_ID_RING);
            }
        } catch (Exception ignored) {
        }
    }

    public static void triggerForceLogoutNotification(final Context context, final String title, final String body) {
        try {
            NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager == null)
                return;
            Intent intent = new Intent(context, MainActivity.class);
            intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            int pendingFlags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                pendingFlags |= PendingIntent.FLAG_IMMUTABLE;
            }
            PendingIntent pi = PendingIntent.getActivity(context, 9091, intent, pendingFlags);
            NotificationCompat.Builder builder = new NotificationCompat.Builder(context, "quickpress_orders")
                    .setSmallIcon(R.mipmap.ic_launcher)
                    .setContentTitle(title != null ? title : "Captain Account Signed Out")
                    .setContentText(body != null ? body : "Signed in on another device.")
                    .setPriority(NotificationCompat.PRIORITY_HIGH)
                    .setAutoCancel(true)
                    .setContentIntent(pi);
            manager.notify(9091, builder.build());
        } catch (Exception ignored) {
        }
    }

    public static synchronized void startOrderAlarmDirectly(final Context context, final String orderCode,
            final String amount, final String customerName, final String pickupAddress) {
        try {
            if (isAlarmRinging)
                return;
            isAlarmRinging = true;
            RiderOrderRingService.startRing(
                    context,
                    orderCode != null ? orderCode : "OFFER",
                    "",
                    "",
                    amount != null ? amount : "50",
                    customerName != null ? customerName : "Customer",
                    pickupAddress != null ? pickupAddress : "Pickup Hub");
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
                            "quickpress:captain_cancel_wakeup");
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
                viewIntent.setAction("com.quickpress.rider.ACTION_VIEW_CANCELLED");
                viewIntent.putExtra("route", "/orders");
                viewIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP
                        | Intent.FLAG_ACTIVITY_NEW_TASK);
                PendingIntent viewPendingIntent = PendingIntent.getActivity(context, 209, viewIntent, flags);

                String displayCode = (orderCode != null && !orderCode.trim().isEmpty()) ? orderCode.trim() : "";
                String actorLabel = "partner".equalsIgnoreCase(cancelledBy)
                        ? "Store Partner"
                        : ("admin".equalsIgnoreCase(cancelledBy) ? "Admin" : "Customer");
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
        if (apiFixScheduled)
            return;
        apiFixScheduled = true;
        android.os.Handler handler = new android.os.Handler(android.os.Looper.getMainLooper());
        int[] delays = new int[] { 100, 500, 1500, 4000 };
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
     * Configures Android WebView cleanly using Chromium's native compositor
     * (LAYER_TYPE_NONE)
     * so View-level hardware FBO caching never freezes WebView touch hit-testing on
     * OEM devices.
     */
    private void configureWebViewOnce() {
        if (isWebViewConfigured)
            return;
        try {
            WebView webView = getBridge() != null ? getBridge().getWebView() : null;
            if (webView != null) {
                isWebViewConfigured = true;
                // Keep Chromium WebView's own GPU compositor active without wrapping in a View
                // hardware layer
                webView.setLayerType(View.LAYER_TYPE_NONE, null);
                webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
                webView.setClickable(true);
                webView.setFocusable(true);
                webView.setFocusableInTouchMode(true);

                final boolean debuggableApp = isDebuggableApp();
                WebSettings settings = webView.getSettings();
                settings.setJavaScriptEnabled(true);
                settings.setCacheMode(WebSettings.LOAD_DEFAULT);
                settings.setDomStorageEnabled(true);
                settings.setDatabaseEnabled(true);
                settings.setGeolocationEnabled(true);
                settings.setMixedContentMode(
                        debuggableApp ? WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
                                : WebSettings.MIXED_CONTENT_NEVER_ALLOW);
                settings.setMediaPlaybackRequiresUserGesture(false);
                WebView.setWebContentsDebuggingEnabled(debuggableApp);

                // Register Native Captain Bridge once
                webView.addJavascriptInterface(riderBridge, "QuickPressNativeBridge");
                webView.addJavascriptInterface(riderBridge, "QuickPressRiderBridge");
                if (razorpayCustomBridge != null) {
                    razorpayCustomBridge.attachToWebView(webView);
                }

                webView.requestFocus();
            }
        } catch (Exception ignored) {
            // Best effort webview tuning
        }
    }

    private void ensureWebViewTouchFocus() {
        try {
            WebView webView = getBridge() != null ? getBridge().getWebView() : null;
            if (webView != null) {
                webView.setLayerType(View.LAYER_TYPE_NONE, null);
                webView.setClickable(true);
                webView.setFocusable(true);
                webView.setFocusableInTouchMode(true);
                if (!webView.hasFocus()) {
                    webView.requestFocus();
                }
            }
        } catch (Exception ignored) {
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

            // 1. High-Priority Urgent Dispatch Channel for Rider (silent channel so
            // RiderOrderRingService's single loud MediaPlayer owns audio without
            // double-bell overlap)
            NotificationChannel urgentChannelV2 = new NotificationChannel(
                    "quickpress_urgent_dispatch_v2",
                    "QuickPress Urgent Order Alerts",
                    NotificationManager.IMPORTANCE_HIGH);
            urgentChannelV2.setDescription("Loud alerts for incoming trip offers and assignments");
            urgentChannelV2.enableVibration(false);
            urgentChannelV2.setLockscreenVisibility(android.app.Notification.VISIBILITY_PUBLIC);
            urgentChannelV2.setBypassDnd(true);
            urgentChannelV2.setSound(null, null);
            manager.createNotificationChannel(urgentChannelV2);

            // Legacy channel kept compatible (silent so no notification sound clashes)
            NotificationChannel urgentChannel = new NotificationChannel(
                    "quickpress_urgent_dispatch",
                    "QuickPress Legacy Order Alerts",
                    NotificationManager.IMPORTANCE_HIGH);
            urgentChannel.enableVibration(false);
            urgentChannel.setSound(null, null);
            urgentChannel.setLockscreenVisibility(android.app.Notification.VISIBILITY_PUBLIC);
            manager.createNotificationChannel(urgentChannel);

            // 2. Standard Orders Channel
            NotificationChannel ordersChannel = new NotificationChannel(
                    "quickpress_orders",
                    "QuickPress Order Updates",
                    NotificationManager.IMPORTANCE_HIGH);
            ordersChannel.setDescription("Status updates for active trips and deliveries");
            ordersChannel.enableVibration(true);
            ordersChannel.setLockscreenVisibility(android.app.Notification.VISIBILITY_PUBLIC);
            manager.createNotificationChannel(ordersChannel);

            // 3. Dedicated Order Cancelled Bell Channel
            NotificationChannel cancelChannel = new NotificationChannel(
                    "quickpress_order_cancelled",
                    "QuickPress Order Cancellations",
                    NotificationManager.IMPORTANCE_HIGH);
            cancelChannel.setDescription("Distinct cancel bell alert when an accepted order is cancelled");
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
     * Native Android Captain Bridge:
     * Handles Floating Overlay Bubble (Rapido style), Auto-Foreground on Incoming
     * Order,
     * Background GPS Location, and Battery Optimization Whitelist.
     */
    public class QuickPressRiderBridge {

        @JavascriptInterface
        public void setCaptainOnlineStatus(boolean online) {
            if (!isTrustedQuickPressWebView()) {
                return;
            }
            isCaptainOnline = online;
            runOnUiThread(() -> {
                if (online) {
                    startCaptainLocationServiceInternal();
                } else {
                    stopFloatingBubbleInternal();
                    stopCaptainLocationServiceInternal();
                }
            });
        }

        @JavascriptInterface
        public void startBackgroundLocation() {
            if (!isTrustedQuickPressWebView()) {
                return;
            }
            runOnUiThread(MainActivity.this::startCaptainLocationServiceInternal);
        }

        @JavascriptInterface
        public void stopBackgroundLocation() {
            runOnUiThread(MainActivity.this::stopCaptainLocationServiceInternal);
        }

        @JavascriptInterface
        public void speakNavigation(final String text, final String langCode) {
            if (text == null || text.trim().isEmpty())
                return;
            runOnUiThread(() -> {
                try {
                    if (navTts == null)
                        initNavigationTts();
                    if (navTts != null && navTtsReady) {
                        Locale targetLocale = (langCode != null && langCode.startsWith("hi"))
                                ? new Locale("hi", "IN")
                                : new Locale("en", "IN");
                        navTts.setLanguage(targetLocale);
                        navTts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "qp_nav_cue");
                    }
                } catch (Exception ignored) {
                }
            });
        }

        @JavascriptInterface
        public void stopNavigationSpeech() {
            runOnUiThread(() -> {
                try {
                    if (navTts != null)
                        navTts.stop();
                } catch (Exception ignored) {
                }
            });
        }

        @JavascriptInterface
        public void startFloatingBubble() {
            isCaptainOnline = true;
            // Note: Bubble will show automatically when app is minimized (onPause /
            // onUserLeaveHint)
        }

        @JavascriptInterface
        public void stopFloatingBubble() {
            isCaptainOnline = false;
            runOnUiThread(MainActivity.this::stopFloatingBubbleInternal);
        }

        @JavascriptInterface
        public boolean isFloatingBubbleRunning() {
            return FloatingBubbleService.isRunning;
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
                        Intent intent = new Intent(
                                Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                                Uri.parse("package:" + getPackageName()));
                        startActivity(intent);
                    } catch (Exception ignored) {
                    }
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
        public boolean isBackgroundLocationGranted() {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                return checkSelfPermission(
                        android.Manifest.permission.ACCESS_BACKGROUND_LOCATION) == PackageManager.PERMISSION_GRANTED;
            }
            return isLocationGranted();
        }

        @JavascriptInterface
        public void requestBackgroundLocationPermission() {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    requestPermissions(new String[] { android.Manifest.permission.ACCESS_BACKGROUND_LOCATION }, 1004);
                } else {
                    requestLocationPermission();
                }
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
        public void bringAppToFront(final String targetRoute) {
            runOnUiThread(() -> {
                try {
                    PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                    if (pm != null) {
                        PowerManager.WakeLock wl = pm.newWakeLock(
                                PowerManager.SCREEN_BRIGHT_WAKE_LOCK |
                                        PowerManager.ACQUIRE_CAUSES_WAKEUP |
                                        PowerManager.ON_AFTER_RELEASE,
                                "quickpress:captain_order_wakeup");
                        wl.acquire(15000);
                    }

                    Intent intent = new Intent(MainActivity.this, MainActivity.class);
                    intent.addFlags(
                            Intent.FLAG_ACTIVITY_NEW_TASK |
                                    Intent.FLAG_ACTIVITY_REORDER_TO_FRONT |
                                    Intent.FLAG_ACTIVITY_SINGLE_TOP);
                    if (targetRoute != null && !targetRoute.isEmpty()) {
                        intent.putExtra("route", targetRoute);
                    }
                    startActivity(intent);

                    // Also notify the active webview
                    WebView webView = getBridge() != null ? getBridge().getWebView() : null;
                    if (webView != null && targetRoute != null) {
                        webView.evaluateJavascript(
                                "(function() {" +
                                        "  if (window.__qpNavigate) { window.__qpNavigate('" + targetRoute + "'); }" +
                                        "  else { window.dispatchEvent(new CustomEvent('qp:navigate', { detail: { route: '"
                                        + targetRoute + "' } })); }" +
                                        "})()",
                                null);
                    }
                } catch (Exception ignored) {
                }
            });
        }

        @JavascriptInterface
        public void startBackgroundOrderRing(final String orderCode, final String amount, final String customerName,
                final String pickupAddress) {
            if (!isTrustedQuickPressWebView()) {
                return;
            }
            runOnUiThread(() -> startOrderAlarmDirectly(
                    MainActivity.this,
                    orderCode != null ? orderCode : "OFFER",
                    amount != null ? amount : "₹60",
                    customerName != null ? customerName : "Customer",
                    pickupAddress != null ? pickupAddress : "Kasganj Hub"));
        }

        @JavascriptInterface
        public void startBackgroundOrderRing(final String orderCode, final String amount, final String customerName) {
            startBackgroundOrderRing(orderCode, amount, customerName, "Kasganj Hub");
        }

        @JavascriptInterface
        public void stopBackgroundOrderRing() {
            if (!isTrustedQuickPressWebView()) {
                return;
            }
            stopBackgroundOrderRingDirectly(MainActivity.this);
        }

        @JavascriptInterface
        public String getNativeFcmToken() {
            if (!isTrustedQuickPressWebView()) {
                return "";
            }
            try {
                SharedPreferences prefs = SecurePrefsHelper.get(getApplicationContext());
                String token = prefs.getString(QuickPressFirebaseService.KEY_FCM_TOKEN, null);
                if (token != null && !token.isEmpty()) {
                    return token;
                }
            } catch (Exception ignored) {
            }

            try {
                FirebaseMessaging.getInstance().getToken().addOnCompleteListener(task -> {
                    if (task.isSuccessful() && task.getResult() != null) {
                        try {
                            String tok = task.getResult();
                            SharedPreferences prefs = SecurePrefsHelper.get(getApplicationContext());
                            prefs.edit().putString(QuickPressFirebaseService.KEY_FCM_TOKEN, tok).apply();
                            QuickPressFirebaseService.syncTokenToBackend(getApplicationContext(), tok);
                        } catch (Exception ignored) {
                        }
                    }
                });
            } catch (Exception ignored) {
            }
            return "";
        }

        @JavascriptInterface
        public void clearRiderIdentity() {
            if (!isTrustedQuickPressWebView()) {
                return;
            }
            isCaptainOnline = false;
            try {
                SharedPreferences prefs = SecurePrefsHelper.get(getApplicationContext());
                prefs.edit()
                        .remove("rider_id")
                        .remove("user_id")
                        .remove("phone")
                        .remove("auth_token")
                        .apply();
            } catch (Exception ignored) {
            }
            runOnUiThread(() -> {
                stopFloatingBubbleInternal();
                stopCaptainLocationServiceInternal();
                stopBackgroundOrderRingDirectly(MainActivity.this);
            });
        }

        @JavascriptInterface
        public String consumeForceLogoutReason() {
            if (!isTrustedQuickPressWebView()) {
                return "";
            }
            try {
                SharedPreferences prefs = SecurePrefsHelper.get(getApplicationContext());
                String reason = prefs.getString("force_logout_reason", "");
                if (reason != null && !reason.isEmpty()) {
                    prefs.edit().remove("force_logout_reason").apply();
                    return reason;
                }
            } catch (Exception ignored) {
            }
            return "";
        }

        @JavascriptInterface
        public void setRiderAuthIdentity(final String riderId, final String userId, final String phone,
                final String authToken) {
            if (!isTrustedQuickPressWebView()) {
                return;
            }
            try {
                SharedPreferences prefs = SecurePrefsHelper.get(getApplicationContext());
                SharedPreferences.Editor editor = prefs.edit()
                        .putString("rider_id", riderId != null ? riderId : "")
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
                String savedToken = prefs.getString(QuickPressFirebaseService.KEY_FCM_TOKEN, "");
                if (savedToken != null && !savedToken.isEmpty()) {
                    QuickPressFirebaseService.syncTokenToBackend(getApplicationContext(), savedToken);
                } else {
                    FirebaseMessaging.getInstance().getToken().addOnCompleteListener(task -> {
                        if (task.isSuccessful() && task.getResult() != null) {
                            String tok = task.getResult();
                            prefs.edit().putString(QuickPressFirebaseService.KEY_FCM_TOKEN, tok).apply();
                            QuickPressFirebaseService.syncTokenToBackend(getApplicationContext(), tok);
                        }
                    });
                }
            } catch (Exception ignored) {
            }
        }

        @JavascriptInterface
        public void setRiderIdentity(final String riderId, final String userId, final String phone) {
            setRiderAuthIdentity(riderId, userId, phone, null);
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

        @JavascriptInterface
        public String consumePendingOfferAction() {
            String act = pendingOfferAction;
            String code = pendingOfferCode;
            String offId = pendingOfferId;
            pendingOfferAction = null;
            pendingOfferCode = null;
            pendingOfferId = null;
            if (act == null || ((code == null || code.isEmpty()) && (offId == null || offId.isEmpty()))) {
                return "";
            }
            try {
                org.json.JSONObject json = new org.json.JSONObject();
                json.put("action", act);
                json.put("code", code != null ? code : "");
                json.put("offerId", offId != null ? offId : "");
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
        public void openNativeBlinkitNavigation(
                final double originLat,
                final double originLng,
                final double destLat,
                final double destLng,
                final String targetName,
                final String targetAddress,
                final String targetPhone,
                final String orderNumber,
                final String phaseLabel) {
            runOnUiThread(() -> {
                try {
                    startCaptainLocationServiceInternal();
                    Intent navIntent = new Intent(MainActivity.this, BlinkitNavigationActivity.class);
                    navIntent.putExtra("originLat", originLat);
                    navIntent.putExtra("originLng", originLng);
                    navIntent.putExtra("destLat", destLat);
                    navIntent.putExtra("destLng", destLng);
                    navIntent.putExtra("targetName", targetName != null ? targetName : "Destination");
                    navIntent.putExtra("targetAddress", targetAddress != null ? targetAddress : "");
                    navIntent.putExtra("targetPhone", targetPhone != null ? targetPhone : "");
                    navIntent.putExtra("orderNumber", orderNumber != null ? orderNumber : "");
                    navIntent.putExtra("phaseLabel", phaseLabel != null ? phaseLabel : "Trip");
                    navIntent.putExtra("apiBaseUrl", getString(R.string.api_base_url));
                    startActivity(navIntent);
                } catch (Exception e) {
                    android.util.Log.e("MainActivity", "Failed to launch BlinkitNavigationActivity: " + e.getMessage(),
                            e);
                }
            });
        }
    }
}
