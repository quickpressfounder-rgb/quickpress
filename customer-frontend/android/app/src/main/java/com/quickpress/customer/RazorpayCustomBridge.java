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
import android.net.Uri;
import android.os.Build;
import android.util.Base64;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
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

    private void runPayment(String optionsJson, boolean forceStandardSheet) {
        activity.runOnUiThread(() -> {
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
                triedStandardFallback = false;
                paymentInProgress = true;

                if (forceStandardSheet || !options.has("method")) {
                    triedStandardFallback = true;
                    showOverlay();
                    razorpay.openCheckout(options, RazorpayCustomBridge.this);
                    return;
                }

                String method = options.optString("method", "").trim().toLowerCase();
                if ("upi".equals(method) && options.has("upi_app_package_name")) {
                    if (!options.has("_[flow]")) {
                        options.put("_[flow]", "intent");
                    }
                }

                boolean isNewCard = "card".equals(method) && options.has("card") && !options.has("token");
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
                            String firstMsg = "Please verify your card details.";
                            if (errors != null && !errors.isEmpty()) {
                                firstMsg = errors.values().iterator().next();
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
            JSONArray appList = new JSONArray();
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
                        seenPackages.add(pkg);
                        JSONObject obj = new JSONObject();
                        obj.put("packageName", pkg);
                        obj.put("appName", app.getAppName() != null ? app.getAppName() : pkg);
                        obj.put("appId", resolveAppId(pkg));
                        String icon = app.getIconBase64();
                        if (icon != null && !icon.isEmpty()) {
                            obj.put("icon", icon.startsWith("data:") ? icon : ("data:image/png;base64," + icon));
                        } else {
                            String pmIcon = encodeAppIconBase64(pm, pkg);
                            if (pmIcon != null) obj.put("icon", pmIcon);
                        }
                        appList.put(obj);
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
                    seenPackages.add(pkg);
                    JSONObject obj = new JSONObject();
                    obj.put("packageName", pkg);
                    obj.put("appName", info.loadLabel(pm).toString());
                    obj.put("appId", resolveAppId(pkg));
                    String pmIcon = encodeAppIconBase64(pm, pkg);
                    if (pmIcon != null) obj.put("icon", pmIcon);
                    appList.put(obj);
                }
            }
            return appList.toString();
        } catch (Throwable ignored) {
            return "[]";
        }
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
        if (!triedStandardFallback && lastOptions != null && code != BaseRazorpay.PAYMENT_CANCELED && shouldFallbackToStandard(safeResp)) {
            triedStandardFallback = true;
            activity.runOnUiThread(() -> {
                try {
                    razorpay.reset();
                    razorpay.setWebView(customWebView);
                    razorpay.setWebviewClient(new CustomWebViewClient(razorpay));
                    razorpay.setWebChromeClient(new RazorpayWebChromeClient(razorpay));
                    showOverlay();
                    razorpay.openCheckout(lastOptions, RazorpayCustomBridge.this);
                } catch (Throwable err) {
                    failPayment(code, safeResp);
                }
            });
            return;
        }
        failPayment(code, safeResp);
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

        LinearLayout topBar = new LinearLayout(activity);
        topBar.setOrientation(LinearLayout.HORIZONTAL);
        topBar.setGravity(Gravity.CENTER_VERTICAL);
        topBar.setBackgroundColor(Color.WHITE);
        int padH = dpToPx(16);
        int padV = dpToPx(12);
        topBar.setPadding(padH, padV, padH, padV);

        TextView titleView = new TextView(activity);
        titleView.setText("Complete Payment Verification");
        titleView.setTextColor(Color.parseColor("#0C0C0C"));
        titleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        titleView.setTypeface(null, Typeface.BOLD);
        LinearLayout.LayoutParams titleParams = new LinearLayout.LayoutParams(
            0,
            ViewGroup.LayoutParams.WRAP_CONTENT,
            1.0f
        );
        topBar.addView(titleView, titleParams);

        TextView closeBtn = new TextView(activity);
        closeBtn.setText("Cancel");
        closeBtn.setTextColor(Color.parseColor("#DC2626"));
        closeBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        closeBtn.setTypeface(null, Typeface.BOLD);
        closeBtn.setPadding(dpToPx(12), dpToPx(6), dpToPx(12), dpToPx(6));
        closeBtn.setOnClickListener(v -> cancelActiveOverlay("Payment verification cancelled."));
        topBar.addView(closeBtn);

        View divider = new View(activity);
        divider.setBackgroundColor(Color.parseColor("#DDE5ED"));
        LinearLayout.LayoutParams divParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            dpToPx(1)
        );

        WebView webView = new WebView(activity);
        WebSettings ws = webView.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setDatabaseEnabled(true);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            ws.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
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
            if (url != null
                && (url.startsWith("https://") || url.startsWith("http://"))
                && !"https://api.razorpay.com".equals(url)
                && !"https://api.razorpay.com/".equals(url)) {
                showOverlay();
            }
        }
    }
}

