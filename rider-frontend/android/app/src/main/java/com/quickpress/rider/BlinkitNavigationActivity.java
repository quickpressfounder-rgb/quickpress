package com.quickpress.rider;

import android.animation.ValueAnimator;
import android.Manifest;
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
import android.view.animation.DecelerateInterpolator;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Looper;
import android.speech.tts.TextToSpeech;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.TextView;
import androidx.annotation.NonNull;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import com.google.android.gms.maps.CameraUpdateFactory;
import com.google.android.gms.maps.GoogleMap;
import com.google.android.gms.maps.OnMapReadyCallback;
import com.google.android.gms.maps.SupportMapFragment;
import com.google.android.gms.maps.model.BitmapDescriptor;
import com.google.android.gms.maps.model.BitmapDescriptorFactory;
import com.google.android.gms.maps.model.CameraPosition;
import com.google.android.gms.maps.model.JointType;
import com.google.android.gms.maps.model.LatLng;
import com.google.android.gms.maps.model.LatLngBounds;
import com.google.android.gms.maps.model.MapStyleOptions;
import com.google.android.gms.maps.model.Marker;
import com.google.android.gms.maps.model.MarkerOptions;
import com.google.android.gms.maps.model.Polyline;
import com.google.android.gms.maps.model.PolylineOptions;
import com.google.android.gms.maps.model.RoundCap;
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

/**
 * Blinkit-Style 60FPS Native Android Turn-by-Turn Navigation Activity.
 * - Full-bleed Google Maps Android SDK with Blinkit custom MapStyle, 3D tilt (48 deg) + Heading-Up camera
 * - Custom top-down QuickPress Emerald Scooter puck with smooth ValueAnimator interpolation
 * - Deep Green (#0C831F) turn banner + "Then" secondary pill
 * - Native Android TextToSpeech (Hindi/English)
 * - Strictly Google Routes v2 via /api/maps/route with automatic off-route (>40m) recalculation
 * - White bottom ETA sheet with "Reached Location" return to QuickPress OTP screen
 */
public class BlinkitNavigationActivity extends AppCompatActivity implements OnMapReadyCallback, LocationListener {

    public static final String ACTION_NATIVE_NAV_RESULT = "com.quickpress.rider.NATIVE_NAV_RESULT";
    public static final String EXTRA_ARRIVED = "arrived";
    public static final String EXTRA_ORDER_NUMBER = "orderNumber";

    private GoogleMap gMap;
    private Marker captainMarker;
    private Marker destMarker;
    private Polyline routeCompletedPolyline;
    private Polyline routeCasingPolyline;
    private Polyline routeMainPolyline;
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
    private TextView callTargetBtn;

    private double currentLat;
    private double currentLng;
    private double destLat;
    private double destLng;
    private float currentBearing = 0f;
    private String targetName = "Destination";
    private String targetAddress = "";
    private String targetPhone = "";
    private String orderNumber = "";
    private String phaseLabel = "Trip";
    private String apiBaseUrl = "https://api.withquickpress.com";

    private boolean isMuted = false;
    private boolean isHindi = true;
    private boolean isCameraLocked = true;
    private long lastRerouteAtMs = 0L;
    private long lastSpokenAtMs = 0L;
    private String lastSpokenText = "";

    private final List<LatLng> activePolylinePoints = new ArrayList<>();
    private final List<NavStep> navSteps = new ArrayList<>();
    private int routeEtaMinutes = 4;
    private double routeDistanceKm = 1.2;

