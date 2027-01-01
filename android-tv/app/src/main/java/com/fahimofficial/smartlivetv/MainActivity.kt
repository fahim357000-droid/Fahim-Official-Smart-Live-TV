package com.fahimofficial.smartlivetv

import android.annotation.SuppressLint
import android.app.UiModeManager
import android.content.Context
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.res.Configuration
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity

/**
 * Universal Android App Shell for BOTH Android Phones/Tablets AND Android TV / Google TV.
 * - On TV: locks landscape fullscreen with pure D-pad remote control.
 * - On Phone/Tablet: natural touch orientation (rotates automatically for fullscreen video).
 */
class MainActivity : AppCompatActivity() {

    private lateinit var rootLayout: FrameLayout
    private var webView: WebView? = null
    private var customFullscreenView: View? = null
    private var customViewCallback: WebChromeClient.CustomViewCallback? = null
    private lateinit var loadingOverlay: LinearLayout
    private lateinit var statusText: TextView
    private lateinit var retryButton: Button
    private val handler = Handler(Looper.getMainLooper())
    private val appUrl = "https://mfbbezgdvm.onrender.com/"
    private var isTvDevice = false
    private var webFullscreenActive = false
    private var retryScheduled = false
    private var pageLoadedOnce = false

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        isTvDevice = detectTvDevice()
        requestedOrientation = if (isTvDevice) {
            ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
        } else {
            ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
        }

        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        val bgColor = Color.parseColor("#091326")
        rootLayout = FrameLayout(this).apply {
            setBackgroundColor(bgColor)
        }

        loadingOverlay = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setBackgroundColor(bgColor)
            setPadding(48, 48, 48, 48)

