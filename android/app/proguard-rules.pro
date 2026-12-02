# Add project specific ProGuard rules here.
-keepattributes *Annotation*
-keepattributes SourceFile,LineNumberTable
-keep public class * extends java.lang.Exception

# OkHttp
-dontwarn okhttp3.**
-dontwarn okio.**
-keep class okhttp3.** { *; }

# WebView JavaScript interface
-keepclassmembers class com.aivideoagent.app.WebAppInterface {
    @android.webkit.JavascriptInterface <methods>;
}
