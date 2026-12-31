package com.quickpress.rider;

import android.Manifest;
import android.animation.ValueAnimator;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.net.Uri;
import android.os.Bundle;
import android.os.Looper;
import android.speech.tts.TextToSpeech;
import android.view.View;
import android.view.WindowManager;
import android.view.animation.LinearInterpolator;
import android.widget.Button;
import android.widget.TextView;
import androidx.annotation.NonNull;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;
import org.maplibre.android.MapLibre;
import org.maplibre.android.camera.CameraPosition;
import org.maplibre.android.camera.CameraUpdateFactory;
import org.maplibre.android.geometry.LatLng;
import org.maplibre.android.maps.MapLibreMap;
import org.maplibre.android.maps.MapView;
import org.maplibre.android.maps.Style;
import org.maplibre.android.style.expressions.Expression;
import org.maplibre.android.style.layers.LineLayer;
import org.maplibre.android.style.layers.Property;
import org.maplibre.android.style.layers.PropertyFactory;
import org.maplibre.android.style.layers.SymbolLayer;
import org.maplibre.android.style.sources.GeoJsonSource;
import org.maplibre.geojson.Feature;
import org.maplibre.geojson.FeatureCollection;
import org.maplibre.geojson.LineString;
import org.maplibre.geojson.Point;

/**
 * Native 60FPS Blinkit-style Rider Turn-by-Turn Navigation Activity powered 100% by Ola Maps + MapLibre Native SDK.
 * Loads Blinkit vector styling directly from QuickPress's cached Ola backend gateway (`/api/maps/ola/style.json`),
 * fetches 2-wheeler road directions via `/api/maps/route`, and preserves all GPS, voice TTS, and arrival broadcasts.
 */
public class BlinkitNavigationActivity extends AppCompatActivity implements LocationListener {

    public static final String ACTION_NATIVE_NAV_RESULT = "com.quickpress.rider.ACTION_NATIVE_NAV_RESULT";
    public static final String EXTRA_ARRIVED = "arrived";
    public static final String EXTRA_ORDER_NUMBER = "orderNumber";

    private static final String SRC_ROUTE_COMPLETED = "qp-route-completed-src";
    private static final String SRC_ROUTE_ACTIVE = "qp-route-active-src";
    private static final String SRC_DEST = "qp-dest-src";
    private static final String SRC_CAPTAIN = "qp-captain-src";

    private static final String LAYER_ROUTE_COMPLETED = "qp-route-completed-layer";
    private static final String LAYER_ROUTE_CASING = "qp-route-casing-layer";
    private static final String LAYER_ROUTE_ACTIVE = "qp-route-active-layer";
    private static final String LAYER_DEST = "qp-dest-layer";
    private static final String LAYER_CAPTAIN = "qp-captain-layer";

    private static final String IMG_CAPTAIN_PUCK = "qp-captain-puck";
    private static final String IMG_DEST_PIN = "qp-dest-pin";

    private MapView navMapView;
    private MapLibreMap mapLibreMap;
    private Style loadedStyle;
    private GeoJsonSource routeCompletedSource;
    private GeoJsonSource routeActiveSource;
    private GeoJsonSource destSource;
    private GeoJsonSource captainSource;
    private ValueAnimator markerAnimator;

    private TextView turnArrowBadge;
    private TextView turnDistText;
    private TextView rerouteBadgeText;
    private TextView turnInstructionText;
    private TextView thenTurnText;
    private TextView speedNumText;
    private TextView muteVoiceBtn;
    private TextView langToggleBtn;
    private TextView etaBigText;
    private TextView etaMetaText;
    private TextView stopTitleText;
    private TextView stopAddrText;
    private View callTargetBtn;

    private double currentLat;
    private double currentLng;
    private double visualLat;
    private double visualLng;
    private double destLat;
    private double destLng;
    private float currentBearing = 0f;
    private float visualBearing = 0f;
    private int currentSpeedKmh = 0;
    private double lastRouteSplitLat = 0.0;
    private double lastRouteSplitLng = 0.0;
    private String targetName = "Customer";
    private String targetAddress = "";
    private String targetPhone = "";
    private String orderNumber = "";
    private String phaseLabel = "Delivery";
    private String apiBaseUrl = "https://api.withquickpress.com";

    private boolean isCameraLocked = true;
    private boolean isMuted = false;
    private boolean isHindi = true;
    private long lastRerouteAtMs = 0L;
    private long lastSpokenAtMs = 0L;
    private String lastSpokenText = "";

    private final List<GeoPoint> activePolylinePoints = new ArrayList<>();
    private final List<NavStep> navSteps = new ArrayList<>();
    private int routeEtaMinutes = 4;
    private double routeDistanceKm = 1.2;

    private TextToSpeech tts;
    private volatile boolean ttsReady = false;
    private LocationManager locationManager;
    private BroadcastReceiver serviceLocationReceiver;
    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    private static class GeoPoint {
        final double lat;
        final double lng;

        GeoPoint(double lat, double lng) {
            this.lat = lat;
            this.lng = lng;
        }
    }

    private static class NavStep {
        final String instruction;
        final String maneuver;
        final int distanceMeters;
        final GeoPoint point;

        NavStep(String instruction, String maneuver, int distanceMeters, GeoPoint point) {
            this.instruction = instruction;
            this.maneuver = maneuver;
            this.distanceMeters = distanceMeters;
            this.point = point;
        }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        MapLibre.getInstance(this);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        setContentView(R.layout.activity_blinkit_navigation);

