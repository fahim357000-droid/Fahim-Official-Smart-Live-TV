# Keep default Android TV WebView and AppCompat classes intact
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
