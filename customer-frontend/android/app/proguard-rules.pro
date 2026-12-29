# Add project specific ProGuard rules here.
# You can control the set of applied configuration files using the
# proguardFiles setting in build.gradle.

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

-keep class com.quickpress.customer.MainActivity {
    public *;
}
-keep class com.quickpress.customer.MainActivity$* {
    public *;
}
-keep class com.quickpress.customer.RazorpayCustomBridge {
    public *;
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

# Play Integrity SDK
-keep class com.google.android.play.core.integrity.** {*;}
-keep class com.quickpress.customer.AppIntegrityHelper { *; }