        Intent i = getIntent();
        currentLat = i.getDoubleExtra("originLat", 27.8120);
        currentLng = i.getDoubleExtra("originLng", 78.6480);
        visualLat = currentLat;
        visualLng = currentLng;
        destLat = i.getDoubleExtra("destLat", 27.8160);
        destLng = i.getDoubleExtra("destLng", 78.6520);
        targetName = safeStr(i.getStringExtra("targetName"), "Destination");
        targetAddress = safeStr(i.getStringExtra("targetAddress"), "");
        targetPhone = safeStr(i.getStringExtra("targetPhone"), "");
        orderNumber = safeStr(i.getStringExtra("orderNumber"), "");
        phaseLabel = safeStr(i.getStringExtra("phaseLabel"), "Delivery");
        apiBaseUrl = safeStr(i.getStringExtra("apiBaseUrl"), "https://api.withquickpress.com");

        turnArrowBadge = findViewById(R.id.turnArrowBadge);
        turnDistText = findViewById(R.id.turnDistText);
        rerouteBadgeText = findViewById(R.id.rerouteBadgeText);
        turnInstructionText = findViewById(R.id.turnInstructionText);
        thenTurnText = findViewById(R.id.thenTurnText);
        speedNumText = findViewById(R.id.speedNumText);
        muteVoiceBtn = findViewById(R.id.muteVoiceBtn);
        langToggleBtn = findViewById(R.id.langToggleBtn);
        etaBigText = findViewById(R.id.etaBigText);
        etaMetaText = findViewById(R.id.etaMetaText);
        stopTitleText = findViewById(R.id.stopTitleText);
        stopAddrText = findViewById(R.id.stopAddrText);
        callTargetBtn = findViewById(R.id.callTargetBtn);

        View topTurnContainer = findViewById(R.id.topTurnContainer);
        View bottomEtaSheet = findViewById(R.id.bottomEtaSheet);
        ViewCompat.setOnApplyWindowInsetsListener(findViewById(R.id.blinkitNavRoot), (v, insets) -> {
            Insets bars = insets.getInsets(WindowInsetsCompat.Type.systemBars());
            topTurnContainer.setPadding(
                topTurnContainer.getPaddingLeft(),
                Math.max(bars.top + 10, 36),
                topTurnContainer.getPaddingRight(),
                0
            );
            bottomEtaSheet.setPadding(
                bottomEtaSheet.getPaddingLeft(),
                bottomEtaSheet.getPaddingTop(),
                bottomEtaSheet.getPaddingRight(),
                Math.max(bars.bottom + 14, 24)
            );
            return insets;
        });

        String headerTitle = orderNumber.isEmpty()
            ? phaseLabel + " · " + targetName
            : phaseLabel + " · " + targetName + " (#" + orderNumber + ")";
        stopTitleText.setText(headerTitle);
        stopAddrText.setText(targetAddress.isEmpty() ? targetName : targetAddress);

        if (targetPhone.isEmpty()) {
            callTargetBtn.setVisibility(View.GONE);
        } else {
            callTargetBtn.setOnClickListener(v -> {
                String digits = targetPhone.replaceAll("[^0-9+]", "");
                startActivity(new Intent(Intent.ACTION_DIAL, Uri.parse("tel:" + digits)));
            });
        }

        findViewById(R.id.closeNavBtn).setOnClickListener(v -> finish());

        muteVoiceBtn.setOnClickListener(v -> {
            isMuted = !isMuted;
            muteVoiceBtn.setText(isMuted ? "OFF" : "ON");
            muteVoiceBtn.setTextColor(Color.parseColor(isMuted ? "#DC2626" : "#0C831F"));
            if (isMuted && tts != null) tts.stop();
        });

        langToggleBtn.setOnClickListener(v -> {
            isHindi = !isHindi;
            langToggleBtn.setText(isHindi ? "HI" : "EN");
            evaluateNavigationState();
            speakCue(isHindi ? "Hindi voice active" : "English voice active", true);
        });

        findViewById(R.id.recenterCamBtn).setOnClickListener(v -> {
            isCameraLocked = true;
            animateCameraHeadingUp(true);
        });

        Button reachedBtn = findViewById(R.id.reachedBtn);
        reachedBtn.setOnClickListener(v -> {
            Intent resIntent = new Intent(ACTION_NATIVE_NAV_RESULT);
            resIntent.setPackage(getPackageName());
            resIntent.putExtra(EXTRA_ARRIVED, true);
            resIntent.putExtra(EXTRA_ORDER_NUMBER, orderNumber);
            sendBroadcast(resIntent);
            finish();
        });

        initTts();

        navMapView = findViewById(R.id.navMapView);
        navMapView.onCreate(savedInstanceState);
        navMapView.getMapAsync(this::onMapLibreReady);

        startLocationListeners();
    }

    private void initTts() {
        tts = new TextToSpeech(this, status -> {
            ttsReady = (status == TextToSpeech.SUCCESS);
            if (ttsReady && tts != null) {
                try {
                    tts.setLanguage(isHindi ? new Locale("hi", "IN") : new Locale("en", "IN"));
                    tts.setSpeechRate(1.04f);
                } catch (Exception ignored) {}
            }
        });
    }

