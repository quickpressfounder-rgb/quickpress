package com.quickpress.rider;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.VibrationEffect;
import android.os.Vibrator;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

/**
 * Zomato/Rapido-Model Foreground Ring Service for QuickPress Rider / Captain.
 * Runs under FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK so Android 12-16 keeps
 * the alarm audio, vibration, and lockscreen FullScreenIntent alive when
 * the phone is locked or the Captain is using another app.
 */
public class RiderOrderRingService extends Service {
    public static final String ACTION_START_RING = "com.quickpress.rider.ACTION_START_RING";
    public static final String ACTION_STOP_RING = "com.quickpress.rider.ACTION_STOP_RING";
    public static final String ACTION_CLOSE_OVERLAY = "com.quickpress.rider.ACTION_CLOSE_OVERLAY";

    public static final int NOTIFICATION_ID_RING = 9001;
    private static final long MAX_RING_DURATION_MS = 65_000L;

    private MediaPlayer ringPlayer = null;
    private String activeOrderCode = null;
    private PowerManager.WakeLock wakeLock = null;
    private AudioManager audioManager = null;
    private AudioFocusRequest focusRequest = null;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable autoStopRunnable = this::stopSelfCleanly;

    public static void startRing(
        Context context,
        String orderCode,
        String orderId,
        String offerId,
        String amount,
        String customerName,
        String pickupAddress
    ) {
        try {
            Intent intent = new Intent(context, RiderOrderRingService.class);
            intent.setAction(ACTION_START_RING);
            intent.putExtra("order_code", orderCode != null ? orderCode : "OFFER");
            intent.putExtra("order_id", orderId != null ? orderId : "");
            intent.putExtra("offer_id", offerId != null ? offerId : "");
            intent.putExtra("amount", amount != null ? amount : "50");
            intent.putExtra("customer_name", customerName != null ? customerName : "Customer");
            intent.putExtra("pickup_address", pickupAddress != null ? pickupAddress : "Pickup Hub");
            ContextCompat.startForegroundService(context.getApplicationContext(), intent);
        } catch (Exception e) {
            e.printStackTrace();
        }
    }

    public static void stopRing(Context context) {
        try {
            Intent intent = new Intent(context, RiderOrderRingService.class);
            intent.setAction(ACTION_STOP_RING);
            context.stopService(intent);
        } catch (Exception ignored) {}
        try {
            Intent closeIntent = new Intent(ACTION_CLOSE_OVERLAY);
            closeIntent.setPackage(context.getPackageName());
            context.sendBroadcast(closeIntent);
        } catch (Exception ignored) {}
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP_RING.equals(intent.getAction())) {
            stopSelfCleanly();
            return START_NOT_STICKY;
        }

        final String orderCode = intent != null ? intent.getStringExtra("order_code") : "OFFER";
        final String safeCode = (orderCode != null && !orderCode.trim().isEmpty()) ? orderCode.trim() : "OFFER";
        final String orderId = intent != null ? intent.getStringExtra("order_id") : "";
        final String offerId = intent != null ? intent.getStringExtra("offer_id") : "";
        final String amount = intent != null ? intent.getStringExtra("amount") : "50";
        final String customerName = intent != null ? intent.getStringExtra("customer_name") : "Customer";
        final String pickupAddress = intent != null ? intent.getStringExtra("pickup_address") : "Pickup Hub";

        final boolean alreadyRingingSame = ringPlayer != null && safeCode.equals(activeOrderCode);

        Notification notification = buildUrgentOfferNotification(
            safeCode, orderId, offerId, amount, customerName, pickupAddress
        );

        try {
            if (Build.VERSION.SDK_INT >= 34) {
                startForeground(
                    NOTIFICATION_ID_RING,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
                );
            } else {
                startForeground(NOTIFICATION_ID_RING, notification);
            }
        } catch (Exception e) {
            e.printStackTrace();
        }

        acquireWakeLock();
        if (!alreadyRingingSame) {
            activeOrderCode = safeCode;
            startLoopingAlarmSound();
            startVibration();
        }
        launchFullScreenOverlay(safeCode, orderId, offerId, amount, customerName, pickupAddress);