            val spinner = ProgressBar(context).apply {
                isIndeterminate = true
            }
            val title = TextView(context).apply {
                text = "Fahim Official Smart Live TV"
                textSize = 20f
                setTextColor(Color.WHITE)
                gravity = Gravity.CENTER
                setPadding(0, 28, 0, 12)
            }
            statusText = TextView(context).apply {
                text = "লাইভ টিভি চালু হচ্ছে..."
                textSize = 14f
                setTextColor(Color.parseColor("#CBD5E1"))
                gravity = Gravity.CENTER
                setPadding(0, 0, 0, 24)
            }
            retryButton = Button(context).apply {
                text = "আবার চেষ্টা করুন"
                visibility = View.GONE
                setOnClickListener {
                    visibility = View.GONE
                    statusText.text = "পুনরায় চালু হচ্ছে..."
                    loadAppUrl()
                }
            }
            addView(spinner)
            addView(title)
            addView(statusText)
            addView(retryButton)
        }

        val createdWebView = createSafeWebView(bgColor)
        if (createdWebView != null) {
            webView = createdWebView
            rootLayout.addView(
                createdWebView,
                FrameLayout.LayoutParams(
                    FrameLayout.LayoutParams.MATCH_PARENT,
                    FrameLayout.LayoutParams.MATCH_PARENT
                )
            )
        } else {
            // Friendly fallback if Android System WebView is missing or disabled on the phone
            statusText.text = "এই ফোনে WebView আপডেট নেই। ব্রাউজারে ওপেন করতে নিচে চাপুন।"
            retryButton.text = "ব্রাউজারে ওপেন করুন"
            retryButton.visibility = View.VISIBLE
            retryButton.setOnClickListener {
                openExternalUrl(appUrl)
            }
        }

        rootLayout.addView(
            loadingOverlay,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        )

        // CRITICAL: Always call setContentView BEFORE touching WindowInsetsController on Android 11+
        setContentView(rootLayout)

        if (isTvDevice) {
            rootLayout.post { hideSystemBarsSafely() }
        }

        if (webView != null) {
            webView?.requestFocus()
            loadAppUrl()
        }
    }

    private fun detectTvDevice(): Boolean {
        return try {
            val uiModeManager = getSystemService(Context.UI_MODE_SERVICE) as? UiModeManager
            uiModeManager?.currentModeType == Configuration.UI_MODE_TYPE_TELEVISION
        } catch (_: Throwable) {
            false
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun createSafeWebView(bgColor: Int): WebView? {
        return try {
            WebView(this).apply {
                setBackgroundColor(bgColor)
                isFocusable = true
                isFocusableInTouchMode = true
                overScrollMode = View.OVER_SCROLL_NEVER

                settings.apply {
                    javaScriptEnabled = true
                    domStorageEnabled = true
                    databaseEnabled = true
                    mediaPlaybackRequiresUserGesture = false
                    loadWithOverviewMode = true
                    useWideViewPort = true
                    setSupportZoom(false)
                    builtInZoomControls = false
                    displayZoomControls = false
                    cacheMode = WebSettings.LOAD_DEFAULT
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                        mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
                    }
                    if (isTvDevice) {
                        userAgentString = "$userAgentString Android TV Leanback"
                    }
                }

                addJavascriptInterface(object {
                    @JavascriptInterface
                    fun setFullscreen(enabled: Boolean) {
                        runOnUiThread {
                            if (isFinishing || isDestroyed) return@runOnUiThread
                            webFullscreenActive = enabled
                            if (isTvDevice) {
                                hideSystemBarsSafely()
                                return@runOnUiThread
                            }
                            if (enabled) {
                                requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                                rootLayout.post { hideSystemBarsSafely() }
                            } else if (customFullscreenView == null) {
                                requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
                                rootLayout.post { showSystemBarsSafely() }
                            }
                        }
                    }
                }, "FahimApp")

                webViewClient = object : WebViewClient() {
                    override fun shouldOverrideUrlLoading(
                        view: WebView?,
                        request: WebResourceRequest?
                    ): Boolean {
                        val uri = request?.url ?: return false
                        val scheme = uri.scheme?.lowercase() ?: return false
                        if (scheme == "http" || scheme == "https") {
                            val host = uri.host?.lowercase() ?: ""
                            // Keep app links inside WebView; hand off WhatsApp / Play / external APK downloads cleanly
                            if (host == "wa.me" || host.endsWith(".whatsapp.com") || host == "github.com") {
                                openExternalUrl(uri.toString())
                                return true
                            }
                            return false
                        }
                        // Handle tel:, mailto:, intent:, etc.
                        openExternalUrl(uri.toString())
                        return true
                    }

                    override fun onPageFinished(view: WebView?, url: String?) {
                        super.onPageFinished(view, url)
                        pageLoadedOnce = true
                        loadingOverlay.visibility = View.GONE
                        retryButton.visibility = View.GONE
                        retryScheduled = false
                    }

                    override fun onReceivedError(
                        view: WebView?,
                        request: WebResourceRequest?,
                        error: WebResourceError?
                    ) {
                        super.onReceivedError(view, request, error)
                        if (request?.isForMainFrame == true && !pageLoadedOnce) {
                            statusText.text = "সার্ভার চালু হচ্ছে... একটু অপেক্ষা করুন"
                            retryButton.visibility = View.VISIBLE
                            loadingOverlay.visibility = View.VISIBLE
                            scheduleRetry()
                        }
                    }

                    override fun onRenderProcessGone(
                        view: WebView?,
                        detail: RenderProcessGoneDetail?
                    ): Boolean {
                        if (!isFinishing && !isDestroyed) {
                            recreate()
                        }
                        return true
                    }
                }

                webChromeClient = object : WebChromeClient() {
                    override fun onShowCustomView(view: View?, callback: CustomViewCallback?) {
                        if (view == null) return
                        if (customFullscreenView != null) {
                            callback?.onCustomViewHidden()
                            return
                        }
                        customFullscreenView = view
                        customViewCallback = callback
                        rootLayout.addView(
                            view,
                            FrameLayout.LayoutParams(
                                FrameLayout.LayoutParams.MATCH_PARENT,
                                FrameLayout.LayoutParams.MATCH_PARENT
                            )
                        )
                        requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                        rootLayout.post { hideSystemBarsSafely() }
                    }

                    override fun onHideCustomView() {
                        exitFullscreenVideo()
                    }
                }
            }
        } catch (_: Throwable) {
            null
        }
    }

    private fun exitFullscreenVideo() {
        val fsView = customFullscreenView ?: return
        try {
            rootLayout.removeView(fsView)
        } catch (_: Throwable) {
            // Already detached
        }
        customFullscreenView = null
        customViewCallback?.onCustomViewHidden()
        customViewCallback = null
        if (!isTvDevice) {
            requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
            rootLayout.post { showSystemBarsSafely() }
        }
    }

    private fun loadAppUrl() {
        try {
            webView?.loadUrl(appUrl)
        } catch (_: Throwable) {
            statusText.text = "ইন্টারনেট সংযোগ চেক করে আবার চেষ্টা করুন"
            retryButton.visibility = View.VISIBLE
            loadingOverlay.visibility = View.VISIBLE
        }
    }

    private fun openExternalUrl(rawUrl: String) {
        try {
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse(rawUrl)).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            startActivity(intent)
        } catch (_: Throwable) {
            // No handler installed on this device
        }
    }

    private fun scheduleRetry() {
        if (retryScheduled) return
        retryScheduled = true
        handler.postDelayed({
            retryScheduled = false
            if (!isFinishing && !isDestroyed && !pageLoadedOnce) {
                loadAppUrl()
            }
        }, 5000)
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        val activeWebView = webView
        if (isTvDevice && activeWebView != null && event.action == KeyEvent.ACTION_DOWN) {
            val mappedJs = when (event.keyCode) {
                KeyEvent.KEYCODE_DPAD_UP -> "ArrowUp"
                KeyEvent.KEYCODE_DPAD_DOWN -> "ArrowDown"
                KeyEvent.KEYCODE_DPAD_LEFT -> "ArrowLeft"
                KeyEvent.KEYCODE_DPAD_RIGHT -> "ArrowRight"
                KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER -> "Enter"
                KeyEvent.KEYCODE_CHANNEL_UP -> "ChannelUp"
                KeyEvent.KEYCODE_CHANNEL_DOWN -> "ChannelDown"
                KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE -> "MediaPlayPause"
                KeyEvent.KEYCODE_INFO -> "Info"
                else -> null
            }

            if (mappedJs != null) {
                activeWebView.evaluateJavascript(
                    "window.dispatchEvent(new KeyboardEvent('keydown',{key:'$mappedJs',bubbles:true,cancelable:true}));",
                    null
                )
                return true
            }
        }

        if (event.action == KeyEvent.ACTION_DOWN && event.keyCode == KeyEvent.KEYCODE_BACK) {
            if (customFullscreenView != null) {
                exitFullscreenVideo()
                return true
            }
            if (webFullscreenActive && activeWebView != null) {
                activeWebView.evaluateJavascript(
                    "window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));",
                    null
                )
                return true
            }
            if (activeWebView != null && activeWebView.canGoBack()) {
                activeWebView.goBack()
                return true
            }
        }

        return super.dispatchKeyEvent(event)
    }

    private fun hideSystemBarsSafely() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                window.setDecorFitsSystemWindows(false)
                window.insetsController?.let { controller ->
                    controller.hide(WindowInsets.Type.statusBars() or WindowInsets.Type.navigationBars())
                    controller.systemBarsBehavior =
                        WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                }
            } else {
                @Suppress("DEPRECATION")
                window.decorView.systemUiVisibility = (
                    View.SYSTEM_UI_FLAG_FULLSCREEN
                        or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                        or View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                        or View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                        or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                        or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                    )
            }
        } catch (_: Throwable) {
            // Safe fallback on OEM ROMs
        }
    }

    private fun showSystemBarsSafely() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                window.setDecorFitsSystemWindows(true)
                window.insetsController?.show(WindowInsets.Type.statusBars() or WindowInsets.Type.navigationBars())
            } else {
                @Suppress("DEPRECATION")
                window.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_VISIBLE
            }
        } catch (_: Throwable) {
            // Safe fallback on OEM ROMs
        }
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus && (isTvDevice || customFullscreenView != null || webFullscreenActive)) {
            rootLayout.post { hideSystemBarsSafely() }
        }
    }

    override fun onDestroy() {
        handler.removeCallbacksAndMessages(null)
        try {
            webView?.destroy()
        } catch (_: Throwable) {
            // Ignore teardown errors
        }
        webView = null
        super.onDestroy()
    }
}