    private void speakCue(String text, boolean force) {
        if (isMuted || !ttsReady || tts == null || text == null || text.trim().isEmpty()) return;
        long now = System.currentTimeMillis();
        if (!force && text.equals(lastSpokenText) && (now - lastSpokenAtMs) < 7500L) return;
        lastSpokenText = text;
        lastSpokenAtMs = now;
        try {
            tts.setLanguage(isHindi ? new Locale("hi", "IN") : new Locale("en", "IN"));
            tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "blinkit_nav_cue");
        } catch (Exception ignored) {}
    }

    private void onMapLibreReady(@NonNull MapLibreMap map) {
        this.mapLibreMap = map;
        map.getUiSettings().setCompassEnabled(false);
        map.getUiSettings().setAttributionEnabled(false);
        map.getUiSettings().setLogoEnabled(false);

        map.addOnCameraMoveStartedListener(reason -> {
            if (reason == MapLibreMap.OnCameraMoveStartedListener.REASON_API_GESTURE) {
                isCameraLocked = false;
            }
        });

        String cleanBase = apiBaseUrl.endsWith("/")
            ? apiBaseUrl.substring(0, apiBaseUrl.length() - 1)
            : apiBaseUrl;
        String styleUrl = cleanBase + "/api/maps/ola/style.json?theme=day";

        animateCameraHeadingUp(false);

        map.setStyle(new Style.Builder().fromUri(styleUrl), style -> {
            this.loadedStyle = style;
            style.addImage(IMG_CAPTAIN_PUCK, createPuckBitmap());
            style.addImage(IMG_DEST_PIN, createDestinationPinBitmap());

            routeCompletedSource = new GeoJsonSource(SRC_ROUTE_COMPLETED, FeatureCollection.fromFeatures(new Feature[0]));
            routeActiveSource = new GeoJsonSource(SRC_ROUTE_ACTIVE, FeatureCollection.fromFeatures(new Feature[0]));
            destSource = new GeoJsonSource(
                SRC_DEST,
                Feature.fromGeometry(Point.fromLngLat(destLng, destLat))
            );
            Feature captainFeat = Feature.fromGeometry(Point.fromLngLat(currentLng, currentLat));
            captainFeat.addNumberProperty("bearing", currentBearing);
            captainSource = new GeoJsonSource(SRC_CAPTAIN, captainFeat);

            style.addSource(routeCompletedSource);
            style.addSource(routeActiveSource);
            style.addSource(destSource);
            style.addSource(captainSource);

            LineLayer completedLayer = new LineLayer(LAYER_ROUTE_COMPLETED, SRC_ROUTE_COMPLETED)
                .withProperties(
                    PropertyFactory.lineColor(Color.parseColor("#CBD5E1")),
                    PropertyFactory.lineWidth(6f),
                    PropertyFactory.lineCap(Property.LINE_CAP_ROUND),
                    PropertyFactory.lineJoin(Property.LINE_JOIN_ROUND)
                );
            LineLayer casingLayer = new LineLayer(LAYER_ROUTE_CASING, SRC_ROUTE_ACTIVE)
                .withProperties(
                    PropertyFactory.lineColor(Color.WHITE),
                    PropertyFactory.lineWidth(10.5f),
                    PropertyFactory.lineCap(Property.LINE_CAP_ROUND),
                    PropertyFactory.lineJoin(Property.LINE_JOIN_ROUND)
                );
            LineLayer activeLayer = new LineLayer(LAYER_ROUTE_ACTIVE, SRC_ROUTE_ACTIVE)
                .withProperties(
                    PropertyFactory.lineColor(Color.parseColor("#05AC5F")),
                    PropertyFactory.lineWidth(6.5f),
                    PropertyFactory.lineCap(Property.LINE_CAP_ROUND),
                    PropertyFactory.lineJoin(Property.LINE_JOIN_ROUND)
                );
            SymbolLayer destLayer = new SymbolLayer(LAYER_DEST, SRC_DEST)
                .withProperties(
                    PropertyFactory.iconImage(IMG_DEST_PIN),
                    PropertyFactory.iconAnchor(Property.ICON_ANCHOR_BOTTOM),
                    PropertyFactory.iconAllowOverlap(true),
                    PropertyFactory.iconIgnorePlacement(true)
                );
            SymbolLayer captainLayer = new SymbolLayer(LAYER_CAPTAIN, SRC_CAPTAIN)
                .withProperties(
                    PropertyFactory.iconImage(IMG_CAPTAIN_PUCK),
                    PropertyFactory.iconAnchor(Property.ICON_ANCHOR_CENTER),
                    PropertyFactory.iconRotate(Expression.get("bearing")),
                    PropertyFactory.iconRotationAlignment(Property.ICON_ROTATION_ALIGNMENT_MAP),
                    PropertyFactory.iconAllowOverlap(true),
                    PropertyFactory.iconIgnorePlacement(true)
                );

            style.addLayer(completedLayer);
            style.addLayer(casingLayer);
            style.addLayer(activeLayer);
            style.addLayer(destLayer);
            style.addLayer(captainLayer);

            if (activePolylinePoints.size() >= 2) {
                updateProgressivePolylineSplit();
            }
        });

        fetchRouteAsync(currentLat, currentLng, true);
    }

    private void updateCaptainFeature(double lat, double lng, float bearingDeg) {
        if (loadedStyle == null || captainSource == null) return;
        Feature f = Feature.fromGeometry(Point.fromLngLat(lng, lat));
        f.addNumberProperty("bearing", bearingDeg);
        captainSource.setGeoJson(f);
    }

    /** Crisp top-down Blinkit-style QuickPress Scooter puck facing North (0 deg) */
    private Bitmap createPuckBitmap() {
        int size = 128;
        Bitmap bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bmp);
        float c = size / 2f;

        Paint haloPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        haloPaint.setColor(Color.parseColor("#3305AC5F"));
        canvas.drawCircle(c, c, 56f, haloPaint);

        Paint bgPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        bgPaint.setColor(Color.WHITE);
        canvas.drawCircle(c, c, 44f, bgPaint);

        Paint strokePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        strokePaint.setStyle(Paint.Style.STROKE);
        strokePaint.setStrokeWidth(5f);
        strokePaint.setColor(Color.parseColor("#05AC5F"));
        canvas.drawCircle(c, c, 44f, strokePaint);

        Paint lightPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        lightPaint.setColor(Color.parseColor("#E6FEF08A"));
        Path beam = new Path();
        beam.moveTo(c - 10f, c - 26f);
        beam.lineTo(c, c - 44f);
        beam.lineTo(c + 10f, c - 26f);
        beam.close();
        canvas.drawPath(beam, lightPaint);

        Paint tyrePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        tyrePaint.setColor(Color.parseColor("#0F172A"));
        canvas.drawRoundRect(new RectF(c - 6f, c - 36f, c + 6f, c - 18f), 4f, 4f, tyrePaint);

        Paint shieldPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        shieldPaint.setColor(Color.parseColor("#05AC5F"));
        canvas.drawRoundRect(new RectF(c - 16f, c - 20f, c + 16f, c + 2f), 10f, 10f, shieldPaint);

        Paint handlePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        handlePaint.setColor(Color.parseColor("#0C0C0C"));
        handlePaint.setStrokeWidth(6f);
        handlePaint.setStrokeCap(Paint.Cap.ROUND);
        canvas.drawLine(c - 22f, c - 14f, c + 22f, c - 14f, handlePaint);

        Paint helmetPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        helmetPaint.setColor(Color.parseColor("#0C0C0C"));
        canvas.drawCircle(c, c - 4f, 12f, helmetPaint);
        Paint helmetRim = new Paint(Paint.ANTI_ALIAS_FLAG);
        helmetRim.setStyle(Paint.Style.STROKE);
        helmetRim.setStrokeWidth(3f);
        helmetRim.setColor(Color.WHITE);
        canvas.drawCircle(c, c - 4f, 12f, helmetRim);

        Paint boxPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        boxPaint.setColor(Color.parseColor("#048A4C"));
        canvas.drawRoundRect(new RectF(c - 16f, c + 8f, c + 16f, c + 30f), 6f, 6f, boxPaint);
        Paint boxBorder = new Paint(Paint.ANTI_ALIAS_FLAG);
        boxBorder.setStyle(Paint.Style.STROKE);
        boxBorder.setStrokeWidth(3f);
        boxBorder.setColor(Color.WHITE);
        canvas.drawRoundRect(new RectF(c - 16f, c + 8f, c + 16f, c + 30f), 6f, 6f, boxBorder);

        return bmp;
    }

    private Bitmap createDestinationPinBitmap() {
        int w = 96;
        int h = 112;
        Bitmap bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bmp);
        float cx = w / 2f;

        Paint shadow = new Paint(Paint.ANTI_ALIAS_FLAG);
        shadow.setColor(Color.parseColor("#33000000"));
        canvas.drawOval(new RectF(cx - 16f, h - 14f, cx + 16f, h - 4f), shadow);

        Paint pinPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        pinPaint.setColor(Color.parseColor("#0C0C0C"));
        canvas.drawCircle(cx, 40f, 30f, pinPaint);

        Path tip = new Path();
        tip.moveTo(cx - 18f, 58f);
        tip.lineTo(cx, h - 10f);
        tip.lineTo(cx + 18f, 58f);
        tip.close();
        canvas.drawPath(tip, pinPaint);

        Paint ring = new Paint(Paint.ANTI_ALIAS_FLAG);
        ring.setColor(Color.WHITE);
        canvas.drawCircle(cx, 40f, 14f, ring);

        Paint core = new Paint(Paint.ANTI_ALIAS_FLAG);
        core.setColor(Color.parseColor("#05AC5F"));
        canvas.drawCircle(cx, 40f, 7f, core);

        return bmp;
    }

    private double computeTargetNavZoom() {
        double remM = haversineMeters(visualLat, visualLng, destLat, destLng);
        if (remM <= 110.0) return 18.2;
        if (currentSpeedKmh > 35) return 17.0;
        return 17.5;
    }

    private void syncCameraInstant(double lat, double lng, float bearingDeg) {
        if (mapLibreMap == null) return;
        CameraPosition camPos = new CameraPosition.Builder()
            .target(new LatLng(lat, lng))
            .zoom(computeTargetNavZoom())
            .tilt(48.0)
            .bearing(bearingDeg)
            .padding(0.0, 260.0, 0.0, 440.0)
            .build();
        mapLibreMap.moveCamera(CameraUpdateFactory.newCameraPosition(camPos));
    }

    private void animateCameraHeadingUp(boolean smooth) {
        if (mapLibreMap == null) return;
        if (!smooth) {
            syncCameraInstant(visualLat, visualLng, visualBearing);
            return;
        }
        CameraPosition camPos = new CameraPosition.Builder()
            .target(new LatLng(visualLat, visualLng))
            .zoom(computeTargetNavZoom())
            .tilt(48.0)
            .bearing(visualBearing)
            .padding(0.0, 260.0, 0.0, 440.0)
            .build();
        mapLibreMap.animateCamera(CameraUpdateFactory.newCameraPosition(camPos), 450);
    }

    private void startLocationListeners() {
        locationManager = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
        if (locationManager != null) {
            boolean hasFine = checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
            boolean hasCoarse = checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
            if (hasFine || hasCoarse) {
                try {
                    if (locationManager.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
                        locationManager.requestLocationUpdates(LocationManager.GPS_PROVIDER, 500L, 0f, this, Looper.getMainLooper());
                    }
                    if (locationManager.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) {
                        locationManager.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, 1500L, 2f, this, Looper.getMainLooper());
                    }
                } catch (Throwable ignored) {}
            }
        }

        serviceLocationReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                if (intent == null) return;
                double lat = intent.getDoubleExtra("lat", 0.0);
                double lng = intent.getDoubleExtra("lng", 0.0);
                double spd = intent.getDoubleExtra("speed", -1.0);
                double brg = intent.getDoubleExtra("heading", -1.0);
                if (lat != 0.0 && lng != 0.0) {
                    onNewCoordinates(lat, lng, (float) spd, (float) brg);
                }
            }
        };
        try {
            ContextCompat.registerReceiver(
                this,
                serviceLocationReceiver,
                new IntentFilter(CaptainLocationService.ACTION_LOCATION_BROADCAST),
                ContextCompat.RECEIVER_NOT_EXPORTED
            );
        } catch (Exception ignored) {}
    }

    @Override
    public void onLocationChanged(@NonNull Location loc) {
        onNewCoordinates(
            loc.getLatitude(),
            loc.getLongitude(),
            loc.hasSpeed() ? loc.getSpeed() : -1f,
            loc.hasBearing() ? loc.getBearing() : -1f
        );
    }

    private static float lerpAngle(float fromDeg, float toDeg, float t) {
        float diff = (((toDeg - fromDeg) % 360f) + 540f) % 360f - 180f;
        return (fromDeg + diff * t + 360f) % 360f;
    }

    private static class SnapProjection {
        final GeoPoint point;
        final int segIdx;
        final double distMeters;

        SnapProjection(GeoPoint point, int segIdx, double distMeters) {
            this.point = point;
            this.segIdx = segIdx;
            this.distMeters = distMeters;
        }
    }

    private SnapProjection snapPointToPolyline(double lat, double lng) {
        if (activePolylinePoints.size() < 2) {
            return new SnapProjection(new GeoPoint(lat, lng), 0, 9999.0);
        }
        double cosLat = Math.cos(Math.toRadians(lat));
        double px = lng * 111320.0 * cosLat;
        double py = lat * 110540.0;
        int bestSeg = 0;
        double bestDist = Double.MAX_VALUE;
        GeoPoint bestSnap = activePolylinePoints.get(0);

        for (int i = 0; i < activePolylinePoints.size() - 1; i++) {
            GeoPoint a = activePolylinePoints.get(i);
            GeoPoint b = activePolylinePoints.get(i + 1);
            double ax = a.lng * 111320.0 * cosLat;
            double ay = a.lat * 110540.0;
            double bx = b.lng * 111320.0 * cosLat;
            double by = b.lat * 110540.0;
            double dx = bx - ax;
            double dy = by - ay;
            double lenSq = dx * dx + dy * dy;
            double t = lenSq == 0.0 ? 0.0 : Math.max(0.0, Math.min(1.0, ((px - ax) * dx + (py - ay) * dy) / lenSq));
            double dist = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
            if (dist < bestDist) {
                bestDist = dist;
                bestSeg = i;
                bestSnap = new GeoPoint(
                    a.lat + (b.lat - a.lat) * t,
                    a.lng + (b.lng - a.lng) * t
                );
            }
        }
        return new SnapProjection(bestSnap, bestSeg, bestDist);
    }

    private List<GeoPoint> buildCurveWalk(GeoPoint fromPt, GeoPoint toPt) {
        List<GeoPoint> walk = new ArrayList<>();
        walk.add(fromPt);
        if (activePolylinePoints.size() >= 2) {
            SnapProjection a = snapPointToPolyline(fromPt.lat, fromPt.lng);
            SnapProjection b = snapPointToPolyline(toPt.lat, toPt.lng);
            if (a.distMeters <= 38.0 && b.distMeters <= 38.0 && b.segIdx > a.segIdx) {
                for (int i = a.segIdx + 1; i <= b.segIdx; i++) {
                    GeoPoint v = activePolylinePoints.get(i);
                    GeoPoint prev = walk.get(walk.size() - 1);
                    if (haversineMeters(prev.lat, prev.lng, v.lat, v.lng) > 1.0) {
                        walk.add(v);
                    }
                }
            }
        }
        GeoPoint last = walk.get(walk.size() - 1);
        if (haversineMeters(last.lat, last.lng, toPt.lat, toPt.lng) > 0.25) {
            walk.add(toPt);
        }
        return walk;
    }

    private void onNewCoordinates(double newLat, double newLng, float speedMps, float gpsBearing) {
        double rawMovedM = haversineMeters(currentLat, currentLng, newLat, newLng);
        if (rawMovedM < 1.2 && speedMps < 0.4f) {
            return;
        }

        int kmh = speedMps >= 0f ? Math.round(speedMps * 3.6f) : 0;
        currentSpeedKmh = kmh;
        speedNumText.setText(String.valueOf(kmh));

        if (kmh >= 2 || rawMovedM >= 2.5) {
            float candidateBearing = gpsBearing >= 0f
                ? gpsBearing
                : computeBearing(currentLat, currentLng, newLat, newLng);
            currentBearing = lerpAngle(currentBearing, candidateBearing, 0.38f);
        }
        currentLat = newLat;
        currentLng = newLng;

        SnapProjection snap = snapPointToPolyline(newLat, newLng);
        GeoPoint targetPt = (snap.distMeters <= 32.0) ? snap.point : new GeoPoint(newLat, newLng);
        final float goalBearing = currentBearing;

        final double startLat = visualLat != 0.0 ? visualLat : currentLat;
        final double startLng = visualLng != 0.0 ? visualLng : currentLng;
        final float startBearing = visualBearing;
        final List<GeoPoint> walk = buildCurveWalk(new GeoPoint(startLat, startLng), targetPt);
        final int wCount = walk.size();
        final double[] cumDist = new double[wCount];
        double totalDist = 0.0;
        for (int idx = 1; idx < wCount; idx++) {
            GeoPoint p0 = walk.get(idx - 1);
            GeoPoint p1 = walk.get(idx);
            totalDist += haversineMeters(p0.lat, p0.lng, p1.lat, p1.lng);
            cumDist[idx] = totalDist;
        }
        final double finalTotalDist = totalDist;

        if (captainSource != null) {
            if (markerAnimator != null) markerAnimator.cancel();
            markerAnimator = ValueAnimator.ofFloat(0f, 1f);
            markerAnimator.setDuration(880L);
            markerAnimator.setInterpolator(new LinearInterpolator());
            markerAnimator.addUpdateListener(anim -> {
                float rawT = (float) anim.getAnimatedValue();
                float ease = (float) ((1.0 - Math.cos(Math.PI * rawT)) * 0.5);

                double interpLat = targetPt.lat;
                double interpLng = targetPt.lng;
                float segBearing = goalBearing;

                if (wCount >= 2 && finalTotalDist > 0.05) {
                    double targetDist = finalTotalDist * ease;
                    for (int k = 0; k < wCount - 1; k++) {
                        double d0 = cumDist[k];
                        double d1 = cumDist[k + 1];
                        if (targetDist <= d1 || k == wCount - 2) {
                            GeoPoint a = walk.get(k);
                            GeoPoint b = walk.get(k + 1);
                            double span = d1 - d0;
                            double localT = span > 0.01 ? Math.max(0.0, Math.min(1.0, (targetDist - d0) / span)) : 0.0;
                            interpLat = a.lat + (b.lat - a.lat) * localT;
                            interpLng = a.lng + (b.lng - a.lng) * localT;
                            if (wCount > 2) {
                                float tangent = computeBearing(a.lat, a.lng, b.lat, b.lng);
                                segBearing = lerpAngle(goalBearing, tangent, 0.5f);
                            }
                            break;
                        }
                    }
                }

                float interpBrg = lerpAngle(startBearing, segBearing, ease);
                visualLat = interpLat;
                visualLng = interpLng;
                visualBearing = interpBrg;
                updateCaptainFeature(interpLat, interpLng, interpBrg);

                // Synchronized zero-conflict 60FPS Choreographer camera lockstep
                if (isCameraLocked) {
                    syncCameraInstant(interpLat, interpLng, interpBrg);
                }
            });
            markerAnimator.start();
        } else if (isCameraLocked) {
            visualLat = targetPt.lat;
            visualLng = targetPt.lng;
            visualBearing = goalBearing;
            syncCameraInstant(visualLat, visualLng, visualBearing);
        }

        evaluateNavigationState();
        if (haversineMeters(lastRouteSplitLat, lastRouteSplitLng, currentLat, currentLng) >= 2.0) {
            lastRouteSplitLat = currentLat;
            lastRouteSplitLng = currentLng;
            updateProgressivePolylineSplit();
        }
        checkOffRouteReroute();
    }

    private void checkOffRouteReroute() {
        if (activePolylinePoints.size() < 2) return;
        double remM = haversineMeters(currentLat, currentLng, destLat, destLng);
        if (remM <= 40.0) return;
        double distFromLine = minDistToPolylineMeters(currentLat, currentLng, activePolylinePoints);
        long now = System.currentTimeMillis();
        if (distFromLine > 40.0 && (now - lastRerouteAtMs) > 10000L) {
            lastRerouteAtMs = now;
            rerouteBadgeText.setVisibility(View.VISIBLE);
            speakCue(isHindi ? "Naya route nikala ja raha hai" : "Recalculating route", true);
            fetchRouteAsync(currentLat, currentLng, false);
        }
    }

    private void fetchRouteAsync(double originLat, double originLng, boolean initial) {
        executor.execute(() -> {
            List<GeoPoint> pts = new ArrayList<>();
            List<NavStep> parsedSteps = new ArrayList<>();
            int eta = 1;
            double distKm = haversineMeters(originLat, originLng, destLat, destLng) / 1000.0;

            try {
                String cleanBase = apiBaseUrl.endsWith("/") ? apiBaseUrl.substring(0, apiBaseUrl.length() - 1) : apiBaseUrl;
                URL url = new URL(cleanBase + "/api/maps/route");
                HttpURLConnection conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod("POST");
                conn.setRequestProperty("Content-Type", "application/json");
                conn.setConnectTimeout(6000);
                conn.setReadTimeout(6000);
                conn.setDoOutput(true);

                JSONObject payload = new JSONObject();
                payload.put("origin", new JSONObject().put("latitude", originLat).put("longitude", originLng));
                payload.put("destination", new JSONObject().put("latitude", destLat).put("longitude", destLng));
                payload.put("travelMode", "TWO_WHEELER");

                try (OutputStream os = conn.getOutputStream()) {
                    os.write(payload.toString().getBytes(StandardCharsets.UTF_8));
                }

                if (conn.getResponseCode() >= 200 && conn.getResponseCode() < 300) {
                    BufferedReader br = new BufferedReader(new InputStreamReader(conn.getInputStream()));
                    StringBuilder sb = new StringBuilder();
                    String line;
                    while ((line = br.readLine()) != null) sb.append(line);
                    JSONObject json = new JSONObject(sb.toString());
                    String poly = json.optString("polyline", "");
                    if (!poly.isEmpty()) {
                        pts = decodePolyline(poly);
                        distKm = json.optDouble("distanceKm", distKm);
                        eta = Math.max(1, json.optInt("etaMinutes", 1));
                        JSONArray arr = json.optJSONArray("steps");
                        if (arr != null && !pts.isEmpty()) {
                            for (int idx = 0; idx < arr.length(); idx++) {
                                JSONObject st = arr.getJSONObject(idx);
                                int pIdx = Math.min(pts.size() - 1, Math.round(((float) idx / Math.max(1, arr.length())) * pts.size()));
                                parsedSteps.add(new NavStep(
                                    st.optString("instruction", "Continue straight"),
                                    st.optString("maneuver", "straight"),
                                    st.optInt("distanceMeters", 100),
                                    pts.get(pIdx)
                                ));
                            }
                        }
                    }
                }
                conn.disconnect();
            } catch (Exception ignored) {}

            // Strictly Ola Maps Routes v1 via /api/maps/route (two-wheeler mode)
            final List<GeoPoint> finalPts = pts;
            final List<NavStep> finalSteps = parsedSteps;
            final int finalEta = Math.max(1, (int) Math.round(pts.size() >= 2 ? eta : (distKm / 24.0) * 60.0));
            final double finalDistKm = Math.max(0.05, distKm);

            runOnUiThread(() -> {
                if (finalPts.size() >= 2) {
                    activePolylinePoints.clear();
                    activePolylinePoints.addAll(finalPts);
                    navSteps.clear();
                    navSteps.addAll(finalSteps);
                    routeEtaMinutes = finalEta;
                    routeDistanceKm = finalDistKm;
                    rerouteBadgeText.setVisibility(View.GONE);
                    updateProgressivePolylineSplit();
                } else {
                    rerouteBadgeText.setText("ROUTE SYNC RETRY");
                    rerouteBadgeText.setVisibility(View.VISIBLE);
                }
                evaluateNavigationState();
                if (initial) {
                    String cue = isHindi
                        ? targetName + " ki taraf chalein. " + finalEta + " minute."
                        : "Head towards " + targetName + ". " + finalEta + " minutes.";
                    speakCue(cue, true);
                }
            });
        });
    }

    private void setLineSource(GeoJsonSource source, List<GeoPoint> pts) {
        if (source == null || loadedStyle == null) return;
        if (pts == null || pts.size() < 2) {
            source.setGeoJson(FeatureCollection.fromFeatures(new Feature[0]));
            return;
        }
        List<Point> geoPts = new ArrayList<>(pts.size());
        for (GeoPoint p : pts) {
            geoPts.add(Point.fromLngLat(p.lng, p.lat));
        }
        source.setGeoJson(Feature.fromGeometry(LineString.fromLngLats(geoPts)));
    }

    private void updateProgressivePolylineSplit() {
        if (loadedStyle == null || activePolylinePoints.size() < 2 || routeActiveSource == null) {
            return;
        }
        double cosLat = Math.cos(Math.toRadians(currentLat));
        double px = currentLng * 111320.0 * cosLat;
        double py = currentLat * 110540.0;
        int bestSeg = 0;
        double bestDist = Double.MAX_VALUE;
        GeoPoint bestSnap = activePolylinePoints.get(0);

        for (int i = 0; i < activePolylinePoints.size() - 1; i++) {
            GeoPoint a = activePolylinePoints.get(i);
            GeoPoint b = activePolylinePoints.get(i + 1);
            double ax = a.lng * 111320.0 * cosLat;
            double ay = a.lat * 110540.0;
            double bx = b.lng * 111320.0 * cosLat;
            double by = b.lat * 110540.0;
            double dx = bx - ax;
            double dy = by - ay;
            double lenSq = dx * dx + dy * dy;
            double t = lenSq == 0.0 ? 0.0 : Math.max(0.0, Math.min(1.0, ((px - ax) * dx + (py - ay) * dy) / lenSq));
            double dist = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
            if (dist < bestDist) {
                bestDist = dist;
                bestSeg = i;
                bestSnap = new GeoPoint(
                    a.lat + (b.lat - a.lat) * t,
                    a.lng + (b.lng - a.lng) * t
                );
            }
        }

        if (bestDist <= 40.0) {
            List<GeoPoint> completed = new ArrayList<>(activePolylinePoints.subList(0, bestSeg + 1));
            completed.add(bestSnap);
            List<GeoPoint> remaining = new ArrayList<>();
            remaining.add(bestSnap);
            remaining.addAll(activePolylinePoints.subList(bestSeg + 1, activePolylinePoints.size()));

            setLineSource(routeCompletedSource, completed.size() >= 2 ? completed : null);
            setLineSource(routeActiveSource, remaining.size() >= 2 ? remaining : activePolylinePoints);
        } else {
            setLineSource(routeCompletedSource, null);
            setLineSource(routeActiveSource, activePolylinePoints);
        }
    }

    private void evaluateNavigationState() {
        double remM = haversineMeters(currentLat, currentLng, destLat, destLng);
        double remKm = Math.max(0.0, Math.round((remM / 1000.0) * 10.0) / 10.0);
        int etaMins = remM <= 35.0
            ? 0
            : Math.max(1, (int) Math.round(routeDistanceKm > 0 ? routeEtaMinutes * Math.min(1.1, remKm / routeDistanceKm) : (remKm / 24.0) * 60.0));

        if (etaMins == 0) {
            etaBigText.setText("Arrived");
            etaMetaText.setText("(0.0 km) · Now");
            turnDistText.setText("0 m");
            turnArrowBadge.setText("✓");
            turnInstructionText.setText(isHindi ? targetName + " par pahunch gaye" : "Arrived at " + targetName);
            thenTurnText.setText("Tap Reached Location below");
            speakCue(isHindi ? "Aap location par pahunch gaye hain" : "You have arrived", false);
            return;
        }

        String arrClock = new SimpleDateFormat("HH:mm", Locale.getDefault()).format(new Date(System.currentTimeMillis() + etaMins * 60000L));
        etaBigText.setText(etaMins + " min");
        etaMetaText.setText(String.format(Locale.US, "(%.1f km) · %s", Math.max(0.1, remKm), arrClock));

        NavStep nextStep = null;
        NavStep followingStep = null;
        double minStepDist = Double.MAX_VALUE;
        for (int idx = 0; idx < navSteps.size(); idx++) {
            NavStep s = navSteps.get(idx);
            double d = haversineMeters(currentLat, currentLng, s.point.lat, s.point.lng);
            if (d > 18.0 && d < minStepDist) {
                minStepDist = d;
                nextStep = s;
                followingStep = (idx + 1 < navSteps.size()) ? navSteps.get(idx + 1) : null;
            }
        }

        if (nextStep != null && minStepDist <= 500.0) {
            int dm = (int) Math.round(minStepDist);
            turnDistText.setText(dm > 1000 ? String.format(Locale.US, "%.1f km", dm / 1000.0) : dm + " m");
            String manLow = nextStep.maneuver.toLowerCase(Locale.US);
            if (manLow.contains("left")) {
                turnArrowBadge.setText("↰");
                turnInstructionText.setText(isHindi ? dm + " meter baad baayen mudein" : nextStep.instruction);
            } else if (manLow.contains("right")) {
                turnArrowBadge.setText("↱");
                turnInstructionText.setText(isHindi ? dm + " meter baad daayen mudein" : nextStep.instruction);
            } else if (manLow.contains("uturn")) {
                turnArrowBadge.setText("↶");
                turnInstructionText.setText(isHindi ? "U-turn lein" : nextStep.instruction);
            } else {
                turnArrowBadge.setText("↑");
                turnInstructionText.setText(nextStep.instruction);
            }
            if (dm <= 60 || (dm >= 180 && dm <= 220)) {
                speakCue(turnInstructionText.getText().toString(), false);
            }
            thenTurnText.setText(followingStep != null ? followingStep.instruction : targetAddress);
        } else {
            int dm = (int) Math.round(remM);
            turnDistText.setText(dm > 1000 ? String.format(Locale.US, "%.1f km", remKm) : dm + " m");
            turnArrowBadge.setText("↑");
            turnInstructionText.setText(isHindi ? targetName + " ki taraf seedhe chalein" : "Head towards " + targetName);
            thenTurnText.setText(targetAddress.isEmpty() ? targetName : targetAddress);
        }
    }

    private static double haversineMeters(double lat1, double lon1, double lat2, double lon2) {
        double r = 6371000.0;
        double dLat = Math.toRadians(lat2 - lat1);
        double dLon = Math.toRadians(lon2 - lon1);
        double a = Math.sin(dLat / 2) * Math.sin(dLat / 2)
            + Math.cos(Math.toRadians(lat1)) * Math.cos(Math.toRadians(lat2))
            * Math.sin(dLon / 2) * Math.sin(dLon / 2);
        return 2 * r * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    }

    private static float computeBearing(double lat1, double lon1, double lat2, double lon2) {
        double dLon = Math.toRadians(lon2 - lon1);
        double y = Math.sin(dLon) * Math.cos(Math.toRadians(lat2));
        double x = Math.cos(Math.toRadians(lat1)) * Math.sin(Math.toRadians(lat2))
            - Math.sin(Math.toRadians(lat1)) * Math.cos(Math.toRadians(lat2)) * Math.cos(dLon);
        return (float) ((Math.toDegrees(Math.atan2(y, x)) + 360.0) % 360.0);
    }

    private static double minDistToPolylineMeters(double lat, double lng, List<GeoPoint> poly) {
        double cosLat = Math.cos(Math.toRadians(lat));
        double px = lng * 111320.0 * cosLat;
        double py = lat * 110540.0;
        double minDist = Double.MAX_VALUE;
        for (int i = 0; i < poly.size() - 1; i++) {
            GeoPoint a = poly.get(i);
            GeoPoint b = poly.get(i + 1);
            double ax = a.lng * 111320.0 * cosLat;
            double ay = a.lat * 110540.0;
            double bx = b.lng * 111320.0 * cosLat;
            double by = b.lat * 110540.0;
            double dx = bx - ax;
            double dy = by - ay;
            double lenSq = dx * dx + dy * dy;
            double t = lenSq == 0.0 ? 0.0 : Math.max(0.0, Math.min(1.0, ((px - ax) * dx + (py - ay) * dy) / lenSq));
            double dist = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
            if (dist < minDist) minDist = dist;
        }
        return minDist;
    }

    private static List<GeoPoint> decodePolyline(String encoded) {
        List<GeoPoint> poly = new ArrayList<>();
        int index = 0;
        int len = encoded.length();
        int lat = 0;
        int lng = 0;
        while (index < len) {
            int b;
            int shift = 0;
            int result = 0;
            do {
                b = encoded.charAt(index++) - 63;
                result |= (b & 0x1f) << shift;
                shift += 5;
            } while (b >= 0x20 && index < len);
            lat += ((result & 1) != 0 ? ~(result >> 1) : (result >> 1));

            shift = 0;
            result = 0;
            do {
                b = encoded.charAt(index++) - 63;
                result |= (b & 0x1f) << shift;
                shift += 5;
            } while (b >= 0x20 && index < len);
            lng += ((result & 1) != 0 ? ~(result >> 1) : (result >> 1));

            poly.add(new GeoPoint(lat / 1E5, lng / 1E5));
        }
        return poly;
    }

    private static String safeStr(String s, String def) {
        return (s != null && !s.trim().isEmpty()) ? s : def;
    }

    @Override
    protected void onStart() {
        super.onStart();
        if (navMapView != null) navMapView.onStart();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (navMapView != null) navMapView.onResume();
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (navMapView != null) navMapView.onPause();
    }

    @Override
    protected void onStop() {
        super.onStop();
        if (navMapView != null) navMapView.onStop();
    }

    @Override
    protected void onSaveInstanceState(@NonNull Bundle outState) {
        super.onSaveInstanceState(outState);
        if (navMapView != null) navMapView.onSaveInstanceState(outState);
    }

    @Override
    public void onLowMemory() {
        super.onLowMemory();
        if (navMapView != null) navMapView.onLowMemory();
    }

    @Override
    protected void onDestroy() {
        if (markerAnimator != null) {
            markerAnimator.cancel();
            markerAnimator = null;
        }
        if (locationManager != null) {
            try {
                locationManager.removeUpdates(this);
            } catch (Throwable ignored) {}
        }
        if (serviceLocationReceiver != null) {
            try {
                unregisterReceiver(serviceLocationReceiver);
            } catch (Exception ignored) {}
            serviceLocationReceiver = null;
        }
        if (tts != null) {
            try {
                tts.stop();
                tts.shutdown();
            } catch (Exception ignored) {}
        }
        if (navMapView != null) {
            navMapView.onDestroy();
        }
        executor.shutdownNow();
        super.onDestroy();
    }
}
