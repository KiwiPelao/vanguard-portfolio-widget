package com.vanguard.portfoliowidget.data

import android.content.Context
import android.content.Intent
import android.net.Uri
import com.vanguard.portfoliowidget.BuildConfig
import com.vanguard.portfoliowidget.domain.AppJson
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.OkHttpClient
import okhttp3.Request
import java.util.concurrent.TimeUnit

data class AndroidUpdateInfo(
    val available: Boolean,
    val currentVersion: String,
    val latestVersion: String?,
    val notes: String?,
    val apkDownloadUrl: String?,
    val publishedAt: String?,
)

class GitHubApkUpdater(private val context: Context) {

    private val client = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(60, TimeUnit.SECONDS)
        .build()

    companion object {
        private const val RELEASES_URL =
            "https://api.github.com/repos/KiwiPelao/vanguard-portfolio-widget/releases?per_page=15"

        fun isNewerSemVer(current: String, candidate: String): Boolean {
            val cParts = current.removePrefix("v").removePrefix("android-v").split(".").map { it.toIntOrNull() ?: 0 }
            val nParts = candidate.removePrefix("v").removePrefix("android-v").split(".").map { it.toIntOrNull() ?: 0 }
            val maxLen = maxOf(cParts.size, nParts.size)
            for (i in 0 until maxLen) {
                val c = cParts.getOrElse(i) { 0 }
                val n = nParts.getOrElse(i) { 0 }
                if (n != c) return n > c
            }
            return false
        }
    }

    suspend fun checkForUpdate(): AndroidUpdateInfo = withContext(Dispatchers.IO) {
        val current = BuildConfig.VERSION_NAME
        val req = Request.Builder()
            .url(RELEASES_URL)
            .header("Accept", "application/vnd.github+json")
            .header("User-Agent", "VanguardPortfolioWidget-Android/$current")
            .build()
        client.newCall(req).execute().use { resp ->
            if (!resp.isSuccessful) {
                throw IllegalStateException("GitHub Releases HTTP ${resp.code}")
            }
            val arr = AppJson.parseToJsonElement(resp.body?.string().orEmpty()).jsonArray
            val latest = arr.map { it.jsonObject }.firstOrNull { obj ->
                val isDraft = obj["draft"]?.jsonPrimitive?.booleanOrNull == true
                val tag = obj["tag_name"]?.jsonPrimitive?.contentOrNull.orEmpty()
                !isDraft && tag.startsWith("android-v")
            } ?: return@withContext AndroidUpdateInfo(
                available = false,
                currentVersion = current,
                latestVersion = current,
                notes = null,
                apkDownloadUrl = null,
                publishedAt = null,
            )

            val tag = latest["tag_name"]?.jsonPrimitive?.contentOrNull.orEmpty()
            val candidateVer = tag.removePrefix("android-v")
            val apkUrl = latest["assets"]?.jsonArray?.map { it.jsonObject }?.firstOrNull { asset ->
                asset["name"]?.jsonPrimitive?.contentOrNull.orEmpty().endsWith(".apk")
            }?.get("browser_download_url")?.jsonPrimitive?.contentOrNull

            AndroidUpdateInfo(
                available = apkUrl != null && isNewerSemVer(current, candidateVer),
                currentVersion = current,
                latestVersion = candidateVer,
                notes = latest["body"]?.jsonPrimitive?.contentOrNull,
                apkDownloadUrl = apkUrl,
                publishedAt = latest["published_at"]?.jsonPrimitive?.contentOrNull,
            )
        }
    }

    fun openDownloadInBrowser(downloadUrl: String) {
        val intent = Intent(Intent.ACTION_VIEW, Uri.parse(downloadUrl)).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent)
    }
}
