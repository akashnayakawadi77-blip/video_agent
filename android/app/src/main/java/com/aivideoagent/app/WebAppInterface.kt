package com.aivideoagent.app

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Environment
import android.util.Log
import android.webkit.JavascriptInterface
import android.widget.Toast
import androidx.core.content.FileProvider
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.net.URL

/**
 * JavaScript ↔ Kotlin bridge.
 * Exposed to the WebView as `window.AndroidBridge`.
 *
 * Usage from JavaScript:
 *   AndroidBridge.showToast("Hello!");
 *   AndroidBridge.downloadVideo("/output/video.mp4");
 *   AndroidBridge.shareVideo("/output/video.mp4");
 *   AndroidBridge.getServerUrl();
 *   AndroidBridge.setServerUrl("https://my-ngrok.app");
 *   AndroidBridge.onPageLoaded();
 *   AndroidBridge.vibrate(100);
 */
class WebAppInterface(private val context: Context) {

    companion object {
        private const val TAG = "WebAppInterface"
    }

    private val activity get() = context as? MainActivity

    @JavascriptInterface
    fun showToast(message: String) {
        (context as? MainActivity)?.runOnUiThread {
            Toast.makeText(context, message, Toast.LENGTH_SHORT).show()
        }
    }

    @JavascriptInterface
    fun onPageLoaded() {
        Log.d(TAG, "Web page loaded successfully")
    }

    @JavascriptInterface
    fun getServerUrl(): String {
        val prefs = context.getSharedPreferences("app_config", Context.MODE_PRIVATE)
        return prefs.getString("server_url", BuildConfig.SERVER_URL) ?: BuildConfig.SERVER_URL
    }

    @JavascriptInterface
    fun setServerUrl(url: String) {
        context.getSharedPreferences("app_config", Context.MODE_PRIVATE)
            .edit().putString("server_url", url).apply()
        (context as? MainActivity)?.runOnUiThread {
            Toast.makeText(context, "Server URL updated", Toast.LENGTH_SHORT).show()
        }
    }

    @JavascriptInterface
    fun vibrate(durationMs: Long) {
        try {
            val vibrator = if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.S) {
                val vibratorManager = context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as android.os.VibratorManager
                vibratorManager.defaultVibrator
            } else {
                @Suppress("DEPRECATION")
                context.getSystemService(Context.VIBRATOR_SERVICE) as android.os.Vibrator
            }
            if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O) {
                vibrator.vibrate(android.os.VibrationEffect.createOneShot(durationMs, android.os.VibrationEffect.DEFAULT_AMPLITUDE))
            } else {
                @Suppress("DEPRECATION")
                vibrator.vibrate(durationMs)
            }
        } catch (e: Exception) {
            Log.w(TAG, "Vibrate failed: ${e.message}")
        }
    }

    /**
     * Download a video from the server and save to Movies/AIVideoAgent/
     * @param relativePath e.g. "/output/video_abc123.mp4"
     */
    @JavascriptInterface
    fun downloadVideo(relativePath: String) {
        Thread {
            try {
                val serverUrl = getServerUrl()
                val fullUrl = "$serverUrl$relativePath"
                Log.d(TAG, "Downloading video: $fullUrl")

                val url = URL(fullUrl)
                val connection = url.openConnection()
                connection.connect()

                val fileName = relativePath.substringAfterLast("/")
                val moviesDir = File(
                    Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_MOVIES),
                    "AIVideoAgent"
                )
                moviesDir.mkdirs()

                val outputFile = File(moviesDir, fileName)
                val inputStream = connection.getInputStream()
                val outputStream = FileOutputStream(outputFile)
                
                inputStream.copyTo(outputStream)
                outputStream.close()
                inputStream.close()

                // Notify media scanner
                val intent = Intent(Intent.ACTION_MEDIA_SCANNER_SCAN_FILE)
                intent.data = Uri.fromFile(outputFile)
                context.sendBroadcast(intent)

                (context as? MainActivity)?.runOnUiThread {
                    Toast.makeText(context, "✅ Saved to Movies/AIVideoAgent/$fileName", Toast.LENGTH_LONG).show()
                }

                Log.d(TAG, "Video saved: ${outputFile.absolutePath}")
            } catch (e: Exception) {
                Log.e(TAG, "Download failed: ${e.message}", e)
                (context as? MainActivity)?.runOnUiThread {
                    Toast.makeText(context, "❌ Download failed: ${e.message}", Toast.LENGTH_LONG).show()
                }
            }
        }.start()
    }

    /**
     * Share a video via Android share sheet.
     * @param relativePath e.g. "/output/video_abc123.mp4"
     */
    @JavascriptInterface
    fun shareVideo(relativePath: String) {
        Thread {
            try {
                val serverUrl = getServerUrl()
                val fullUrl = "$serverUrl$relativePath"
                val fileName = relativePath.substringAfterLast("/")

                // Download to cache first
                val url = URL(fullUrl)
                val cacheFile = File(context.cacheDir, fileName)
                val inputStream = url.openStream()
                val outputStream = FileOutputStream(cacheFile)
                inputStream.copyTo(outputStream)
                outputStream.close()
                inputStream.close()

                val uri = FileProvider.getUriForFile(
                    context,
                    "${context.packageName}.fileprovider",
                    cacheFile
                )

                val shareIntent = Intent(Intent.ACTION_SEND).apply {
                    type = "video/mp4"
                    putExtra(Intent.EXTRA_STREAM, uri)
                    putExtra(Intent.EXTRA_SUBJECT, "AI Video Agent - Generated Video")
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                }

                (context as? MainActivity)?.runOnUiThread {
                    context.startActivity(Intent.createChooser(shareIntent, "Share Video"))
                }
            } catch (e: Exception) {
                Log.e(TAG, "Share failed: ${e.message}", e)
                (context as? MainActivity)?.runOnUiThread {
                    Toast.makeText(context, "❌ Share failed: ${e.message}", Toast.LENGTH_LONG).show()
                }
            }
        }.start()
    }

    /**
     * Get the app version
     */
    @JavascriptInterface
    fun getAppVersion(): String {
        return try {
            val pInfo = context.packageManager.getPackageInfo(context.packageName, 0)
            pInfo.versionName ?: "1.0.0"
        } catch (e: Exception) {
            "1.0.0"
        }
    }

    /**
     * Check if running on Android (for feature detection in JS)
     */
    @JavascriptInterface
    fun isAndroid(): Boolean = true

    /**
     * Get device info for debugging
     */
    @JavascriptInterface
    fun getDeviceInfo(): String {
        return JSONObject().apply {
            put("manufacturer", android.os.Build.MANUFACTURER)
            put("model", android.os.Build.MODEL)
            put("sdkVersion", android.os.Build.VERSION.SDK_INT)
            put("appVersion", getAppVersion())
        }.toString()
    }
}
