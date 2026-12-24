package com.aivideoagent.app

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Environment
import android.util.Log
import android.webkit.JavascriptInterface
import android.widget.Toast
import androidx.core.content.FileProvider
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.net.URL
import java.util.concurrent.ConcurrentHashMap

/**
 * JavaScript ↔ Kotlin bridge exposed as `window.AndroidBridge`.
 * Supports both Standalone On-Device mode (default) and optional Remote Server mode.
 */
class WebAppInterface(private val context: Context) {

    companion object {
        private const val TAG = "WebAppInterface"
        val localJobs = ConcurrentHashMap<String, JSONObject>()
    }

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
    fun isAndroid(): Boolean = true

    @JavascriptInterface
    fun isStandalone(): Boolean = getServerUrl().isBlank()

    @JavascriptInterface
    fun getServerUrl(): String {
        val prefs = context.getSharedPreferences("app_config", Context.MODE_PRIVATE)
        val saved = prefs.getString("server_url", null)
        return saved ?: BuildConfig.SERVER_URL
    }

    @JavascriptInterface
    fun setServerUrl(url: String) {
        context.getSharedPreferences("app_config", Context.MODE_PRIVATE)
            .edit().putString("server_url", url.trim().trimEnd('/')).apply()
        (context as? MainActivity)?.runOnUiThread {
            Toast.makeText(context, if (url.isBlank()) "Switched to Standalone Mode" else "Server URL updated", Toast.LENGTH_SHORT).show()
        }
    }

    @JavascriptInterface
    fun getGeminiApiKey(): String {
        val prefs = context.getSharedPreferences("app_config", Context.MODE_PRIVATE)
        val saved = prefs.getString("gemini_api_key", null)
        return if (!saved.isNullOrBlank()) saved else BuildConfig.GEMINI_API_KEY
    }

    @JavascriptInterface
    fun setGeminiApiKey(key: String) {
        context.getSharedPreferences("app_config", Context.MODE_PRIVATE)
            .edit().putString("gemini_api_key", key.trim()).apply()
    }

    @JavascriptInterface
    fun startLocalRender(jobId: String, aspectRatio: String, scenesJsonStr: String) {
        val initial = JSONObject().apply {
            put("jobId", jobId)
            put("status", "processing")
            put("progress", 5)
            put("statusMessage", "Starting on-device renderer...")
        }
        localJobs[jobId] = initial
        VideoProcessingService.start(context)

        Thread {
            try {
                val scenes = JSONArray(scenesJsonStr)
                val videoUrl = LocalVideoRenderer.render(
                    context = context,
                    jobId = jobId,
                    aspectRatio = aspectRatio,
                    scenesJson = scenes
                ) { pct, msg ->
                    val state = JSONObject().apply {
                        put("jobId", jobId)
                        put("status", if (pct >= 100) "completed" else "processing")
                        put("progress", pct)
                        put("statusMessage", msg)
                    }
                    localJobs[jobId] = state
                    VideoProcessingService.updateProgress(context, pct, msg)
                }

                localJobs[jobId] = JSONObject().apply {
                    put("jobId", jobId)
                    put("status", "completed")
                    put("progress", 100)
                    put("statusMessage", "Video ready!")
                    put("videoUrl", videoUrl)
                }
                VideoProcessingService.stop(context)
            } catch (e: Exception) {
                Log.e(TAG, "Local render failed", e)
                localJobs[jobId] = JSONObject().apply {
                    put("jobId", jobId)
                    put("status", "failed")
                    put("progress", 0)
                    put("error", e.message ?: "Render failed")
                }
                VideoProcessingService.stop(context)
            }
        }.start()
    }

    @JavascriptInterface
    fun getLocalJobStatus(jobId: String): String {
        return localJobs[jobId]?.toString()
            ?: JSONObject().apply {
                put("status", "failed")
                put("error", "Job not found")
            }.toString()
    }

    @JavascriptInterface
    fun listLocalHistory(): String {
        val dir = File(context.filesDir, "output")
        val arr = JSONArray()
        if (dir.exists()) {
            dir.listFiles { f -> f.extension.equals("mp4", ignoreCase = true) }
                ?.sortedByDescending { it.lastModified() }
                ?.take(30)
                ?.forEach { file ->
                    arr.put(JSONObject().apply {
                        put("filename", file.name)
                        put("videoUrl", "/output/${file.name}")
                        put("size", file.length())
                        put("createdAt", file.lastModified())
                    })
                }
        }
        return arr.toString()
    }

    @JavascriptInterface
    fun deleteLocalVideo(filename: String): Boolean {
        val safeName = File(filename).name
        val file = File(File(context.filesDir, "output"), safeName)
        return file.exists() && file.delete()
    }

    @JavascriptInterface
    fun vibrate(durationMs: Long) {
        try {
            val vibrator = if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.S) {
                val vm = context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as android.os.VibratorManager
                vm.defaultVibrator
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

    @JavascriptInterface
    fun downloadVideo(relativePath: String) {
        Thread {
            try {
                val fileName = relativePath.substringAfterLast("/")
                val localFile = File(File(context.filesDir, "output"), fileName)
                val moviesDir = File(
                    Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_MOVIES),
                    "AIVideoAgent"
                ).apply { mkdirs() }
                val outputFile = File(moviesDir, fileName)

                if (localFile.exists()) {
                    localFile.copyTo(outputFile, overwrite = true)
                } else {
                    val serverUrl = getServerUrl()
                    val fullUrl = if (relativePath.startsWith("http")) relativePath else "$serverUrl$relativePath"
                    URL(fullUrl).openStream().use { input ->
                        FileOutputStream(outputFile).use { out -> input.copyTo(out) }
                    }
                }

                (context as? MainActivity)?.runOnUiThread {
                    Toast.makeText(context, "✅ Saved to Movies/AIVideoAgent/$fileName", Toast.LENGTH_LONG).show()
                }
            } catch (e: Exception) {
                Log.e(TAG, "Download failed: ${e.message}", e)
                (context as? MainActivity)?.runOnUiThread {
                    Toast.makeText(context, "❌ Save failed: ${e.message}", Toast.LENGTH_LONG).show()
                }
            }
        }.start()
    }

    @JavascriptInterface
    fun shareVideo(relativePath: String) {
        Thread {
            try {
                val fileName = relativePath.substringAfterLast("/")
                val localFile = File(File(context.filesDir, "output"), fileName)
                val cacheFile = File(context.cacheDir, fileName)

                if (localFile.exists()) {
                    localFile.copyTo(cacheFile, overwrite = true)
                } else {
                    val serverUrl = getServerUrl()
                    val fullUrl = if (relativePath.startsWith("http")) relativePath else "$serverUrl$relativePath"
                    URL(fullUrl).openStream().use { input ->
                        FileOutputStream(cacheFile).use { out -> input.copyTo(out) }
                    }
                }

                val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", cacheFile)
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

    @JavascriptInterface
    fun getAppVersion(): String {
        return try {
            val pInfo = context.packageManager.getPackageInfo(context.packageName, 0)
            pInfo.versionName ?: "2.0.0"
        } catch (e: Exception) {
            "2.0.0"
        }
    }

    @JavascriptInterface
    fun getDeviceInfo(): String {
        return JSONObject().apply {
            put("manufacturer", android.os.Build.MANUFACTURER)
            put("model", android.os.Build.MODEL)
            put("sdkVersion", android.os.Build.VERSION.SDK_INT)
            put("appVersion", getAppVersion())
            put("mode", if (isStandalone()) "Standalone" else "Remote")
        }.toString()
    }
}
