# Add project specific ProGuard rules here.
# You can control the set of applied configuration files using the
# proguardFiles setting in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# If your project uses WebView with JS, uncomment the following
# and specify the fully qualified class name to the JavaScript interface
# class:
#-keepclassmembers class fqcn.of.javascript.interface.for.webview {
#   public *;
#}

# Uncomment this to preserve the line number information for
# debugging stack traces.
#-keepattributes SourceFile,LineNumberTable

# Razorpay SDK Proguard Rules
-keepattributes *Annotation*
-dontwarn com.razorpay.**
-keep class com.razorpay.** {*;}
-optimizations !class/merging/vertical*,!class/merging/horizontal*
-keepclasseswithmembers class * {
    public void onPaymentSuccess(...);
    public void onPaymentError(...);
}

# Preserve WebView JavascriptInterface annotations and bridge methods
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}

-keep class com.quickpress.rider.MainActivity {
    public *;
}
-keep class com.quickpress.rider.MainActivity$* {
    public *;
}
-keep class com.quickpress.rider.RazorpayCustomBridge {
    public *;
}
-keep class com.quickpress.rider.QuickPressFirebaseService {
    *;
}
-keep class com.quickpress.rider.RiderOrderRingService {
    *;
}
-keep class com.quickpress.rider.CaptainLocationService {
    *;
}
-keep class com.quickpress.rider.FloatingBubbleService {
    *;
}
-keep class com.quickpress.rider.BlinkitNavigationActivity {
    *;
}

# Preserve Capacitor Bridge & Plugins
-keep class * extends com.getcapacitor.Plugin {
    *;
}
-keep class * extends com.getcapacitor.BridgeActivity {
    *;
}
-keepclassmembers class * {
    @com.getcapacitor.PluginMethod <methods>;
    @com.getcapacitor.annotation.CapacitorPlugin <init>(...);
}
-dontwarn com.google.android.play.**
-dontwarn com.razorpay.**
-dontwarn org.apache.http.**

# Android Keystore EncryptedSharedPreferences & Play Integrity
-keep class androidx.security.crypto.** {*;}
-keep class com.google.crypto.tink.** {*;}
-dontwarn com.google.crypto.tink.**
-dontwarn com.google.api.client.**
-dontwarn org.joda.time.**
-keep class com.google.android.play.core.integrity.** {*;}
-keep class com.quickpress.rider.SecurePrefsHelper { *; }
-keep class com.quickpress.rider.AppIntegrityHelper { *; }

# MapLibre Native Android SDK (JNI & GeoJSON callbacks)
-keep class org.maplibre.android.** { *; }
-keep class org.maplibre.geojson.** { *; }
-keep interface org.maplibre.android.maps.MapLibreMap$On* { *; }
-keep interface org.maplibre.android.maps.MapView$On* { *; }
-keepclassmembers class org.maplibre.android.** {
    native <methods>;
    <fields>;
}
-dontwarn org.maplibre.android.**
-dontwarn com.mapbox.**
