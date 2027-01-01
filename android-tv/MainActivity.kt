package com.fahimofficial.smartlivetv

import android.annotation.SuppressLint
import android.graphics.Color
import android.os.Bundle
import android.view.KeyEvent
import android.view.View
import android.view.WindowManager
import android.webkit.WebChromeClient
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.appcompat.app.AppCompatActivity

/**
 * Native Android TV / Google TV shell with pure D-pad remote control (NO mouse mode).
 * Loads your Render-hosted Main Live TV viewer app (Admin software is completely separate).
 */
class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private val tvAppUrl = "https://fahim-official-smart-live-tv-tube.onrender.com/"

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        // Keep TV screen awake during live streaming & hide system bars
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        hideSystemBars()

        webView = WebView(this).apply {
            setBackgroundColor(Color.parseColor("#0B0D11"))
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
                cacheMode = WebSettings.LOAD_DEFAULT
                mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
                // Identify as Android TV so the app enables pure D-pad TV focus mode
                userAgentString = "$userAgentString Android TV Leanback"
            }

            webViewClient = WebViewClient()
            webChromeClient = WebChromeClient()
        }

        setContentView(webView)
        webView.requestFocus()
        webView.loadUrl(tvAppUrl)
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (event.action == KeyEvent.ACTION_DOWN) {
            // Forward TV remote D-pad, OK, Channel Up/Down, Play/Pause, Volume & Back cleanly to web app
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
                webView.evaluateJavascript(
                    "window.dispatchEvent(new KeyboardEvent('keydown',{key:'$mappedJs',bubbles:true,cancelable:true}));",
                    null
                )
                return true
            }

            if (event.keyCode == KeyEvent.KEYCODE_BACK) {
                // First let fullscreen player / open modals close via Escape
                webView.evaluateJavascript(
                    "(function(){var fs=document.fullscreenElement||document.documentElement.dataset.playerFullscreen==='true';var dlg=document.querySelector('[role=dialog],[aria-modal=true]');if(fs||dlg){window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));return 'HANDLED';}return 'PASS';})()",
                ) { result ->
                    if (result != "\"HANDLED\"" && webView.canGoBack()) {
                        webView.goBack()
                    } else if (result != "\"HANDLED\"") {
                        finish()
                    }
                }
                return true
            }
        }
        return super.dispatchKeyEvent(event)
    }

    private fun hideSystemBars() {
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

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) hideSystemBars()
    }

    override fun onDestroy() {
        webView.destroy()
        super.onDestroy()
    }
}
