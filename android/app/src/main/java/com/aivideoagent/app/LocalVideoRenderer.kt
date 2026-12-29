package com.aivideoagent.app

import android.content.ContentValues
import android.content.Context
import android.graphics.*
import android.media.*
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import android.util.Base64
import android.util.Log
import org.json.JSONArray
import java.io.File
import java.io.FileInputStream
import java.net.HttpURLConnection
import java.net.URL
import java.nio.ByteBuffer
import kotlin.math.max
import kotlin.math.min

/**
 * On-device hardware-accelerated video renderer using Android MediaCodec + MediaMuxer.
 * Fixes audio/video interleaving by buffering AAC packets until both tracks are added,
 * and enforces exact 24fps monotonic presentation timestamps.
 */
object LocalVideoRenderer {

    private const val TAG = "LocalVideoRenderer"
    private const val FPS = 24
    private const val VIDEO_BITRATE = 4_000_000
    private const val AUDIO_SAMPLE_RATE = 24000
    private const val AUDIO_BITRATE = 96_000

    data class SceneInput(
        val bitmap: Bitmap,
        val durationSec: Int,
        val motion: String,
        val pcmBytes: ByteArray? // 24kHz 16-bit mono PCM
    )

    private data class EncodedPacket(
        val data: ByteArray,
        val size: Int,
        val ptsUs: Long,
        val flags: Int
    )

    fun render(
        context: Context,
        jobId: String,
        aspectRatio: String,
        scenesJson: JSONArray,
        onProgress: (Int, String) -> Unit
    ): String {
        val (width, height) = when (aspectRatio) {
            "9:16" -> 720 to 1280
            "1:1" -> 1080 to 1080
            else -> 1280 to 720
        }

        onProgress(10, "Preparing ${scenesJson.length()} scene(s)...")

        val scenes = mutableListOf<SceneInput>()
        for (i in 0 until scenesJson.length()) {
            val obj = scenesJson.getJSONObject(i)
            var duration = max(2, min(60, obj.optInt("duration", 5)))
            val motion = obj.optString("motion", "cinematic")
            val imgData = obj.optString("imageBase64", "")
            val imgUrl = obj.optString("imageUrl", "")
            val title = obj.optString("title", "Scene ${i + 1}")

            onProgress(12 + (i * 8 / max(1, scenesJson.length())), "Loading image for scene ${i + 1}/${scenesJson.length()}...")

            var bitmap = decodeBitmap(imgData, width, height)
            if (bitmap == null && imgUrl.isNotBlank()) {
                bitmap = downloadBitmap(imgUrl, width, height)
            }
            if (bitmap == null) {
                bitmap = createPlaceholderBitmap(width, height, title)
            }

            // Support multi-character audioClips array (with 0.25s pause between speakers)
            val clipsArray = obj.optJSONArray("audioClips")
            val pcm: ByteArray? = if (clipsArray != null && clipsArray.length() > 0) {
                val outStream = java.io.ByteArrayOutputStream()
                val pauseBytes = ByteArray((AUDIO_SAMPLE_RATE * 2) / 4) // 0.25s silence
                for (c in 0 until clipsArray.length()) {
                    val clipB64 = clipsArray.optString(c, "")
                    val clipPcm = if (clipB64.isNotEmpty()) decodeAudioToPcm24k(clipB64) else null
                    if (clipPcm != null && clipPcm.isNotEmpty()) {
                        if (outStream.size() > 0) outStream.write(pauseBytes)
                        outStream.write(clipPcm)
                    }
                }
                val combined = outStream.toByteArray()
                if (combined.isNotEmpty()) combined else null
            } else {
                val audioBase64 = obj.optString("audioBase64", "")
                if (audioBase64.isNotEmpty()) decodeAudioToPcm24k(audioBase64) else null
            }

            // Auto-extend scene duration if multi-character audio exceeds requested duration
            if (pcm != null && pcm.isNotEmpty()) {
                val audioSec = kotlin.math.ceil(pcm.size.toDouble() / (AUDIO_SAMPLE_RATE * 2)).toInt() + 1
                if (audioSec > duration) duration = min(60, audioSec)
            }
            scenes.add(SceneInput(bitmap, duration, motion, pcm))
        }

        val hasAnyAudio = scenes.any { it.pcmBytes != null && it.pcmBytes.isNotEmpty() }
        val outputDir = File(context.filesDir, "output").apply { mkdirs() }
        val outFile = File(outputDir, "video_${jobId}.mp4")

        encodeScenesToMp4(
            scenes = scenes,
            width = width,
            height = height,
            hasAudio = hasAnyAudio,
            outFile = outFile,
            onProgress = onProgress
        )

        scenes.forEach { it.bitmap.recycle() }
        saveToGallery(context, outFile)

        onProgress(100, "Video ready!")
        return "/output/${outFile.name}"
    }

