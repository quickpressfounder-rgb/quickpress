# QuickPress Partner Release R8 / ProGuard Rules

-keepattributes *Annotation*,SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile

# Preserve WebView JavaScript interfaces & Partner native classes
-keep class com.quickpress.partner.** { *; }
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}

# Preserve Capacitor runtime & plugins
-keep class com.getcapacitor.** { *; }
-keep @com.getcapacitor.annotation.CapacitorPlugin class * { *; }
-keepclassmembers class * {
    @com.getcapacitor.PluginMethod <methods>;
}

# Preserve Firebase Messaging & Play Services reflection entries
-keep class com.google.firebase.** { *; }
-dontwarn com.google.firebase.ktx.Firebase
-dontwarn com.google.errorprone.annotations.**
-dontwarn javax.annotation.**
