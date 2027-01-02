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

-keep class com.quickpress.partner.MainActivity {
    public *;
}
-keep class com.quickpress.partner.MainActivity$* {
    public *;
}
-keep class com.quickpress.partner.RazorpayCustomBridge {
    public *;
}
-keep class com.quickpress.partner.QuickPressFirebaseService {
    *;
}
-keep class com.quickpress.partner.PartnerOrderRingService {
    *;
}
-keep class com.quickpress.partner.PartnerStoreOnlineService {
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
-keep class com.quickpress.partner.SecurePrefsHelper { *; }
-keep class com.quickpress.partner.AppIntegrityHelper { *; }
