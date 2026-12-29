package com.quickpress.partner;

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
 * Zomato-Model Foreground Ring Service for QuickPress Partner.
 * Runs under FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK so Android 12-16 does not kill
 * the ringtone or lockscreen wakeup even when the app is minimized or killed.
 */
public class PartnerOrderRingService extends Service {
    public static final String ACTION_START_RING = "com.quickpress.partner.ACTION_START_RING";
    public static final String ACTION_STOP_RING = "com.quickpress.partner.ACTION_STOP_RING";
    public static final String ACTION_CLOSE_OVERLAY = "com.quickpress.partner.ACTION_CLOSE_OVERLAY";

    public static final int NOTIFICATION_ID_RING = 2001;
    private static final long MAX_RING_DURATION_MS = 300_000L;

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
        String amount,
        String customerName,
        String customerArea,
        String itemCount,
        String serviceLabel,
        String isExpress
    ) {
        try {
            Intent intent = new Intent(context, PartnerOrderRingService.class);
            intent.setAction(ACTION_START_RING);
            intent.putExtra("order_code", orderCode != null ? orderCode : "NEW");
            intent.putExtra("amount", amount != null ? amount : "");
            intent.putExtra("customer_name", customerName != null ? customerName : "QuickPress Customer");
            intent.putExtra("customer_area", customerArea != null ? customerArea : "");
            intent.putExtra("item_count", itemCount != null ? itemCount : "1");
            intent.putExtra("service_label", serviceLabel != null ? serviceLabel : "Laundry Care");
            intent.putExtra("is_express", isExpress != null ? isExpress : "false");
            ContextCompat.startForegroundService(context.getApplicationContext(), intent);
        } catch (Exception e) {
            e.printStackTrace();
        }
    }

    public static void stopRing(Context context) {
        try {
            Intent intent = new Intent(context, PartnerOrderRingService.class);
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

        final String orderCode = intent != null ? intent.getStringExtra("order_code") : "NEW";
        final String safeCode = (orderCode != null && !orderCode.trim().isEmpty()) ? orderCode.trim() : "NEW";
        final String amount = intent != null ? intent.getStringExtra("amount") : "";
        final String customerName = intent != null ? intent.getStringExtra("customer_name") : "QuickPress Customer";
        final String customerArea = intent != null ? intent.getStringExtra("customer_area") : "";
        final String itemCount = intent != null ? intent.getStringExtra("item_count") : "1";
        final String serviceLabel = intent != null ? intent.getStringExtra("service_label") : "Laundry Care";
        final String isExpress = intent != null ? intent.getStringExtra("is_express") : "false";

        final boolean alreadyRingingSame =
            ringPlayer != null && safeCode.equals(activeOrderCode);

        Notification notification = buildUrgentCallNotification(
            safeCode, amount, customerName, customerArea, itemCount, serviceLabel, isExpress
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
            try {
                NotificationManager fallbackNm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                if (fallbackNm != null) {
                    fallbackNm.notify(NOTIFICATION_ID_RING, notification);
                }
            } catch (Exception ignored) {}
        }

        acquireWakeLock();
        if (!alreadyRingingSame) {
            activeOrderCode = safeCode;
            startLoopingAlarmSound();
            startVibration();
        }
        launchPartnerAppDirectly(safeCode);

        handler.removeCallbacks(autoStopRunnable);
        handler.postDelayed(autoStopRunnable, MAX_RING_DURATION_MS);

        return START_NOT_STICKY;
    }

    private Notification buildUrgentCallNotification(
        String orderCode,
        String amount,
        String customerName,
        String customerArea,
        String itemCount,
        String serviceLabel,
        String isExpress
    ) {
        int pendingFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            pendingFlags |= PendingIntent.FLAG_IMMUTABLE;
        }

        Intent viewIntent = new Intent(this, MainActivity.class);
        viewIntent.setAction("com.quickpress.partner.ACTION_VIEW_ORDER");
        viewIntent.putExtra("qp_action", "view_order");
        viewIntent.putExtra("route", "/orders?tab=new");
        viewIntent.putExtra("order_code", orderCode);
        viewIntent.setFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK
            | Intent.FLAG_ACTIVITY_SINGLE_TOP
            | Intent.FLAG_ACTIVITY_CLEAR_TOP
            | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT
        );
        PendingIntent viewPendingIntent = PendingIntent.getActivity(this, 201, viewIntent, pendingFlags);

        Intent acceptIntent = new Intent(this, MainActivity.class);
        acceptIntent.setAction("com.quickpress.partner.ACTION_ACCEPT_ORDER");
        acceptIntent.putExtra("qp_action", "accept_order");
        acceptIntent.putExtra("route", "/orders?tab=new");
        acceptIntent.putExtra("order_code", orderCode);
        acceptIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_NEW_TASK);
        PendingIntent acceptPendingIntent = PendingIntent.getActivity(this, 202, acceptIntent, pendingFlags);

        Intent muteIntent = new Intent(this, PartnerOrderRingService.class);
        muteIntent.setAction(ACTION_STOP_RING);
        PendingIntent mutePendingIntent = PendingIntent.getService(this, 203, muteIntent, pendingFlags);

        String displayCode = (orderCode != null && !orderCode.trim().isEmpty()) ? orderCode.trim() : "NEW";
        String priceText = (amount != null && !amount.trim().isEmpty()) ? ("₹" + amount.trim() + " · ") : "";
        String descText = priceText + itemCount + " Items · Tap to accept";

        return new NotificationCompat.Builder(this, "quickpress_urgent_dispatch_v2")
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle("New Order #" + displayCode)
            .setContentText(descText)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setFullScreenIntent(viewPendingIntent, true)
            .setContentIntent(viewPendingIntent)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setOngoing(true)
            .setAutoCancel(false)
            .addAction(R.mipmap.ic_launcher, "ACCEPT ORDER", acceptPendingIntent)
            .addAction(R.mipmap.ic_launcher, "MUTE", mutePendingIntent)
            .build();
    }

    private void launchPartnerAppDirectly(String orderCode) {
        try {
            Intent appIntent = new Intent(this, MainActivity.class);
            appIntent.setAction("com.quickpress.partner.ACTION_VIEW_ORDER");
            appIntent.putExtra("qp_action", "view_order");
            appIntent.putExtra("route", "/orders?tab=new");
            appIntent.putExtra("order_code", orderCode);
            appIntent.addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK
                | Intent.FLAG_ACTIVITY_SINGLE_TOP
                | Intent.FLAG_ACTIVITY_CLEAR_TOP
                | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT
            );
            startActivity(appIntent);
        } catch (Exception ignored) {
            // Android 10+ background restrictions fallback cleanly to FullScreenIntent notification posted above
        }
    }

    private void acquireWakeLock() {
        try {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                if (wakeLock == null) {
                    wakeLock = pm.newWakeLock(
                        PowerManager.SCREEN_BRIGHT_WAKE_LOCK |
                        PowerManager.ACQUIRE_CAUSES_WAKEUP |
                        PowerManager.ON_AFTER_RELEASE,
                        "quickpress:partner_ring_service"
                    );
                }
                if (!wakeLock.isHeld()) {
                    wakeLock.acquire(45_000L);
                }
            }
        } catch (Exception ignored) {}
    }

    private void startLoopingAlarmSound() {
        try {
            audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
            if (audioManager != null) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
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
            }

            if (ringPlayer != null) {
                try {
                    if (ringPlayer.isPlaying()) ringPlayer.stop();
                    ringPlayer.release();
                } catch (Exception ignored) {}
                ringPlayer = null;
            }

            Uri ringUri = Uri.parse("android.resource://" + getPackageName() + "/" + R.raw.qp_partner_order_ring);
            ringPlayer = new MediaPlayer();
            try {
                ringPlayer.setDataSource(this, ringUri);
            } catch (Exception resErr) {
                Uri fallbackUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
                if (fallbackUri == null) fallbackUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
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