    private fun downloadBitmap(imageUrl: String, targetW: Int, targetH: Int): Bitmap? {
        for (attempt in 1..2) {
            try {
                val conn = (URL(imageUrl).openConnection() as HttpURLConnection).apply {
                    connectTimeout = 15_000
                    readTimeout = 25_000
                    setRequestProperty("User-Agent", "Mozilla/5.0 (Android) AIVideoAgent/3.0")
                    instanceFollowRedirects = true
                }
                if (conn.responseCode == HttpURLConnection.HTTP_OK) {
                    val bytes = conn.inputStream.use { it.readBytes() }
                    conn.disconnect()
                    if (bytes.size > 1000) {
                        val opts = BitmapFactory.Options().apply { inJustDecodeBounds = true }
                        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, opts)
                        var sampleSize = 1
                        while (opts.outWidth / sampleSize > targetW * 2 && opts.outHeight / sampleSize > targetH * 2) {
                            sampleSize *= 2
                        }
                        val bmp = BitmapFactory.decodeByteArray(
                            bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = sampleSize }
                        )
                        if (bmp != null) return bmp
                    }
                } else {
                    conn.disconnect()
                }
            } catch (e: Exception) {
                Log.w(TAG, "Image download attempt $attempt failed: ${e.message}")
            }
        }
        return null
    }

    private fun decodeBitmap(dataUrlOrBase64: String, targetW: Int, targetH: Int): Bitmap? {
        if (dataUrlOrBase64.isBlank()) return null
        return try {
            val clean = dataUrlOrBase64.substringAfter("base64,", dataUrlOrBase64)
            val bytes = Base64.decode(clean, Base64.DEFAULT)
            val opts = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, opts)
            var sampleSize = 1
            while (opts.outWidth / sampleSize > targetW * 2 && opts.outHeight / sampleSize > targetH * 2) {
                sampleSize *= 2
            }
            BitmapFactory.decodeByteArray(
                bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = sampleSize }
            )
        } catch (e: Exception) {
            Log.w(TAG, "Bitmap decode failed: ${e.message}")
            null
        }
    }

    private fun createPlaceholderBitmap(w: Int, h: Int, title: String): Bitmap {
        val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bmp)
        val paint = Paint().apply {
            shader = LinearGradient(
                0f, 0f, w.toFloat(), h.toFloat(),
                intArrayOf(0xFF1A0A2E.toInt(), 0xFF3B1D7A.toInt(), 0xFF0D0A1A.toInt()),
                null, Shader.TileMode.CLAMP
            )
        }
        canvas.drawRect(0f, 0f, w.toFloat(), h.toFloat(), paint)
        val textPaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.WHITE
            textSize = w * 0.042f
            typeface = Typeface.DEFAULT_BOLD
        }
        val maxTextW = (w * 0.8f).toInt()
        val layout = StaticLayout.Builder.obtain(title.take(120), 0, min(title.length, 120), textPaint, maxTextW)
            .setAlignment(Layout.Alignment.ALIGN_CENTER)
            .build()
        canvas.save()
        canvas.translate((w - maxTextW) / 2f, (h - layout.height) / 2f)
        layout.draw(canvas)
        canvas.restore()
        return bmp
    }

    private fun decodeAudioToPcm24k(audioBase64: String): ByteArray? {
        return try {
            val clean = audioBase64.substringAfter("base64,", audioBase64)
            val raw = Base64.decode(clean, Base64.DEFAULT)
            if (raw.size > 44 && raw[0] == 'R'.code.toByte() && raw[1] == 'I'.code.toByte()) {
                raw.copyOfRange(44, raw.size)
            } else {
                raw
            }
        } catch (e: Exception) {
            Log.w(TAG, "Audio decode failed: ${e.message}")
            null
        }
    }

    private fun encodeScenesToMp4(
        scenes: List<SceneInput>,
        width: Int,
        height: Int,
        hasAudio: Boolean,
        outFile: File,
        onProgress: (Int, String) -> Unit
    ) {
        val totalFrames = scenes.sumOf { it.durationSec * FPS }
        var renderedFrames = 0
        var encodedVideoFrames = 0L

        val videoFormat = MediaFormat.createVideoFormat(MediaFormat.MIMETYPE_VIDEO_AVC, width, height).apply {
            setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface)
            setInteger(MediaFormat.KEY_BIT_RATE, VIDEO_BITRATE)
            setInteger(MediaFormat.KEY_FRAME_RATE, FPS)
            setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 2)
        }

        val videoEncoder = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_VIDEO_AVC)
        videoEncoder.configure(videoFormat, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
        val inputSurface = videoEncoder.createInputSurface()
        videoEncoder.start()

        var audioEncoder: MediaCodec? = null
        if (hasAudio) {
            val audioFormat = MediaFormat.createAudioFormat(
                MediaFormat.MIMETYPE_AUDIO_AAC, AUDIO_SAMPLE_RATE, 1
            ).apply {
                setInteger(MediaFormat.KEY_AAC_PROFILE, MediaCodecInfo.CodecProfileLevel.AACObjectLC)
                setInteger(MediaFormat.KEY_BIT_RATE, AUDIO_BITRATE)
                setInteger(MediaFormat.KEY_MAX_INPUT_SIZE, 16384)
            }
            audioEncoder = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_AUDIO_AAC)
            audioEncoder.configure(audioFormat, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
            audioEncoder.start()
        }

        val muxer = MediaMuxer(outFile.absolutePath, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
        var videoTrackIndex = -1
        var audioTrackIndex = -1
        var muxerStarted = false

        // Buffer audio packets until both videoTrackIndex & audioTrackIndex are registered
        val pendingAudioPackets = mutableListOf<EncodedPacket>()
        val videoBufferInfo = MediaCodec.BufferInfo()
        val audioBufferInfo = MediaCodec.BufferInfo()

        fun tryStartMuxer() {
            if (!muxerStarted && videoTrackIndex >= 0 && (!hasAudio || audioTrackIndex >= 0)) {
                muxer.start()
                muxerStarted = true
                // Flush all buffered audio packets in exact timestamp order
                val writeInfo = MediaCodec.BufferInfo()
                for (pkt in pendingAudioPackets) {
                    writeInfo.set(0, pkt.size, pkt.ptsUs, pkt.flags)
                    muxer.writeSampleData(audioTrackIndex, ByteBuffer.wrap(pkt.data), writeInfo)
                }
                pendingAudioPackets.clear()
            }
        }

        fun drainVideo(endOfStream: Boolean) {
            if (endOfStream) videoEncoder.signalEndOfInputStream()
            while (true) {
                val outIdx = videoEncoder.dequeueOutputBuffer(videoBufferInfo, if (endOfStream) 10_000 else 0)
                when {
                    outIdx == MediaCodec.INFO_TRY_AGAIN_LATER -> {
                        if (!endOfStream) break
                    }
                    outIdx == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED -> {
                        videoTrackIndex = muxer.addTrack(videoEncoder.outputFormat)
                        tryStartMuxer()
                    }
                    outIdx >= 0 -> {
                        val buf = videoEncoder.getOutputBuffer(outIdx)
                        if (buf != null && videoBufferInfo.size > 0 &&
                            (videoBufferInfo.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG) == 0
                        ) {
                            if (muxerStarted) {
                                // Enforce exact monotonic 24fps presentation timestamps
                                val ptsUs = (encodedVideoFrames * 1_000_000L) / FPS
                                encodedVideoFrames++
                                videoBufferInfo.presentationTimeUs = ptsUs
                                buf.position(videoBufferInfo.offset)
                                buf.limit(videoBufferInfo.offset + videoBufferInfo.size)
                                muxer.writeSampleData(videoTrackIndex, buf, videoBufferInfo)
                            }
                        }
                        videoEncoder.releaseOutputBuffer(outIdx, false)
                        if ((videoBufferInfo.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) break
                    }
                }
            }
        }

        fun drainAudio(endOfStream: Boolean) {
            val enc = audioEncoder ?: return
            while (true) {
                val outIdx = enc.dequeueOutputBuffer(audioBufferInfo, if (endOfStream) 10_000 else 0)
                when {
                    outIdx == MediaCodec.INFO_TRY_AGAIN_LATER -> {
                        if (!endOfStream) break
                    }
                    outIdx == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED -> {
                        audioTrackIndex = muxer.addTrack(enc.outputFormat)
                        tryStartMuxer()
                    }
                    outIdx >= 0 -> {
                        val buf = enc.getOutputBuffer(outIdx)
                        if (buf != null && audioBufferInfo.size > 0 &&
                            (audioBufferInfo.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG) == 0
                        ) {
                            val bytes = ByteArray(audioBufferInfo.size)
                            buf.position(audioBufferInfo.offset)
                            buf.get(bytes)
                            if (muxerStarted) {
                                val writeInfo = MediaCodec.BufferInfo()
                                writeInfo.set(0, bytes.size, audioBufferInfo.presentationTimeUs, audioBufferInfo.flags)
                                muxer.writeSampleData(audioTrackIndex, ByteBuffer.wrap(bytes), writeInfo)
                            } else {
                                pendingAudioPackets.add(
                                    EncodedPacket(bytes, bytes.size, audioBufferInfo.presentationTimeUs, audioBufferInfo.flags)
                                )
                            }
                        }
                        enc.releaseOutputBuffer(outIdx, false)
                        if ((audioBufferInfo.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) break
                    }
                }
            }
        }

        try {
            if (hasAudio && audioEncoder != null) {
                onProgress(22, "Encoding voiceover audio...")
                var audioPtsUs = 0L
                val bytesPerSec = AUDIO_SAMPLE_RATE * 2
                for (scene in scenes) {
                    val targetBytes = scene.durationSec * bytesPerSec
                    val scenePcm = ByteArray(targetBytes)
                    val src = scene.pcmBytes
                    if (src != null && src.isNotEmpty()) {
                        System.arraycopy(src, 0, scenePcm, 0, min(src.size, targetBytes))
                    }
                    var offset = 0
                    while (offset < scenePcm.size) {
                        val inIdx = audioEncoder.dequeueInputBuffer(10_000)
                        if (inIdx >= 0) {
                            val inBuf = audioEncoder.getInputBuffer(inIdx)!!
                            inBuf.clear()
                            val chunk = min(inBuf.capacity(), scenePcm.size - offset)
                            inBuf.put(scenePcm, offset, chunk)
                            val samples = chunk / 2
                            audioEncoder.queueInputBuffer(inIdx, 0, chunk, audioPtsUs, 0)
                            audioPtsUs += (samples * 1_000_000L) / AUDIO_SAMPLE_RATE
                            offset += chunk
                        }
                        drainAudio(false)
                    }
                }
                val endIdx = audioEncoder.dequeueInputBuffer(10_000)
                if (endIdx >= 0) {
                    audioEncoder.queueInputBuffer(endIdx, 0, 0, audioPtsUs, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
                }
                drainAudio(true)
            }

            for ((sceneIdx, scene) in scenes.withIndex()) {
                val sceneFrames = scene.durationSec * FPS
                onProgress(
                    25 + ((sceneIdx * 70) / max(1, scenes.size)),
                    "Rendering scene ${sceneIdx + 1}/${scenes.size}..."
                )
                for (f in 0 until sceneFrames) {
                    val progress = f.toFloat() / max(1, sceneFrames - 1).toFloat()
                    val canvas = inputSurface.lockCanvas(null)
                    try {
                        drawKenBurnsFrame(canvas, scene.bitmap, width, height, progress, scene.motion)
                    } finally {
                        inputSurface.unlockCanvasAndPost(canvas)
                    }
                    drainVideo(false)
                    renderedFrames++
                    if (renderedFrames % FPS == 0) {
                        val pct = 25 + ((renderedFrames * 70) / max(1, totalFrames))
                        onProgress(min(95, pct), "Rendering video ($renderedFrames/$totalFrames frames)...")
                    }
                }
            }
            drainVideo(true)
        } finally {
            try { videoEncoder.stop() } catch (_: Exception) {}
            try { videoEncoder.release() } catch (_: Exception) {}
            try { inputSurface.release() } catch (_: Exception) {}
            try { audioEncoder?.stop() } catch (_: Exception) {}
            try { audioEncoder?.release() } catch (_: Exception) {}
            try { if (muxerStarted) muxer.stop() } catch (_: Exception) {}
            try { muxer.release() } catch (_: Exception) {}
        }
    }

    private fun drawKenBurnsFrame(
        canvas: Canvas,
        bitmap: Bitmap,
        canvasW: Int,
        canvasH: Int,
        progress: Float,
        motion: String
    ) {
        canvas.drawColor(Color.BLACK)
        val bmpW = bitmap.width.toFloat()
        val bmpH = bitmap.height.toFloat()
        val baseScale = max(canvasW / bmpW, canvasH / bmpH)

        val (zoom, panX, panY) = when (motion) {
            "zoom_out" -> Triple(1.18f - 0.16f * progress, 0f, 0f)
            "pan_left" -> Triple(1.15f, (0.5f - progress) * 0.08f * canvasW, 0f)
            "pan_right" -> Triple(1.15f, (progress - 0.5f) * 0.08f * canvasW, 0f)
            else -> Triple(1.0f + 0.16f * progress, (progress - 0.5f) * 0.04f * canvasW, (progress - 0.5f) * 0.02f * canvasH)
        }

        val finalScale = baseScale * zoom
        val matrix = Matrix().apply {
            postTranslate(-bmpW / 2f, -bmpH / 2f)
            postScale(finalScale, finalScale)
            postTranslate(canvasW / 2f + panX, canvasH / 2f + panY)
        }
        val paint = Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG)
        canvas.drawBitmap(bitmap, matrix, paint)
    }

    private fun saveToGallery(context: Context, sourceFile: File) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val values = ContentValues().apply {
                    put(MediaStore.Video.Media.DISPLAY_NAME, sourceFile.name)
                    put(MediaStore.Video.Media.MIME_TYPE, "video/mp4")
                    put(MediaStore.Video.Media.RELATIVE_PATH, "${Environment.DIRECTORY_MOVIES}/AIVideoAgent")
                }
                val uri = context.contentResolver.insert(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, values)
                if (uri != null) {
                    context.contentResolver.openOutputStream(uri)?.use { out ->
                        FileInputStream(sourceFile).use { input -> input.copyTo(out) }
                    }
                }
            } else {
                val dir = File(
                    Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_MOVIES),
                    "AIVideoAgent"
                ).apply { mkdirs() }
                sourceFile.copyTo(File(dir, sourceFile.name), overwrite = true)
            }
        } catch (e: Exception) {
            Log.w(TAG, "Gallery copy skipped: ${e.message}")
        }
    }
}
