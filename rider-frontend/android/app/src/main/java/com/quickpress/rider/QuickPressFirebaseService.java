package com.quickpress.rider;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.util.Log;
import androidx.annotation.NonNull;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Map;

/**
 * Native Android Firebase Cloud Messaging Service for QuickPress Captain /
 * Rider.
 * Receives real-time background push notifications when app is closed, asleep,
 * or minimized,
 * wakes the screen immediately, triggers continuous loud looping trip alarm,
 * and displays heads-up high-priority order dispatch alert over the lockscreen.
 */
public class QuickPressFirebaseService extends FirebaseMessagingService {
    private static final String TAG = "QuickPressRiderFCM";
    public static final String PREF_NAME = "qp_rider_prefs";
    public static final String KEY_FCM_TOKEN = "fcm_token";

    @Override
    public void onNewToken(@NonNull String token) {
        super.onNewToken(token);
        Log.d(TAG, "New Rider FCM Token received: " + token);

        // Store token in SharedPreferences
        try {
            SharedPreferences prefs = getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE);
            prefs.edit().putString(KEY_FCM_TOKEN, token).apply();
        } catch (Exception e) {
            Log.w(TAG, "Failed to persist FCM token in rider prefs: " + e.getMessage());
        }

        // Synchronize token to backend in background thread
        syncTokenToBackend(getApplicationContext(), token);
    }

    @Override
    public void onMessageReceived(@NonNull RemoteMessage remoteMessage) {
        super.onMessageReceived(remoteMessage);
        Log.d(TAG, "Push message received for rider from: " + remoteMessage.getFrom());

        Map<String, String> data = remoteMessage.getData();
        String title = null;
        String body = null;

        if (remoteMessage.getNotification() != null) {
            title = remoteMessage.getNotification().getTitle();
            body = remoteMessage.getNotification().getBody();
        }

        if (data != null && !data.isEmpty()) {
            if (title == null)
                title = data.get("title");
            if (body == null)
                body = data.get("body");
            if (body == null)
                body = data.get("description");

            String orderCode = data.get("orderCode");
            if (orderCode == null)
                orderCode = data.get("order_code");
            if (orderCode == null)
                orderCode = data.get("code");
            if (orderCode == null)
                orderCode = data.get("orderId");

            String amount = data.get("amount");
            if (amount == null)
                amount = data.get("fare");
            if (amount == null)
                amount = data.get("total");

            String customerName = data.get("customerName");
            if (customerName == null)
                customerName = data.get("customer_name");

            String pickupAddress = data.get("pickupAddress");
            if (pickupAddress == null)
                pickupAddress = data.get("pickup_address");

            String channelId = data.get("channel_id");
            String ringBell = data.get("ring_bell");
            String wakeScreen = data.get("wake_screen");
            String type = data.get("type");
            String kind = data.get("kind");
            String cancelledAt = data.get("cancelledAt");
            String cancelledBy = data.get("cancelledBy");
            String reason = data.get("reason");
            String orderId = data.get("orderId");
            String offerId = data.get("offerId");
            String riderAccepted = data.get("riderAccepted");

            boolean isStopRing = "order-stop-ring".equals(kind) || "order.stop_ring".equals(type);
            if (isStopRing) {
                MainActivity.stopBackgroundOrderRingDirectly(getApplicationContext());
                return;
            }

            boolean isSessionTerminated = "session-terminated".equals(kind)
                    || "rider.session_replaced".equals(type)
                    || "session.terminated".equals(type);
            if (isSessionTerminated) {
                MainActivity.stopBackgroundOrderRingDirectly(getApplicationContext());
                try {
                    Intent locStop = new Intent(getApplicationContext(), CaptainLocationService.class);
                    locStop.setAction(CaptainLocationService.ACTION_STOP);
                    getApplicationContext().stopService(locStop);
                } catch (Exception ignored) {}
                try {
                    Intent bubbleStop = new Intent(getApplicationContext(), FloatingBubbleService.class);
                    bubbleStop.setAction(FloatingBubbleService.ACTION_STOP);
                    getApplicationContext().stopService(bubbleStop);
                } catch (Exception ignored) {}
                try {
                    SharedPreferences prefs = getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE);
                    prefs.edit()
                            .remove("rider_id")
                            .remove("user_id")
                            .remove("phone")
                            .putString("force_logout_reason",
                                    "Aapki Captain ID dusre phone me login ho gayi hai, isliye is phone se logout kar diya gaya hai.")
                            .apply();
                } catch (Exception ignored) {}
                MainActivity.triggerForceLogoutNotification(
                        getApplicationContext(),
                        title != null ? title : "Captain Account Signed Out",
                        body != null ? body : "Logged out because your Captain ID was signed in on another phone.");
                return;
            }

            boolean suppressAlarm = "true".equalsIgnoreCase(data.get("suppressAlarm"))
                    || "true".equalsIgnoreCase(data.get("adminOverride"))
                    || "admin".equalsIgnoreCase(data.get("actorRole"));

            boolean isCancelEvent = "order-cancelled".equals(kind)
                    || "order.cancelled".equals(type)
                    || "ride.cancelled".equals(type)
                    || "quickpress_order_cancelled".equals(channelId)
                    || "cancel_bell".equals(ringBell);

            if (isCancelEvent) {
                MainActivity.stopBackgroundOrderRingDirectly(getApplicationContext());
                if (suppressAlarm) {
                    return;
                }
                String dedupKey = (orderId != null && !orderId.isEmpty()) ? orderId : orderCode;
                if (isFreshCancel(cancelledAt) && !hasAlertedCancel(dedupKey)
                        && !"false".equalsIgnoreCase(riderAccepted)) {
                    rememberAlertedCancel(dedupKey);
                    MainActivity.triggerCancelBellNotification(
                            getApplicationContext(),
                            orderCode != null ? orderCode : "",
                            reason != null ? reason : "Order cancelled",
                            cancelledBy != null ? cancelledBy : "customer");
                }
                return;
            }

            boolean isUrgentOrder = !suppressAlarm && ("quickpress_urgent_dispatch".equals(channelId)
                    || "quickpress_urgent_dispatch_v2".equals(channelId)
                    || "true".equalsIgnoreCase(ringBell)
                    || "true".equalsIgnoreCase(wakeScreen)
                    || "new_order_offer".equals(type)
                    || "order.rider_offer".equals(type)
                    || "order.offer".equals(type)
                    || "dispatch.offer".equals(type)
                    || "order-new".equals(kind)
                    || "rider-offer".equals(kind));

            if (isUrgentOrder) {
                Log.d(TAG, "⚡ Starting foreground RiderOrderRingService for captain: " + orderCode);
                RiderOrderRingService.startRing(
                        getApplicationContext(),
                        orderCode != null ? orderCode : "OFFER",
                        orderId != null ? orderId : "",
                        offerId != null ? offerId : "",
                        amount != null ? amount : "50",
                        customerName != null ? customerName : "Customer",
                        pickupAddress != null ? pickupAddress : "Pickup Hub");
            }
        }
    }

    private boolean isFreshCancel(String cancelledAtIso) {
        if (cancelledAtIso == null || cancelledAtIso.trim().isEmpty())
            return true;
        try {
            String clean = cancelledAtIso.trim().replaceFirst("(\\.\\d+)?(Z|[+-]\\d\\d:?\\d\\d)$", "");
            java.text.SimpleDateFormat sdf = new java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss",
                    java.util.Locale.US);
            sdf.setTimeZone(java.util.TimeZone.getTimeZone("UTC"));
            java.util.Date parsed = sdf.parse(clean);
            if (parsed == null)
                return true;
            long ageMs = System.currentTimeMillis() - parsed.getTime();
            return ageMs <= 120_000L;
        } catch (Exception e) {
            return true;
        }
    }

    private boolean hasAlertedCancel(String key) {
        if (key == null || key.isEmpty())
            return false;
        SharedPreferences prefs = getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE);
        long exp = prefs.getLong("cancel_alert_" + key, 0L);
        return exp > System.currentTimeMillis();
    }

    private void rememberAlertedCancel(String key) {
        if (key == null || key.isEmpty())
            return;
        SharedPreferences prefs = getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE);
        prefs.edit().putLong("cancel_alert_" + key, System.currentTimeMillis() + 86_400_000L).apply();
    }

    public static void syncTokenToBackend(final Context context, final String token) {
        if (context == null || token == null || token.trim().isEmpty()) {
            return;
        }
        new Thread(() -> {
            try {
                SharedPreferences prefs = context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE);
                String riderId = prefs.getString("rider_id", "");
                String userId = prefs.getString("user_id", "");
                String phone = prefs.getString("phone", "");
                if (riderId.isEmpty() && userId.isEmpty() && phone.isEmpty()) {
                    Log.d(TAG, "Skipping native rider token sync until Captain logs in.");
                    return;
                }

                String apiBaseUrl = context.getString(R.string.api_base_url).trim().replaceAll("/+$", "");
                URL url = new URL(apiBaseUrl + "/api/notifications/fcm-token");
                HttpURLConnection conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod("POST");
                conn.setRequestProperty("Content-Type", "application/json");
                conn.setConnectTimeout(8000);
                conn.setReadTimeout(8000);
                conn.setDoOutput(true);

                org.json.JSONObject json = new org.json.JSONObject();
                json.put("token", token);
                json.put("device", "android");
                json.put("deviceType", "android");
                json.put("role", "rider");
                if (!riderId.isEmpty())
                    json.put("riderId", riderId);
                if (!userId.isEmpty())
                    json.put("userId", userId);
                if (!phone.isEmpty())
                    json.put("phone", phone);

                try (OutputStream os = conn.getOutputStream()) {
                    byte[] input = json.toString().getBytes(StandardCharsets.UTF_8);
                    os.write(input, 0, input.length);
                }

                int code = conn.getResponseCode();
                Log.d(TAG, "Rider Token sync HTTP response code: " + code);
                conn.disconnect();
            } catch (Exception e) {
                Log.w(TAG, "Rider Token sync network notice: " + e.getMessage());
            }
        }).start();
    }
}
