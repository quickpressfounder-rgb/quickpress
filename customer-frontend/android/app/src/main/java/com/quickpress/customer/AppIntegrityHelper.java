package com.quickpress.customer;

import android.app.Activity;
import android.content.Context;
import android.content.pm.ApplicationInfo;
import android.content.pm.InstallSourceInfo;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Debug;
import android.provider.Settings;
import android.util.Base64;
import android.webkit.WebView;
import com.google.android.play.core.integrity.IntegrityManager;
import com.google.android.play.core.integrity.IntegrityManagerFactory;
import com.google.android.play.core.integrity.IntegrityTokenRequest;
import java.io.File;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

/**
 * Runtime integrity, root/debugger/mock-GPS telemetry, and Play Integrity bridge helper.
 */
public final class AppIntegrityHelper {
    private static final String[] ROOT_PATHS = {
            "/system/app/Superuser.apk",
            "/sbin/su",
            "/system/bin/su",
            "/system/xbin/su",
            "/data/local/xbin/su",
            "/data/local/bin/su",
            "/system/sd/xbin/su",
            "/system/bin/failsafe/su",
            "/data/local/su",
            "/su/bin/su"
    };

    private AppIntegrityHelper() {}

    public static boolean isRooted() {
        try {
            String tags = Build.TAGS;
            if (tags != null && tags.contains("test-keys")) {
                return true;
            }
            for (String path : ROOT_PATHS) {
                if (new File(path).exists()) {
                    return true;
                }
            }
        } catch (Throwable ignored) {}
        return false;
    }

    public static boolean isDebuggerAttached() {
        try {
            return Debug.isDebuggerConnected() || Debug.waitingForDebugger();
        } catch (Throwable ignored) {
            return false;
        }
    }

    @SuppressWarnings("deprecation")
    public static boolean isMockLocationEnabled(Context context) {
        try {
            String val = Settings.Secure.getString(context.getContentResolver(), Settings.Secure.ALLOW_MOCK_LOCATION);
            return "1".equals(val);
        } catch (Throwable ignored) {
            return false;
        }
    }

    @SuppressWarnings("deprecation")
    public static String getInstallerPackage(Context context) {
        try {
            PackageManager pm = context.getPackageManager();
            String pkg = context.getPackageName();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                InstallSourceInfo info = pm.getInstallSourceInfo(pkg);
                return info != null && info.getInstallingPackageName() != null ? info.getInstallingPackageName() : "";
            }
            String installer = pm.getInstallerPackageName(pkg);
            return installer != null ? installer : "";
        } catch (Throwable ignored) {
            return "";
        }
    }

    public static String collectIntegritySignalsJson(Context context) {
        JSONObject obj = new JSONObject();
        try {
            boolean isRelease = (context.getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) == 0;
            obj.put("isRooted", isRooted());
            obj.put("isDebuggerAttached", isDebuggerAttached());
            obj.put("isMockLocationEnabled", isMockLocationEnabled(context));
            obj.put("isReleaseBuild", isRelease);
            obj.put("installerPackage", getInstallerPackage(context));
            obj.put("androidSdk", Build.VERSION.SDK_INT);
        } catch (Exception ignored) {}
        return obj.toString();
    }

    public static void requestPlayIntegrityToken(Activity activity, WebView webView, String rawNonce) {
        if (activity == null || webView == null) {
            return;
        }
        try {
            String clean = rawNonce != null ? rawNonce.trim() : "";
            if (clean.length() < 16) {
                dispatchResult(activity, webView, false, "", "Nonce must be at least 16 characters.");
                return;
            }
            String encodedNonce = Base64.encodeToString(
                    clean.getBytes(StandardCharsets.UTF_8),
                    Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING);
            IntegrityManager manager = IntegrityManagerFactory.create(activity.getApplicationContext());
            IntegrityTokenRequest req = IntegrityTokenRequest.builder().setNonce(encodedNonce).build();
            manager.requestIntegrityToken(req)
                    .addOnSuccessListener(response -> dispatchResult(activity, webView, true, response.token(), ""))
                    .addOnFailureListener(err -> dispatchResult(activity, webView, false, "",
                            err != null && err.getMessage() != null ? err.getMessage() : "Integrity API unavailable"));
        } catch (Throwable t) {
            dispatchResult(activity, webView, false, "", t.getMessage() != null ? t.getMessage() : "Integrity error");
        }
    }

    private static void dispatchResult(Activity activity, WebView webView, boolean ok, String token, String error) {
        activity.runOnUiThread(() -> {
            try {
                JSONObject detail = new JSONObject();
                detail.put("ok", ok);
                detail.put("token", token != null ? token : "");
                detail.put("error", error != null ? error : "");
                webView.evaluateJavascript(
                        "window.dispatchEvent(new CustomEvent('qp:play-integrity',{detail:" + detail.toString() + "}));",
                        null);
            } catch (Exception ignored) {}
        });
    }
}

