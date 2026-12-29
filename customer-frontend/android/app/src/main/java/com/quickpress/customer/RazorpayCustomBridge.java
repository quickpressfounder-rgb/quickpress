package com.quickpress.customer;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.text.TextUtils;
import android.util.Base64;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import com.razorpay.ApplicationDetails;
import com.razorpay.BaseRazorpay;
import com.razorpay.PaymentData;
import com.razorpay.PaymentResultWithDataListener;
import com.razorpay.Razorpay;
import com.razorpay.RazorpayWebChromeClient;
import com.razorpay.RazorpayWebViewClient;
import com.razorpay.ValidationListener;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Headless Razorpay Custom UI bridge for QuickPress Customer APK.
 *
 * Exposes `window.NativeRazorpayCustom` (submitCustomPayment, openCheckout, getInstalledUpiApps)
 * and maintains backward-compatible `window.NativeRazorpay` while routing UPI intent flows
 * directly to installed UPI apps and keeping bank 3DS/ACS/NetBanking verification in an
 * in-app overlay WebView without switching away to Razorpay's hosted modal.
 */
public class RazorpayCustomBridge implements PaymentResultWithDataListener {

    public interface WebViewProvider {
        WebView get();
    }

    private final Activity activity;
    private final WebViewProvider webViewProvider;
    private Razorpay razorpay = null;
    private String currentApiKey = "";
    private FrameLayout overlayContainer = null;
    private WebView customWebView = null;
    private WebView attachedBridgeWebView = null;
    private JSONObject lastOptions = null;
    private String activeMethod = "";
    private String activeUpiFlow = "";
    private boolean triedStandardFallback = false;
    private boolean paymentInProgress = false;

    public RazorpayCustomBridge(Activity activity, WebViewProvider webViewProvider) {
        this.activity = activity;
        this.webViewProvider = webViewProvider;
    }

    public void attachToWebView(WebView webView) {
        if (webView == null || webView == attachedBridgeWebView) {
            return;
        }
        attachedBridgeWebView = webView;
        webView.addJavascriptInterface(this, "NativeRazorpayCustom");
        webView.addJavascriptInterface(new Object() {
            @JavascriptInterface
            public void openRazorpay(String optionsJson) {
                openCheckout(optionsJson);
            }

            @JavascriptInterface
            public String getInstalledUpiApps() {
                return RazorpayCustomBridge.this.getInstalledUpiApps();
            }
        }, "NativeRazorpay");
    }

    @JavascriptInterface
    public void submitCustomPayment(String optionsJson) {
        runPayment(optionsJson, false);
    }

    @JavascriptInterface
    public void openCheckout(String optionsJson) {
        runPayment(optionsJson, true);
    }

    @JavascriptInterface
    public void cancelActivePayment() {
        activity.runOnUiThread(() -> cancelActiveOverlay("Payment cancelled by user."));
    }