        handler.removeCallbacks(autoStopRunnable);
        handler.postDelayed(autoStopRunnable, MAX_RING_DURATION_MS);

        return START_NOT_STICKY;
    }

    private Notification buildUrgentOfferNotification(
        String orderCode,
        String orderId,
        String offerId,
        String amount,
        String customerName,
        String pickupAddress
    ) {
        int pendingFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            pendingFlags |= PendingIntent.FLAG_IMMUTABLE;
        }

        Intent overlayIntent = new Intent(this, IncomingRiderOfferActivity.class);
        overlayIntent.putExtra("order_code", orderCode);
        overlayIntent.putExtra("order_id", orderId);
        overlayIntent.putExtra("offer_id", offerId);
        overlayIntent.putExtra("amount", amount);
        overlayIntent.putExtra("customer_name", customerName);
        overlayIntent.putExtra("pickup_address", pickupAddress);
        overlayIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent fullScreenPendingIntent = PendingIntent.getActivity(this, 300, overlayIntent, pendingFlags);

        Intent viewIntent = new Intent(this, MainActivity.class);
        viewIntent.setAction("com.quickpress.rider.ACTION_VIEW_OFFER");
        viewIntent.putExtra("qp_action", "view_offer");
        viewIntent.putExtra("route", "/orders");
        viewIntent.putExtra("order_code", orderCode);
        viewIntent.putExtra("order_id", orderId);
        viewIntent.putExtra("offer_id", offerId);
        viewIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_NEW_TASK);
        PendingIntent viewPendingIntent = PendingIntent.getActivity(this, 301, viewIntent, pendingFlags);

        Intent acceptIntent = new Intent(this, MainActivity.class);
        acceptIntent.setAction("com.quickpress.rider.ACTION_ACCEPT_OFFER");
        acceptIntent.putExtra("qp_action", "accept_offer");
        acceptIntent.putExtra("route", "/orders");
        acceptIntent.putExtra("order_code", orderCode);
        acceptIntent.putExtra("order_id", orderId);
        acceptIntent.putExtra("offer_id", offerId);
        acceptIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_NEW_TASK);
        PendingIntent acceptPendingIntent = PendingIntent.getActivity(this, 302, acceptIntent, pendingFlags);

        String displayCode = (orderCode != null && !orderCode.trim().isEmpty()) ? orderCode.trim() : "OFFER";
        String cleanAmt = amount != null ? amount.replace("₹", "").trim() : "";
        String priceText = !cleanAmt.isEmpty() ? ("₹" + cleanAmt + " · ") : "";
        String descText = priceText + (pickupAddress != null ? pickupAddress : "Pickup Hub") + " • Tap to accept";

        Intent muteIntent = new Intent(this, RiderOrderRingService.class);
        muteIntent.setAction(ACTION_STOP_RING);
        PendingIntent mutePendingIntent = PendingIntent.getService(this, 303, muteIntent, pendingFlags);

        return new NotificationCompat.Builder(this, "quickpress_urgent_dispatch_v2")
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle("New Trip Offer #" + displayCode)
            .setContentText(descText)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setFullScreenIntent(fullScreenPendingIntent, true)
            .setContentIntent(fullScreenPendingIntent)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setOngoing(true)
            .setAutoCancel(false)
            .addAction(R.mipmap.ic_launcher, "ACCEPT RIDE", acceptPendingIntent)
            .addAction(R.mipmap.ic_launcher, "OPEN", viewPendingIntent)
            .addAction(R.mipmap.ic_launcher, "MUTE", mutePendingIntent)
            .build();
    }

    private void launchFullScreenOverlay(
        String orderCode,
        String orderId,
        String offerId,
        String amount,
        String customerName,
        String pickupAddress
    ) {
        try {
            Intent overlayIntent = new Intent(this, IncomingRiderOfferActivity.class);
            overlayIntent.putExtra("order_code", orderCode);
            overlayIntent.putExtra("order_id", orderId);
            overlayIntent.putExtra("offer_id", offerId);
            overlayIntent.putExtra("amount", amount);
            overlayIntent.putExtra("customer_name", customerName);
            overlayIntent.putExtra("pickup_address", pickupAddress);
            overlayIntent.setFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK
                | Intent.FLAG_ACTIVITY_SINGLE_TOP
                | Intent.FLAG_ACTIVITY_CLEAR_TOP
                | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT
            );
            startActivity(overlayIntent);
        } catch (Exception ignored) {
            // Android background start restrictions fall back to setFullScreenIntent above.
        }
    }

    private void acquireWakeLock() {
        try {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                if (wakeLock == null) {
                    wakeLock = pm.newWakeLock(
                        PowerManager.SCREEN_BRIGHT_WAKE_LOCK
                        | PowerManager.ACQUIRE_CAUSES_WAKEUP
                        | PowerManager.ON_AFTER_RELEASE,
                        "quickpress:rider_ring_service"
                    );
                }
                if (!wakeLock.isHeld()) {
                    wakeLock.acquire(35_000L);
                }
            }
        } catch (Exception ignored) {}
    }

    private void startLoopingAlarmSound() {
        try {
            audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
            if (audioManager != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                focusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
                    .setAudioAttributes(
                        new AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_ALARM)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                            .build()
                    )
                    .build();
                audioManager.requestAudioFocus(focusRequest);
            }

            if (ringPlayer != null) {
                try {
                    if (ringPlayer.isPlaying()) ringPlayer.stop();
                    ringPlayer.release();
                } catch (Exception ignored) {}
                ringPlayer = null;
            }

            Uri ringUri = Uri.parse("android.resource://" + getPackageName() + "/" + R.raw.qp_rider_order_ring);
            ringPlayer = new MediaPlayer();
            try {
                ringPlayer.setDataSource(this, ringUri);
            } catch (Exception resErr) {
                Uri fallbackUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
                if (fallbackUri == null) fallbackUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
                if (fallbackUri == null) fallbackUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
                ringPlayer.setDataSource(this, fallbackUri);
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                ringPlayer.setAudioAttributes(
                    new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ALARM)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .build()
                );
            } else {
                ringPlayer.setAudioStreamType(AudioManager.STREAM_ALARM);
            }
            ringPlayer.setVolume(1.0f, 1.0f);
            ringPlayer.setLooping(true);
            ringPlayer.prepare();
            ringPlayer.start();
        } catch (Exception e) {
            e.printStackTrace();
        }
    }

    private void startVibration() {
        try {
            Vibrator v = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
            if (v != null) {
                long[] pattern = new long[]{0, 800, 400, 800, 400};
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    v.vibrate(VibrationEffect.createWaveform(pattern, 0));
                } else {
                    v.vibrate(pattern, 0);
                }
            }
        } catch (Exception ignored) {}
    }

    private void stopSelfCleanly() {
        activeOrderCode = null;
        MainActivity.isAlarmRinging = false;
        handler.removeCallbacks(autoStopRunnable);
        try {
            if (ringPlayer != null) {
                if (ringPlayer.isPlaying()) ringPlayer.stop();
                ringPlayer.release();
                ringPlayer = null;
            }
        } catch (Exception ignored) {}
        try {
            if (audioManager != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && focusRequest != null) {
                audioManager.abandonAudioFocusRequest(focusRequest);
            }
        } catch (Exception ignored) {}
        try {
            Vibrator v = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
            if (v != null) v.cancel();
        } catch (Exception ignored) {}
        try {
            if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        } catch (Exception ignored) {}
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.cancel(NOTIFICATION_ID_RING);
        } catch (Exception ignored) {}
        try {
            Intent closeIntent = new Intent(ACTION_CLOSE_OVERLAY);
            closeIntent.setPackage(getPackageName());
            sendBroadcast(closeIntent);
        } catch (Exception ignored) {}
        try {
            stopForeground(true);
        } catch (Exception ignored) {}
        stopSelf();
    }

    @Override
    public void onDestroy() {
        stopSelfCleanly();
        super.onDestroy();
    }
}

