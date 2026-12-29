package com.aivideoagent.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.DownloadManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import android.util.Log
import android.view.View
import android.view.WindowInsetsController
import android.webkit.*
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout
import androidx.webkit.WebViewAssetLoader
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.asRequestBody
import org.json.JSONObject
import java.io.File
import java.io.IOException

class MainActivity : AppCompatActivity() {

    companion object {
        private const val TAG = "AIVideoAgent"
    }

    private lateinit var webView: WebView
    private lateinit var progressBar: ProgressBar
    private lateinit var swipeRefresh: SwipeRefreshLayout
    private lateinit var errorView: View
    private lateinit var errorText: TextView

    private var serverUrl = BuildConfig.SERVER_URL
    private var fileUploadCallback: ValueCallback<Array<Uri>>? = null
    private val okHttpClient = OkHttpClient()
    private val timeoutHandler = Handler(Looper.getMainLooper())
    private var pageLoadedSuccessfully = false
    private val loadTimeoutRunnable = Runnable {
        if (!pageLoadedSuccessfully) {
            progressBar.visibility = View.GONE
            swipeRefresh.isRefreshing = false
            showError("Connection timed out.\nServer is not responding at:\n$serverUrl")
        }
    }

    // ─── File picker launcher ───────────────────────────────────────────
    private val filePickerLauncher = registerForActivityResult(
        ActivityResultContracts.GetMultipleContents()
    ) { uris ->
        if (uris.isNotEmpty()) {
            fileUploadCallback?.onReceiveValue(uris.toTypedArray())
        } else {
            fileUploadCallback?.onReceiveValue(null)
        }
        fileUploadCallback = null
    }

    // ─── Camera launcher ────────────────────────────────────────────────
    private var cameraPhotoUri: Uri? = null
    private val cameraLauncher = registerForActivityResult(
        ActivityResultContracts.TakePicture()
    ) { success ->
        if (success && cameraPhotoUri != null) {
            fileUploadCallback?.onReceiveValue(arrayOf(cameraPhotoUri!!))
        } else {
            fileUploadCallback?.onReceiveValue(null)
        }
        fileUploadCallback = null
    }

    // ─── Permission launcher ────────────────────────────────────────────
    private val permissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { permissions ->
        val allGranted = permissions.values.all { it }
        if (!allGranted) {
            Toast.makeText(this, "Some permissions were denied", Toast.LENGTH_SHORT).show()
        }
    }

    // ─── Lifecycle ──────────────────────────────────────────────────────

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        // Edge-to-edge immersive
        setupImmersiveMode()

        // Bind views
        webView = findViewById(R.id.webView)
        progressBar = findViewById(R.id.progressBar)
        swipeRefresh = findViewById(R.id.swipeRefresh)
        errorView = findViewById(R.id.errorView)
        errorText = findViewById(R.id.errorText)

        // Check for saved server URL (empty = Standalone On-Device Mode)
        val prefs = getSharedPreferences("app_config", MODE_PRIVATE)
        val savedUrl = prefs.getString("server_url", null)
        // Auto-migrate old dead tunnel/emulator URLs to Standalone Mode
        if (savedUrl != null && !savedUrl.contains("10.0.2.2") && !savedUrl.contains("trycloudflare.com")) {
            serverUrl = savedUrl
        } else if (savedUrl != null) {
            prefs.edit().remove("server_url").apply()
            serverUrl = ""
        }

        try {
            setupWebView()
            setupSwipeRefresh()
            loadServer()
        } catch (e: Exception) {
            Log.e(TAG, "WebView init failed", e)
            showError("Unable to initialize WebView: ${e.message}")
        }

        // Request permissions after UI is ready
        requestRequiredPermissions()