    private boolean isDebuggableApp() {
        try {
            return (activity.getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        } catch (Exception ignored) {
            return false;
        }
    }

    private boolean isTrustedBridgeOrigin() {
        if (attachedBridgeWebView == null) {
            return false;
        }
        String rawUrl = attachedBridgeWebView.getUrl();
        if (rawUrl == null || rawUrl.trim().isEmpty()) {
            return false;
        }
        try {
            android.net.Uri uri = android.net.Uri.parse(rawUrl.trim());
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

    private void runPayment(String optionsJson, boolean forceStandardSheet) {
        activity.runOnUiThread(() -> {
            if (!isTrustedBridgeOrigin()) {
                failPayment(-1, "Blocked payment call from untrusted WebView origin.");
                return;
            }
            try {
                JSONObject options = new JSONObject(optionsJson);
                String key = options.optString("key", "").trim();
                ensureRazorpayInstance(key);
                ensureOverlayInitialized();

                razorpay.reset();
                razorpay.setWebView(customWebView);
                razorpay.setWebviewClient(new CustomWebViewClient(razorpay));
                razorpay.setWebChromeClient(new RazorpayWebChromeClient(razorpay));

                lastOptions = options;
                String method = options.optString("method", "").trim().toLowerCase();
                activeMethod = method;
                activeUpiFlow = options.optString("_[flow]", "").trim().toLowerCase();
                triedStandardFallback = false;
                paymentInProgress = true;

                if (forceStandardSheet || !options.has("method")) {
                    triedStandardFallback = true;
                    showOverlay();
                    razorpay.openCheckout(sanitizeStandardFallbackOptions(options), RazorpayCustomBridge.this);
                    return;
                }

                if ("upi".equals(method) && options.has("upi_app_package_name")) {
                    if (!options.has("_[flow]")) {
                        options.put("_[flow]", "intent");
                        activeUpiFlow = "intent";
                    }
                }

                boolean isNewCard = "card".equals(method)
                    && (options.has("card") || options.has("card[number]"))
                    && !options.has("token");
                if (isNewCard) {
                    razorpay.validateFields(options, new ValidationListener() {
                        @Override
                        public void onValidationSuccess() {
                            activity.runOnUiThread(() -> {
                                try {
                                    razorpay.submit(options, RazorpayCustomBridge.this);
                                } catch (Exception ex) {
                                    failPayment(-1, ex.getMessage());
                                }
                            });
                        }

                        @Override
                        public void onValidationError(Map<String, String> errors) {
                            String firstMsg = "Please verify your card number, expiry (MM/YY), CVV, and name.";
                            if (errors != null) {
                                String desc = errors.get("description");
                                if (desc != null && !desc.trim().isEmpty()) {
                                    firstMsg = desc.trim();
                                } else if (!errors.isEmpty()) {
                                    String candidate = errors.values().iterator().next();
                                    if (candidate != null && !candidate.trim().isEmpty()) {
                                        firstMsg = candidate.trim();
                                    }
                                }
                            }
                            failPayment(-1, firstMsg);
                        }
                    });
                } else {
                    razorpay.submit(options, RazorpayCustomBridge.this);
                }
            } catch (Throwable err) {
                failPayment(-1, err.getMessage() != null ? err.getMessage() : "Unable to start payment.");
            }
        });
    }

    @JavascriptInterface
    public String getInstalledUpiApps() {
        try {
            List<JSONObject> collected = new ArrayList<>();
            Set<String> seenPackages = new HashSet<>();
            PackageManager pm = activity.getPackageManager();

            try {
                List<ApplicationDetails> rzpApps = Razorpay.getAppsWhichSupportUpi(activity);
                if (rzpApps != null) {
                    for (ApplicationDetails app : rzpApps) {
                        if (app == null || app.getPackageName() == null || seenPackages.contains(app.getPackageName())) {
                            continue;
                        }
                        String pkg = app.getPackageName();
                        String appName = app.getAppName() != null ? app.getAppName().trim() : pkg;
                        if (shouldSkipGenericUpiEntry(pkg, appName)) {
                            continue;
                        }
                        seenPackages.add(pkg);
                        JSONObject obj = new JSONObject();
                        obj.put("packageName", pkg);
                        obj.put("appName", appName);
                        obj.put("appId", resolveAppId(pkg));
                        String icon = app.getIconBase64();
                        if (icon != null && !icon.isEmpty()) {
                            obj.put("icon", icon.startsWith("data:") ? icon : ("data:image/png;base64," + icon));
                        } else {
                            String pmIcon = encodeAppIconBase64(pm, pkg);
                            if (pmIcon != null) obj.put("icon", pmIcon);
                        }
                        collected.add(obj);
                    }
                }
            } catch (Throwable ignored) {}

            Intent upiIntent = new Intent(Intent.ACTION_VIEW, Uri.parse("upi://pay"));
            List<ResolveInfo> activities = pm.queryIntentActivities(upiIntent, 0);
            if (activities != null) {
                for (ResolveInfo info : activities) {
                    if (info.activityInfo == null) continue;
                    String pkg = info.activityInfo.packageName;
                    if (seenPackages.contains(pkg)) continue;
                    String appName = info.loadLabel(pm).toString().trim();
                    if (shouldSkipGenericUpiEntry(pkg, appName)) {
                        continue;
                    }
                    seenPackages.add(pkg);
                    JSONObject obj = new JSONObject();
                    obj.put("packageName", pkg);
                    obj.put("appName", appName);
                    obj.put("appId", resolveAppId(pkg));
                    String pmIcon = encodeAppIconBase64(pm, pkg);
                    if (pmIcon != null) obj.put("icon", pmIcon);
                    collected.add(obj);
                }
            }

            collected.sort((a, b) -> Integer.compare(
                upiAppPriority(a.optString("packageName", ""), a.optString("appName", "")),
                upiAppPriority(b.optString("packageName", ""), b.optString("appName", ""))
            ));

            JSONArray appList = new JSONArray();
            for (JSONObject item : collected) {
                appList.put(item);
            }
            return appList.toString();
        } catch (Throwable ignored) {
            return "[]";
        }
    }

    private boolean shouldSkipGenericUpiEntry(String pkg, String appName) {
        if (pkg == null || pkg.isEmpty()) return true;
        String lowerPkg = pkg.toLowerCase();
        String lowerName = appName != null ? appName.trim().toLowerCase() : "";
        if ("android".equals(lowerPkg) || lowerPkg.contains("resolver") || lowerPkg.contains("intentresolver")) {
            return true;
        }
        boolean isKnownTrusted = !resolveAppId(pkg).equals(lowerPkg);
        return !isKnownTrusted && ("pay".equals(lowerName) || "upi".equals(lowerName) || lowerName.isEmpty());
    }

    private int upiAppPriority(String pkg, String appName) {
        if ("com.google.android.apps.nbu.paisa.user".equals(pkg)) return 0;
        if ("com.phonepe.app".equals(pkg)) return 1;
        if ("net.one97.paytm".equals(pkg)) return 2;
        if ("in.org.npci.upiapp".equals(pkg)) return 3;
        if ("in.amazon.mShop.android.shopping".equals(pkg)) return 4;
        if ("com.dreamplug.androidapp".equals(pkg)) return 5;
        if ("in.supermoney.android".equals(pkg)) return 6;
        if ("com.whatsapp".equals(pkg)) return 7;
        if ("com.naviapp".equals(pkg)) return 8;
        if ("com.famorganizer".equals(pkg)) return 9;
        String appId = resolveAppId(pkg);
        if (!appId.equals(pkg.toLowerCase())) return 20;
        String lowerName = appName != null ? appName.trim().toLowerCase() : "";
        if ("pay".equals(lowerName) || "upi".equals(lowerName)) return 999;
        return 100;
    }

    public boolean handleBackPressed() {
        if (overlayContainer != null && overlayContainer.getVisibility() == View.VISIBLE) {
            cancelActiveOverlay("Payment cancelled by user.");
            return true;
        }
        return false;
    }

    public void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (razorpay != null && paymentInProgress) {
            try {
                razorpay.onActivityResult(requestCode, resultCode, data);
            } catch (Throwable ignored) {}
        }
    }

    @Override
    public void onPaymentSuccess(String razorpayPaymentID, PaymentData paymentData) {
        paymentInProgress = false;
        activeMethod = "";
        activeUpiFlow = "";
        hideOverlay();
        try {
            JSONObject data = new JSONObject();
            data.put("razorpay_payment_id", razorpayPaymentID);
            if (paymentData != null) {
                data.put("razorpay_order_id", paymentData.getOrderId() != null ? paymentData.getOrderId() : "");
                data.put("razorpay_signature", paymentData.getSignature() != null ? paymentData.getSignature() : "");
            }
            dispatchRazorpayEvent("razorpay:success", 0, "success", data.toString());
        } catch (Exception e) {
            dispatchRazorpayEvent("razorpay:success", 0, razorpayPaymentID, "{}");
        }
    }

    @Override
    public void onPaymentError(int code, String response, PaymentData paymentData) {
        String safeResp = response != null ? response : "Payment was not completed.";
        boolean cardFallbackEligible = "card".equals(activeMethod) && !isUserCardInputError(safeResp);
        if (!triedStandardFallback
            && lastOptions != null
            && code != BaseRazorpay.PAYMENT_CANCELED
            && (cardFallbackEligible || shouldFallbackToStandard(safeResp))) {
            triedStandardFallback = true;
            activity.runOnUiThread(() -> {
                try {
                    razorpay.reset();
                    razorpay.setWebView(customWebView);
                    razorpay.setWebviewClient(new CustomWebViewClient(razorpay));
                    razorpay.setWebChromeClient(new RazorpayWebChromeClient(razorpay));
                    showOverlay();
                    razorpay.openCheckout(sanitizeStandardFallbackOptions(lastOptions), RazorpayCustomBridge.this);
                } catch (Throwable err) {
                    failPayment(code, safeResp);
                }
            });
            return;
        }
        failPayment(code, safeResp);
    }

    private JSONObject sanitizeStandardFallbackOptions(JSONObject src) {
        try {
            JSONObject clean = new JSONObject(src.toString());
            clean.remove("card[number]");
            clean.remove("card[expiry_month]");
            clean.remove("card[expiry_year]");
            clean.remove("card[cvv]");
            clean.remove("card[name]");
            clean.remove("card");
            clean.remove("token");
            clean.remove("method");
            clean.remove("_[flow]");
            clean.remove("upi_app_package_name");
            clean.remove("vpa");
            clean.remove("bank");
            clean.remove("wallet");
            JSONObject prefill = clean.optJSONObject("prefill");
            if (prefill == null) {
                prefill = new JSONObject();
            }
            if (!activeMethod.isEmpty()) {
                prefill.put("method", activeMethod);
            }
            clean.put("prefill", prefill);
            return clean;
        } catch (Throwable ignored) {
            return src;
        }
    }

    private boolean isUserCardInputError(String response) {
        String lower = response.toLowerCase();
        return lower.contains("invalid card")
            || lower.contains("expired")
            || lower.contains("incorrect cvv")
            || lower.contains("insufficient funds")
            || lower.contains("authentication failed");
    }

    private void ensureRazorpayInstance(String apiKey) {
        if (razorpay == null) {
            razorpay = !apiKey.isEmpty() ? new Razorpay(activity, apiKey) : new Razorpay(activity);
            currentApiKey = apiKey;
        } else if (!apiKey.isEmpty() && !apiKey.equals(currentApiKey)) {
            razorpay.changeApiKey(apiKey);
            currentApiKey = apiKey;
        }
    }

    private void ensureOverlayInitialized() {
        if (overlayContainer != null && customWebView != null) {
            return;
        }
        ViewGroup root = activity.findViewById(android.R.id.content);

        FrameLayout container = new FrameLayout(activity);
        container.setVisibility(View.GONE);
        container.setBackgroundColor(Color.WHITE);
        container.setClickable(true);
        container.setFocusable(true);

        LinearLayout column = new LinearLayout(activity);
        column.setOrientation(LinearLayout.VERTICAL);
        column.setLayoutParams(new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        ));

        int statusResId = activity.getResources().getIdentifier("status_bar_height", "dimen", "android");
        final int fallbackTopInset = statusResId > 0
            ? activity.getResources().getDimensionPixelSize(statusResId)
            : dpToPx(28);

        LinearLayout topBar = new LinearLayout(activity);
        topBar.setOrientation(LinearLayout.HORIZONTAL);
        topBar.setGravity(Gravity.CENTER_VERTICAL);
        topBar.setBackgroundColor(Color.WHITE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            topBar.setElevation(dpToPx(2));
        }
        final int padH = dpToPx(16);
        final int padV = dpToPx(12);
        topBar.setPadding(padH, fallbackTopInset + padV, padH, padV);

        TextView titleView = new TextView(activity);
        titleView.setText("Complete Payment Verification");
        titleView.setTextColor(Color.parseColor("#0F172A"));
        titleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        titleView.setTypeface(null, Typeface.BOLD);
        titleView.setSingleLine(true);
        titleView.setEllipsize(TextUtils.TruncateAt.END);
        LinearLayout.LayoutParams titleParams = new LinearLayout.LayoutParams(
            0,
            ViewGroup.LayoutParams.WRAP_CONTENT,
            1.0f
        );
        titleParams.setMarginEnd(dpToPx(10));
        topBar.addView(titleView, titleParams);

        TextView closeBtn = new TextView(activity);
        closeBtn.setText("Cancel");
        closeBtn.setTextColor(Color.parseColor("#DC2626"));
        closeBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        closeBtn.setTypeface(null, Typeface.BOLD);
        closeBtn.setPadding(dpToPx(14), dpToPx(7), dpToPx(14), dpToPx(7));
        GradientDrawable cancelBg = new GradientDrawable();
        cancelBg.setColor(Color.parseColor("#FEF2F2"));
        cancelBg.setStroke(dpToPx(1), Color.parseColor("#FECACA"));
        cancelBg.setCornerRadius(dpToPx(999));
        closeBtn.setBackground(cancelBg);
        closeBtn.setOnClickListener(v -> cancelActiveOverlay("Payment verification cancelled."));
        topBar.addView(closeBtn);

        ViewCompat.setOnApplyWindowInsetsListener(container, (v, insets) -> {
            Insets sysBars = insets.getInsets(
                WindowInsetsCompat.Type.statusBars()
                    | WindowInsetsCompat.Type.displayCutout()
                    | WindowInsetsCompat.Type.navigationBars()
            );
            int resolvedTop = sysBars.top > 0 ? sysBars.top : fallbackTopInset;
            topBar.setPadding(padH, resolvedTop + padV, padH, padV);
            container.setPadding(sysBars.left, 0, sysBars.right, sysBars.bottom);
            return insets;
        });

        View divider = new View(activity);
        divider.setBackgroundColor(Color.parseColor("#E2E8F0"));
        LinearLayout.LayoutParams divParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            dpToPx(1)
        );

        WebView webView = new WebView(activity);
        WebSettings ws = webView.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setDatabaseEnabled(true);
        ws.setJavaScriptCanOpenWindowsAutomatically(true);
        ws.setSupportMultipleWindows(false);
        CookieManager.getInstance().setAcceptCookie(true);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            final boolean debuggableApp = isDebuggableApp();
            ws.setMixedContentMode(
                debuggableApp ? WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE : WebSettings.MIXED_CONTENT_NEVER_ALLOW
            );
            CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true);
        }

        LinearLayout.LayoutParams webParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            0,
            1.0f
        );

        column.addView(topBar, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ));
        column.addView(divider, divParams);
        column.addView(webView, webParams);
        container.addView(column);

        if (root != null) {
            root.addView(container, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            ));
        }

        this.overlayContainer = container;
        this.customWebView = webView;
    }

    private void showOverlay() {
        activity.runOnUiThread(() -> {
            if (overlayContainer != null) {
                overlayContainer.setVisibility(View.VISIBLE);
                overlayContainer.bringToFront();
                ViewCompat.requestApplyInsets(overlayContainer);
            }
        });
    }

    private void hideOverlay() {
        activity.runOnUiThread(() -> {
            if (overlayContainer != null) {
                overlayContainer.setVisibility(View.GONE);
            }
        });
    }

    private void cancelActiveOverlay(String reason) {
        if (razorpay != null) {
            try {
                razorpay.onBackPressed();
            } catch (Throwable ignored) {}
        }
        failPayment(BaseRazorpay.PAYMENT_CANCELED, reason);
    }

    private void failPayment(int code, String message) {
        paymentInProgress = false;
        activeMethod = "";
        activeUpiFlow = "";
        hideOverlay();
        dispatchRazorpayEvent("razorpay:error", code, message != null ? message : "Payment failed.", "{}");
    }

    private void dispatchRazorpayEvent(String eventName, int code, String message, String dataJson) {
        activity.runOnUiThread(() -> {
            WebView webView = webViewProvider.get();
            if (webView != null) {
                String safeMsg = JSONObject.quote(message != null ? message : "");
                String safeData = (dataJson != null && !dataJson.isEmpty()) ? dataJson : "{}";
                String js = "window.dispatchEvent(new CustomEvent('" + eventName + "', { detail: { code: " + code
                    + ", message: " + safeMsg + ", data: " + safeData + " } }));";
                webView.evaluateJavascript(js, null);
            }
        });
    }

    private boolean shouldFallbackToStandard(String response) {
        String lower = response.toLowerCase();
        return lower.contains("custom checkout")
            || lower.contains("not enabled")
            || lower.contains("not allowed")
            || lower.contains("not supported")
            || lower.contains("unauthorized")
            || lower.contains("access denied")
            || lower.contains("permission")
            || lower.contains("bad_request")
            || lower.contains("s2s")
            || lower.contains("pci");
    }

    private int dpToPx(int dp) {
        return Math.round(TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            dp,
            activity.getResources().getDisplayMetrics()
        ));
    }

    private String resolveAppId(String pkg) {
        if ("com.google.android.apps.nbu.paisa.user".equals(pkg)) return "gpay";
        if ("com.phonepe.app".equals(pkg)) return "phonepe";
        if ("net.one97.paytm".equals(pkg)) return "paytm";
        if ("in.org.npci.upiapp".equals(pkg)) return "bhim";
        if ("com.dreamplug.androidapp".equals(pkg)) return "cred";
        if ("in.amazon.mShop.android.shopping".equals(pkg)) return "amazonpay";
        if ("com.whatsapp".equals(pkg)) return "whatsapp";
        if ("in.supermoney.android".equals(pkg)) return "supermoney";
        if ("com.famorganizer".equals(pkg)) return "famapp";
        if ("com.naviapp".equals(pkg)) return "navi";
        return pkg.toLowerCase();
    }

    private String encodeAppIconBase64(PackageManager pm, String packageName) {
        try {
            Drawable drawable = pm.getApplicationIcon(packageName);
            int size = 96;
            Bitmap bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
            Canvas canvas = new Canvas(bitmap);
            drawable.setBounds(0, 0, size, size);
            drawable.draw(canvas);
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            bitmap.compress(Bitmap.CompressFormat.PNG, 90, out);
            bitmap.recycle();
            return "data:image/png;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
        } catch (Throwable ignored) {
            return null;
        }
    }

    private final class CustomWebViewClient extends RazorpayWebViewClient {
        CustomWebViewClient(Razorpay instance) {
            super(instance);
        }

        @Override
        public void onPageStarted(WebView view, String url, Bitmap favicon) {
            super.onPageStarted(view, url, favicon);
            if (url == null) return;
            boolean isHttp = url.startsWith("https://") || url.startsWith("http://");
            boolean isBlankRoot = "https://api.razorpay.com".equals(url) || "https://api.razorpay.com/".equals(url);
            // Keep Razorpay's generic UPI collect waiting webpage hidden so QuickPress renders its own custom timer UI.
            boolean isSilentCollect = "upi".equals(activeMethod)
                && "collect".equals(activeUpiFlow)
                && !triedStandardFallback
                && (url.contains("api.razorpay.com") || url.contains("razorpay.com"));
            if (!isSilentCollect && isHttp && !isBlankRoot) {
                showOverlay();
            }
        }
    }
}

