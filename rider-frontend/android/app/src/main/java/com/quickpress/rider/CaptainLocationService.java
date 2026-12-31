package com.quickpress.rider;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.IBinder;
import android.os.Looper;
import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;

/**
 * Background Location Foreground Service for QuickPress Captain.
 * Keeps real GPS updates flowing when the app is minimized or screen-locked.
 */
public class CaptainLocationService extends Service implements LocationListener {

    public static final String ACTION_START = "ACTION_START_GPS";
    public static final String ACTION_STOP = "ACTION_STOP_GPS";
    public static final String ACTION_LOCATION_BROADCAST = "com.quickpress.rider.LOCATION_UPDATE";
    public static final String CHANNEL_ID = "qp_captain_location_channel";
    public static final int NOTIFICATION_ID = 9032;

    public static volatile boolean isRunning = false;

    private LocationManager locationManager;

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        locationManager = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
        createChannel();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            stopTracking();
            stopSelf();
            return START_NOT_STICKY;
        }

        try {
            Notification notif = buildNotification();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTIFICATION_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
            } else {
                startForeground(NOTIFICATION_ID, notif);
            }
            isRunning = true;
            startTracking();
        } catch (Throwable t) {
            android.util.Log.e("CaptainLocationService", "Failed to start foreground GPS: " + t.getMessage(), t);
            isRunning = false;
            stopSelf();
        }
        return START_STICKY;
    }

    private void startTracking() {
        if (locationManager == null) return;
        boolean hasFine = checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
        boolean hasCoarse = checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
        if (!hasFine && !hasCoarse) {
            return;
        }
        try {
            locationManager.removeUpdates(this);
            if (locationManager.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
                locationManager.requestLocationUpdates(LocationManager.GPS_PROVIDER, 1000L, 1.5f, this, Looper.getMainLooper());
            }
            if (locationManager.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) {
                locationManager.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, 2500L, 4f, this, Looper.getMainLooper());
            }
        } catch (Throwable ignored) {}
    }

    private void stopTracking() {
        isRunning = false;
        if (locationManager != null) {
            try {
                locationManager.removeUpdates(this);
            } catch (Throwable ignored) {}
        }
    }

    @Override
    public void onLocationChanged(@NonNull Location loc) {
        boolean isMock = false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            isMock = loc.isMock();
        } else {
            isMock = loc.isFromMockProvider();
        }
        Intent bcast = new Intent(ACTION_LOCATION_BROADCAST);
        bcast.setPackage(getPackageName());
        bcast.putExtra("lat", loc.getLatitude());
        bcast.putExtra("lng", loc.getLongitude());
        bcast.putExtra("speed", loc.hasSpeed() ? (double) loc.getSpeed() : -1.0);
        bcast.putExtra("heading", loc.hasBearing() ? (double) loc.getBearing() : -1.0);
        bcast.putExtra("accuracy", loc.hasAccuracy() ? (double) loc.getAccuracy() : -1.0);
        bcast.putExtra("isMock", isMock);
        sendBroadcast(bcast);
    }

    @Override
    public void onStatusChanged(String provider, int status, Bundle extras) {}

    @Override
    public void onProviderEnabled(@NonNull String provider) {}

    @Override
    public void onProviderDisabled(@NonNull String provider) {}

    @Override
    public void onDestroy() {
        stopTracking();
        super.onDestroy();
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null) {
                NotificationChannel ch = new NotificationChannel(
                    CHANNEL_ID,
                    "Captain Live Navigation GPS",
                    NotificationManager.IMPORTANCE_LOW
                );
                ch.setDescription("Active background GPS for real-time ETA and turn-by-turn navigation");
                manager.createNotificationChannel(ch);
            }
        }
    }

    private Notification buildNotification() {
        Intent launchIntent = new Intent(this, MainActivity.class);
        launchIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent pi = PendingIntent.getActivity(this, 0, launchIntent, flags);

        return new NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("QuickPress Captain On Duty")
            .setContentText("Live GPS & route navigation active")
            .setSmallIcon(R.mipmap.ic_launcher)
            .setOngoing(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setContentIntent(pi)
            .build();
    }
}