        // Modern back button handling
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (::webView.isInitialized && webView.canGoBack()) {
                    webView.goBack()
                } else {
                    isEnabled = false
                    onBackPressedDispatcher.onBackPressed()
                }
            }
        })
    }

    // ─── Immersive Mode ─────────────────────────────────────────────────

    private fun setupImmersiveMode() {
        androidx.core.view.WindowCompat.setDecorFitsSystemWindows(window, true)
        window.statusBarColor = 0xFF0B0914.toInt()
        window.navigationBarColor = 0xFF0B0914.toInt()
    }

    // ─── Permissions ────────────────────────────────────────────────────

    private fun requestRequiredPermissions() {
        val perms = mutableListOf<String>()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            perms.add(Manifest.permission.READ_MEDIA_IMAGES)
            perms.add(Manifest.permission.READ_MEDIA_VIDEO)
            perms.add(Manifest.permission.POST_NOTIFICATIONS)
        } else {
            perms.add(Manifest.permission.READ_EXTERNAL_STORAGE)
        }
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA)
            != PackageManager.PERMISSION_GRANTED) {
            perms.add(Manifest.permission.CAMERA)
        }
        if (perms.isNotEmpty()) {
            permissionLauncher.launch(perms.toTypedArray())
        }
    }

    // ─── WebView Setup ──────────────────────────────────────────────────

    @SuppressLint("SetJavaScriptEnabled")
    private fun setupWebView() {
        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = true
            allowContentAccess = true
            mediaPlaybackRequiresUserGesture = false
            mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
            cacheMode = WebSettings.LOAD_DEFAULT
            databaseEnabled = true
            setSupportMultipleWindows(false)
            javaScriptCanOpenWindowsAutomatically = true
            useWideViewPort = true
            loadWithOverviewMode = true
            builtInZoomControls = false
            displayZoomControls = false

            // Clean Chrome-compatible mobile user agent (strip "; wv" so sites don't ask for a new browser)
            userAgentString = userAgentString.replace("; wv)", ")").replace("; wv", "")
        }

        // Add JavaScript bridge
        webView.addJavascriptInterface(WebAppInterface(this), "AndroidBridge")

        val localOutputDir = File(filesDir, "output").apply { mkdirs() }
        val localSamplesDir = File(filesDir, "samples").apply { mkdirs() }
        // Copy bundled sample MP4s once so they can be streamed with HTTP 206 Range headers
        try {
            assets.list("www/samples")?.forEach { name ->
                val target = File(localSamplesDir, name)
                if (!target.exists()) {
                    assets.open("www/samples/$name").use { inp ->
                        target.outputStream().use { out -> inp.copyTo(out) }
                    }
                }
            }
        } catch (_: Exception) {}

        val assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .addPathHandler("/output/", WebViewAssetLoader.InternalStoragePathHandler(this, localOutputDir))
            .build()

        // WebView client for page loading
        webView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView?, request: WebResourceRequest?): WebResourceResponse? {
                val url = request?.url ?: return null
                if (url.host == "appassets.androidplatform.net") {
                    val path = url.path ?: ""
                    if (path.startsWith("/output/")) {
                        val file = File(localOutputDir, File(path).name)
                        if (file.exists()) {
                            return serveFileWithRange(file, request.requestHeaders["Range"])
                        }
                    }
                    if (path.startsWith("/samples/") || path.startsWith("/assets/www/samples/")) {
                        val file = File(localSamplesDir, File(path).name)
                        if (file.exists()) {
                            return serveFileWithRange(file, request.requestHeaders["Range"])
                        }
                    }
                    return assetLoader.shouldInterceptRequest(url)
                }
                return super.shouldInterceptRequest(view, request)
            }
            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val url = request?.url?.toString() ?: return false
                // Keep all HTTP/HTTPS navigation inside this WebView instead of opening an external browser
                if (url.startsWith("http://") || url.startsWith("https://")) {
                    return false
                }
                return try {
                    startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
                    true
                } catch (_: Exception) {
                    true
                }
            }
            override fun onPageStarted(view: WebView?, url: String?, favicon: android.graphics.Bitmap?) {
                pageLoadedSuccessfully = false
                progressBar.visibility = View.VISIBLE
                errorView.visibility = View.GONE
            }

            override fun onPageCommitVisible(view: WebView?, url: String?) {
                pageLoadedSuccessfully = true
                timeoutHandler.removeCallbacks(loadTimeoutRunnable)
                progressBar.visibility = View.GONE
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                pageLoadedSuccessfully = true
                timeoutHandler.removeCallbacks(loadTimeoutRunnable)
                progressBar.visibility = View.GONE
                swipeRefresh.isRefreshing = false
                // Inject mobile viewport meta + CSS overrides
                injectMobileCSS()
            }

            override fun onReceivedError(view: WebView?, request: WebResourceRequest?, error: WebResourceError?) {
                if (request?.isForMainFrame == true) {
                    timeoutHandler.removeCallbacks(loadTimeoutRunnable)
                    progressBar.visibility = View.GONE
                    swipeRefresh.isRefreshing = false
                    showError("Cannot connect to server.\nMake sure the backend is running on:\n$serverUrl")
                }
            }
        }

        // WebChrome client for file uploads & progress
        webView.webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(view: WebView?, newProgress: Int) {
                progressBar.progress = newProgress
                if (newProgress >= 50) {
                    pageLoadedSuccessfully = true
                    timeoutHandler.removeCallbacks(loadTimeoutRunnable)
                }
                if (newProgress == 100) {
                    progressBar.visibility = View.GONE
                }
            }

            override fun onShowFileChooser(
                webView: WebView?,
                filePathCallback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?
            ): Boolean {
                fileUploadCallback?.onReceiveValue(null)
                fileUploadCallback = filePathCallback
                showFilePickerDialog(fileChooserParams)
                return true
            }

            override fun onConsoleMessage(consoleMessage: ConsoleMessage?): Boolean {
                Log.d(TAG, "JS Console: ${consoleMessage?.message()}")
                return true
            }
        }

        // Enable downloads
        webView.setDownloadListener { url, _, contentDisposition, mimeType, contentLength ->
            downloadVideo(url, contentDisposition, mimeType)
        }
    }

    // ─── Swipe to Refresh ───────────────────────────────────────────────

    private fun setupSwipeRefresh() {
        swipeRefresh.setColorSchemeColors(
            0xFF8B5CF6.toInt(), // Purple
            0xFF6366F1.toInt(), // Indigo
            0xFF3B82F6.toInt()  // Blue
        )
        swipeRefresh.setOnRefreshListener {
            webView.reload()
        }
    }

    // ─── Load Server ────────────────────────────────────────────────────

    private fun loadServer() {
        pageLoadedSuccessfully = false
        errorView.visibility = View.GONE
        webView.visibility = View.VISIBLE
        if (serverUrl.isBlank()) {
            // Standalone On-Device Mode — loads bundled UI instantaneously with zero server dependency
            progressBar.visibility = View.GONE
            timeoutHandler.removeCallbacks(loadTimeoutRunnable)
            webView.loadUrl("https://appassets.androidplatform.net/assets/www/index.html")
            return
        }
        if (!isNetworkAvailable()) {
            showError("No internet connection.\nPlease check your network and try again.")
            return
        }
        progressBar.visibility = View.VISIBLE
        timeoutHandler.removeCallbacks(loadTimeoutRunnable)
        timeoutHandler.postDelayed(loadTimeoutRunnable, 30000)
        val headers = mapOf("ngrok-skip-browser-warning" to "true")
        webView.loadUrl(serverUrl, headers)
    }

    private fun serveFileWithRange(file: File, rangeHeader: String?): WebResourceResponse {
        val total = file.length()
        val mime = if (file.extension.equals("mp4", true)) "video/mp4" else "application/octet-stream"
        if (rangeHeader != null && rangeHeader.startsWith("bytes=")) {
            val parts = rangeHeader.removePrefix("bytes=").split("-")
            val start = parts.getOrNull(0)?.toLongOrNull() ?: 0L
            val end = parts.getOrNull(1)?.toLongOrNull()?.coerceAtMost(total - 1) ?: (total - 1)
            val len = (end - start + 1).coerceAtLeast(0L)
            val raf = java.io.RandomAccessFile(file, "r").apply { seek(start) }
            val stream = object : java.io.InputStream() {
                var remaining = len
                override fun read(): Int {
                    if (remaining <= 0) return -1
                    remaining--
                    return raf.read()
                }
                override fun read(b: ByteArray, off: Int, l: Int): Int {
                    if (remaining <= 0) return -1
                    val n = raf.read(b, off, minOf(l.toLong(), remaining).toInt())
                    if (n > 0) remaining -= n
                    return n
                }
                override fun close() = raf.close()
            }
            val headers = mapOf(
                "Accept-Ranges" to "bytes",
                "Content-Range" to "bytes $start-$end/$total",
                "Content-Length" to len.toString()
            )
            return WebResourceResponse(mime, null, 206, "Partial Content", headers, stream)
        }
        val headers = mapOf("Accept-Ranges" to "bytes", "Content-Length" to total.toString())
        return WebResourceResponse(mime, null, 200, "OK", headers, file.inputStream())
    }

    private fun isNetworkAvailable(): Boolean {
        val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        val network = cm.activeNetwork ?: return false
        val caps = cm.getNetworkCapabilities(network) ?: return false
        return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
    }

    // ─── Error View ─────────────────────────────────────────────────────

    private fun showError(message: String) {
        webView.visibility = View.GONE
        errorView.visibility = View.VISIBLE
        errorText.text = message
    }

    fun onRetryClick(view: View) {
        loadServer()
    }

    fun onChangeServerClick(view: View) {
        showServerConfigDialog()
    }

    // ─── Server Configuration ───────────────────────────────────────────

    private fun showServerConfigDialog() {
        val input = android.widget.EditText(this).apply {
            setText(serverUrl)
            hint = "http://your-server:8085"
            setPadding(48, 32, 48, 32)
        }

        AlertDialog.Builder(this)
            .setTitle("Server URL")
            .setMessage("Enter the URL of your AI Video Agent backend:")
            .setView(input)
            .setPositiveButton("Connect") { _, _ ->
                val newUrl = input.text.toString().trim().trimEnd('/')
                if (newUrl.isNotEmpty()) {
                    serverUrl = newUrl
                    getSharedPreferences("app_config", MODE_PRIVATE)
                        .edit().putString("server_url", serverUrl).apply()
                    loadServer()
                }
            }
            .setNegativeButton("Cancel", null)
            .show()
    }

    // ─── File Picker Dialog ─────────────────────────────────────────────

    private fun showFilePickerDialog(params: WebChromeClient.FileChooserParams?) {
        val acceptTypes = params?.acceptTypes ?: arrayOf("image/*", "video/*")
        val isImageOnly = acceptTypes.any { it.contains("image") } && !acceptTypes.any { it.contains("video") }

        if (isImageOnly && ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
            // Show camera or gallery choice
            AlertDialog.Builder(this)
                .setTitle("Add Image")
                .setItems(arrayOf("📷 Take Photo", "🖼️ Choose from Gallery")) { _, which ->
                    when (which) {
                        0 -> launchCamera()
                        1 -> filePickerLauncher.launch("image/*")
                    }
                }
                .setOnCancelListener {
                    fileUploadCallback?.onReceiveValue(null)
                    fileUploadCallback = null
                }
                .show()
        } else {
            // Open gallery for images and videos
            val mimeType = when {
                acceptTypes.any { it.contains("video") } && acceptTypes.any { it.contains("image") } -> "*/*"
                acceptTypes.any { it.contains("video") } -> "video/*"
                else -> "image/*"
            }
            filePickerLauncher.launch(mimeType)
        }
    }

    private fun launchCamera() {
        val photoFile = File.createTempFile("camera_", ".jpg", cacheDir)
        cameraPhotoUri = FileProvider.getUriForFile(this, "$packageName.fileprovider", photoFile)
        cameraLauncher.launch(cameraPhotoUri!!)
    }

    // ─── Download Handler ───────────────────────────────────────────────

    private fun downloadVideo(url: String, contentDisposition: String?, mimeType: String?) {
        try {
            val fileName = URLUtil.guessFileName(url, contentDisposition, mimeType)
                ?: "video_${System.currentTimeMillis()}.mp4"

            val request = DownloadManager.Request(Uri.parse(url)).apply {
                setTitle("AI Video Agent - Downloading")
                setDescription(fileName)
                setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                setDestinationInExternalPublicDir(Environment.DIRECTORY_MOVIES, "AIVideoAgent/$fileName")
                setMimeType(mimeType ?: "video/mp4")
            }

            val dm = getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
            dm.enqueue(request)
            Toast.makeText(this, "📥 Downloading: $fileName", Toast.LENGTH_SHORT).show()
        } catch (e: Exception) {
            Toast.makeText(this, "Download failed: ${e.message}", Toast.LENGTH_LONG).show()
        }
    }

    // ─── Inject Mobile CSS ──────────────────────────────────────────────

    private fun injectMobileCSS() {
        val css = """
            (function() {
                // Add viewport meta if missing
                if (!document.querySelector('meta[name="viewport"]')) {
                    var meta = document.createElement('meta');
                    meta.name = 'viewport';
                    meta.content = 'width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no';
                    document.head.appendChild(meta);
                }
                
                // Inject mobile-specific CSS overrides
                var style = document.createElement('style');
                style.textContent = `
                    /* Mobile Layout Fixes */
                    .app-container {
                        padding: 0.75rem !important;
                        max-width: 100% !important;
                    }
                    
                    .app-header {
                        flex-wrap: wrap !important;
                        gap: 0.5rem !important;
                        margin-bottom: 1rem !important;
                    }
                    
                    .app-header h1 {
                        font-size: 1.1rem !important;
                    }
                    
                    .subtitle {
                        font-size: 0.75rem !important;
                    }
                    
                    /* Tab navigation - scrollable on mobile */
                    .tab-nav {
                        overflow-x: auto !important;
                        -webkit-overflow-scrolling: touch !important;
                        scrollbar-width: none !important;
                        flex-wrap: nowrap !important;
                        gap: 0.3rem !important;
                        padding-bottom: 4px !important;
                    }
                    
                    .tab-nav::-webkit-scrollbar {
                        display: none !important;
                    }
                    
                    .tab-nav button {
                        white-space: nowrap !important;
                        font-size: 0.75rem !important;
                        padding: 0.5rem 0.75rem !important;
                        min-width: auto !important;
                        flex-shrink: 0 !important;
                    }
                    
                    /* Scene cards */
                    .scene-card, .group-card {
                        padding: 0.75rem !important;
                    }
                    
                    /* Side-by-side fields → stacked on mobile */
                    div[style*="display: flex"][style*="gap: 1rem"] {
                        flex-direction: column !important;
                    }
                    
                    /* Buttons - bigger touch targets */
                    button, select, input[type="file"] {
                        min-height: 44px !important;
                        font-size: 0.85rem !important;
                    }
                    
                    /* Video preview - full width */
                    video {
                        width: 100% !important;
                        max-height: 300px !important;
                        border-radius: 8px !important;
                    }
                    
                    /* Settings panel - full screen on mobile */
                    #settings-panel {
                        width: 100% !important;
                        max-width: 100% !important;
                    }
                    
                    /* Upload area - tap friendly */
                    .upload-zone, [class*="upload"], [class*="drop"] {
                        min-height: 100px !important;
                        font-size: 0.85rem !important;
                    }
                    
                    /* History grid */
                    .history-grid {
                        grid-template-columns: 1fr !important;
                    }
                    
                    /* Fix text overflow */
                    * {
                        word-break: break-word !important;
                    }
                    
                    /* Safe area padding for notched phones */
                    body {
                        padding-top: env(safe-area-inset-top) !important;
                        padding-bottom: env(safe-area-inset-bottom) !important;
                    }
                    
                    /* Hide refresh button (swipe-to-refresh instead) */
                    button[onclick*="reload"] {
                        display: none !important;
                    }
                `;
                document.head.appendChild(style);
                
                // Notify Android bridge that page is loaded
                if (window.AndroidBridge) {
                    window.AndroidBridge.onPageLoaded();
                }
            })();
        """.trimIndent()
        webView.evaluateJavascript(css, null)
    }
}
