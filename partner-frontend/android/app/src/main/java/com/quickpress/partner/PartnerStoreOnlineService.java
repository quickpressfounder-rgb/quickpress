package com.quickpress.partner;

import android.app.Notification;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

/**
 * Persistent Zomato-Style "Store Online" Foreground Keepalive Service.
 * Prevents Android OEM battery killers from suspending FCM & Socket listeners while Online.
 */
public class PartnerStoreOnlineService extends Service {
    public static final String ACTION_START_ONLINE = "com.quickpress.partner.ACTION_START_ONLINE";
    public static final String ACTION_STOP_ONLINE = "com.quickpress.partner.ACTION_STOP_ONLINE";
    public static final int NOTIFICATION_ID_ONLINE = 1002;

    public static void start(Context context) {
        try {
            Intent intent = new Intent(context, PartnerStoreOnlineService.class);
            intent.setAction(ACTION_START_ONLINE);
            ContextCompat.startForegroundService(context.getApplicationContext(), intent);
        } catch (Exception ignored) {}
    }

    public static void stop(Context context) {
        try {
            Intent intent = new Intent(context, PartnerStoreOnlineService.class);
            context.stopService(intent);
        } catch (Exception ignored) {}
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP_ONLINE.equals(intent.getAction())) {
            stopForeground(true);
            stopSelf();
            return START_NOT_STICKY;
        }

        int pendingFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            pendingFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pi = PendingIntent.getActivity(this, 102, openIntent, pendingFlags);

        Notification notif = new NotificationCompat.Builder(this, "quickpress_store_status")
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle("Store Online · Listening for Orders")
            .setContentText("Background incoming order ring & alerts are active")
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setContentIntent(pi)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .build();

        try {
            if (Build.VERSION.SDK_INT >= 34) {
                startForeground(
                    NOTIFICATION_ID_ONLINE,
                    notif,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
                );
            } else {
                startForeground(NOTIFICATION_ID_ONLINE, notif);
            }
        } catch (Exception ignored) {}

        return START_STICKY;
    }
}