    private TextToSpeech tts;
    private volatile boolean ttsReady = false;
    private LocationManager locationManager;
    private BroadcastReceiver serviceLocationReceiver;
    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    private static class NavStep {
        final String instruction;
        final String maneuver;
        final int distanceMeters;
        LatLng point;

        NavStep(String instruction, String maneuver, int distanceMeters, LatLng point) {
            this.instruction = instruction;
            this.maneuver = maneuver;
            this.distanceMeters = distanceMeters;
            this.point = point;
        }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        setContentView(R.layout.activity_blinkit_navigation);

        Intent i = getIntent();
        currentLat = i.getDoubleExtra("originLat", 27.8120);
        currentLng = i.getDoubleExtra("originLng", 78.6480);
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
        SupportMapFragment mapFragment = (SupportMapFragment) getSupportFragmentManager().findFragmentById(R.id.navMapFragment);
        if (mapFragment != null) {
            mapFragment.getMapAsync(this);
        }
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

    @Override
    public void onMapReady(@NonNull GoogleMap googleMap) {
        this.gMap = googleMap;
        try {
            googleMap.setMapStyle(MapStyleOptions.loadRawResourceStyle(this, R.raw.map_style_blinkit));
        } catch (Exception ignored) {}
        googleMap.setTrafficEnabled(true);
        googleMap.getUiSettings().setCompassEnabled(false);
        googleMap.getUiSettings().setMyLocationButtonEnabled(false);
        googleMap.getUiSettings().setMapToolbarEnabled(false);

        googleMap.setOnCameraMoveStartedListener(reason -> {
            if (reason == GoogleMap.OnCameraMoveStartedListener.REASON_GESTURE) {
                isCameraLocked = false;
            }
        });

        LatLng captainPos = new LatLng(currentLat, currentLng);
        LatLng destPos = new LatLng(destLat, destLng);

        captainMarker = googleMap.addMarker(new MarkerOptions()
            .position(captainPos)
            .anchor(0.5f, 0.5f)
            .flat(true)
            .rotation(currentBearing)
            .zIndex(100f)
            .icon(createPuckBitmap()));

        destMarker = googleMap.addMarker(new MarkerOptions()
            .position(destPos)
            .anchor(0.5f, 1.0f)
            .title(targetName)
            .zIndex(90f)
            .icon(createDestinationPinBitmap()));

        animateCameraHeadingUp(false);
        fetchRouteAsync(currentLat, currentLng, true);
    }

    /** Crisp top-down Blinkit-style QuickPress Scooter puck facing North (0 deg) */
    private BitmapDescriptor createPuckBitmap() {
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

        // Headlight cone pointing North
        Paint lightPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        lightPaint.setColor(Color.parseColor("#E6FEF08A"));
        Path beam = new Path();
        beam.moveTo(c - 10f, c - 26f);
        beam.lineTo(c, c - 44f);
        beam.lineTo(c + 10f, c - 26f);
        beam.close();
        canvas.drawPath(beam, lightPaint);

        // Front tyre
        Paint tyrePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        tyrePaint.setColor(Color.parseColor("#0F172A"));
        canvas.drawRoundRect(new RectF(c - 6f, c - 36f, c + 6f, c - 18f), 4f, 4f, tyrePaint);

        // Scooter front shield
        Paint shieldPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        shieldPaint.setColor(Color.parseColor("#05AC5F"));
        canvas.drawRoundRect(new RectF(c - 16f, c - 20f, c + 16f, c + 2f), 10f, 10f, shieldPaint);

        // Handlebar
        Paint handlePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        handlePaint.setColor(Color.parseColor("#0C0C0C"));
        handlePaint.setStrokeWidth(6f);
        handlePaint.setStrokeCap(Paint.Cap.ROUND);
        canvas.drawLine(c - 22f, c - 14f, c + 22f, c - 14f, handlePaint);

        // Captain Helmet
        Paint helmetPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        helmetPaint.setColor(Color.parseColor("#0C0C0C"));
        canvas.drawCircle(c, c - 4f, 12f, helmetPaint);
        Paint helmetRim = new Paint(Paint.ANTI_ALIAS_FLAG);
        helmetRim.setStyle(Paint.Style.STROKE);
        helmetRim.setStrokeWidth(3f);
        helmetRim.setColor(Color.WHITE);
        canvas.drawCircle(c, c - 4f, 12f, helmetRim);

        // Emerald Delivery Box on rear rack
        Paint boxPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        boxPaint.setColor(Color.parseColor("#048A4C"));
        canvas.drawRoundRect(new RectF(c - 16f, c + 8f, c + 16f, c + 30f), 6f, 6f, boxPaint);
        Paint boxBorder = new Paint(Paint.ANTI_ALIAS_FLAG);
        boxBorder.setStyle(Paint.Style.STROKE);
        boxBorder.setStrokeWidth(3f);
        boxBorder.setColor(Color.WHITE);
        canvas.drawRoundRect(new RectF(c - 16f, c + 8f, c + 16f, c + 30f), 6f, 6f, boxBorder);

        return BitmapDescriptorFactory.fromBitmap(bmp);
    }

    private BitmapDescriptor createDestinationPinBitmap() {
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

        return BitmapDescriptorFactory.fromBitmap(bmp);
    }

    private void animateCameraHeadingUp(boolean smooth) {
        if (gMap == null) return;
        CameraPosition camPos = new CameraPosition.Builder()
            .target(new LatLng(currentLat, currentLng))
            .zoom(17.5f)
            .tilt(48f)
            .bearing(currentBearing)
            .build();
        if (smooth) {
            gMap.animateCamera(CameraUpdateFactory.newCameraPosition(camPos), 650, null);
        } else {
            gMap.moveCamera(CameraUpdateFactory.newCameraPosition(camPos));
        }
    }

    private void startLocationListeners() {
        locationManager = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
        if (locationManager != null) {
            boolean hasFine = checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
            boolean hasCoarse = checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
            if (hasFine || hasCoarse) {
                try {
                    if (locationManager.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
                        locationManager.requestLocationUpdates(LocationManager.GPS_PROVIDER, 2000L, 2f, this, Looper.getMainLooper());
                    }
                    if (locationManager.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) {
                        locationManager.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, 4000L, 4f, this, Looper.getMainLooper());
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

    private void onNewCoordinates(double newLat, double newLng, float speedMps, float gpsBearing) {
        double oldLat = currentLat;
        double oldLng = currentLng;
        float oldBearing = currentBearing;

        double movedM = haversineMeters(currentLat, currentLng, newLat, newLng);
        if (movedM >= 3.0) {
            if (gpsBearing >= 0f) {
                currentBearing = gpsBearing;
            } else {
                currentBearing = computeBearing(currentLat, currentLng, newLat, newLng);
            }
        }
        currentLat = newLat;
        currentLng = newLng;

        int kmh = speedMps >= 0f ? Math.round(speedMps * 3.6f) : 0;
        speedNumText.setText(String.valueOf(kmh));

        if (captainMarker != null) {
            if (markerAnimator != null) markerAnimator.cancel();
            final float bearingDiff = (((currentBearing - oldBearing) % 360f) + 540f) % 360f - 180f;
            markerAnimator = ValueAnimator.ofFloat(0f, 1f);
            markerAnimator.setDuration(620L);
            markerAnimator.setInterpolator(new DecelerateInterpolator());
            markerAnimator.addUpdateListener(anim -> {
                float t = (float) anim.getAnimatedValue();
                double interpLat = oldLat + (newLat - oldLat) * t;
                double interpLng = oldLng + (newLng - oldLng) * t;
                float interpBrg = (oldBearing + bearingDiff * t + 360f) % 360f;
                captainMarker.setPosition(new LatLng(interpLat, interpLng));
                captainMarker.setRotation(interpBrg);
            });
            markerAnimator.start();
        }
        if (isCameraLocked) {
            animateCameraHeadingUp(true);
        }

        evaluateNavigationState();
        updateProgressivePolylineSplit();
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
            List<LatLng> pts = new ArrayList<>();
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

            // Strictly Google Routes v2 via /api/maps/route (zero OSM/OSRM fallback)
            final List<LatLng> finalPts = pts;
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
                    drawPolylineOnMap(finalPts);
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

    private void drawPolylineOnMap(List<LatLng> pts) {
        if (gMap == null || pts.size() < 2) return;
        if (routeCompletedPolyline != null) routeCompletedPolyline.remove();
        if (routeCasingPolyline != null) routeCasingPolyline.remove();
        if (routeMainPolyline != null) routeMainPolyline.remove();

        routeCompletedPolyline = gMap.addPolyline(new PolylineOptions()
            .width(12f)
            .color(Color.parseColor("#CBD5E1"))
            .jointType(JointType.ROUND)
            .startCap(new RoundCap())
            .endCap(new RoundCap())
            .zIndex(9f));

        routeCasingPolyline = gMap.addPolyline(new PolylineOptions()
            .addAll(pts)
            .width(22f)
            .color(Color.WHITE)
            .jointType(JointType.ROUND)
            .startCap(new RoundCap())
            .endCap(new RoundCap())
            .zIndex(10f));

        routeMainPolyline = gMap.addPolyline(new PolylineOptions()
            .addAll(pts)
            .width(14f)
            .color(Color.parseColor("#05AC5F"))
            .jointType(JointType.ROUND)
            .startCap(new RoundCap())
            .endCap(new RoundCap())
            .zIndex(11f));

        updateProgressivePolylineSplit();
    }

    private void updateProgressivePolylineSplit() {
        if (gMap == null || activePolylinePoints.size() < 2 || routeMainPolyline == null || routeCasingPolyline == null) {
            return;
        }
        double cosLat = Math.cos(Math.toRadians(currentLat));
        double px = currentLng * 111320.0 * cosLat;
        double py = currentLat * 110540.0;
        int bestSeg = 0;
        double bestDist = Double.MAX_VALUE;
        LatLng bestSnap = activePolylinePoints.get(0);

        for (int i = 0; i < activePolylinePoints.size() - 1; i++) {
            LatLng a = activePolylinePoints.get(i);
            LatLng b = activePolylinePoints.get(i + 1);
            double ax = a.longitude * 111320.0 * cosLat;
            double ay = a.latitude * 110540.0;
            double bx = b.longitude * 111320.0 * cosLat;
            double by = b.latitude * 110540.0;
            double dx = bx - ax;
            double dy = by - ay;
            double lenSq = dx * dx + dy * dy;
            double t = lenSq == 0.0 ? 0.0 : Math.max(0.0, Math.min(1.0, ((px - ax) * dx + (py - ay) * dy) / lenSq));
            double dist = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
            if (dist < bestDist) {
                bestDist = dist;
                bestSeg = i;
                bestSnap = new LatLng(
                    a.latitude + (b.latitude - a.latitude) * t,
                    a.longitude + (b.longitude - a.longitude) * t
                );
            }
        }

        if (bestDist <= 40.0) {
            List<LatLng> completed = new ArrayList<>(activePolylinePoints.subList(0, bestSeg + 1));
            completed.add(bestSnap);
            List<LatLng> remaining = new ArrayList<>();
            remaining.add(bestSnap);
            remaining.addAll(activePolylinePoints.subList(bestSeg + 1, activePolylinePoints.size()));

            if (routeCompletedPolyline != null && completed.size() >= 2) {
                routeCompletedPolyline.setPoints(completed);
            }
            if (remaining.size() >= 2) {
                routeCasingPolyline.setPoints(remaining);
                routeMainPolyline.setPoints(remaining);
            }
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
            double d = haversineMeters(currentLat, currentLng, s.point.latitude, s.point.longitude);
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

    private static double minDistToPolylineMeters(double lat, double lng, List<LatLng> poly) {
        double cosLat = Math.cos(Math.toRadians(lat));
        double px = lng * 111320.0 * cosLat;
        double py = lat * 110540.0;
        double minDist = Double.MAX_VALUE;
        for (int i = 0; i < poly.size() - 1; i++) {
            LatLng a = poly.get(i);
            LatLng b = poly.get(i + 1);
            double ax = a.longitude * 111320.0 * cosLat;
            double ay = a.latitude * 110540.0;
            double bx = b.longitude * 111320.0 * cosLat;
            double by = b.latitude * 110540.0;
            double dx = bx - ax;
            double dy = by - ay;
            double lenSq = dx * dx + dy * dy;
            double t = lenSq == 0.0 ? 0.0 : Math.max(0.0, Math.min(1.0, ((px - ax) * dx + (py - ay) * dy) / lenSq));
            double dist = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
            if (dist < minDist) minDist = dist;
        }
        return minDist;
    }

    private static List<LatLng> decodePolyline(String encoded) {
        List<LatLng> poly = new ArrayList<>();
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

            poly.add(new LatLng(lat / 1E5, lng / 1E5));
        }
        return poly;
    }

    private static String safeStr(String s, String def) {
        return (s != null && !s.trim().isEmpty()) ? s : def;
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
        executor.shutdownNow();
        super.onDestroy();
    }
}

