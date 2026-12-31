package com.vanguard.portfoliowidget.data

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import com.google.android.gms.auth.api.identity.AuthorizationRequest
import com.google.android.gms.auth.api.identity.Identity
import com.google.android.gms.common.api.Scope
import com.vanguard.portfoliowidget.domain.AppJson
import com.vanguard.portfoliowidget.domain.PortfolioAnalytics
import com.vanguard.portfoliowidget.domain.PortfolioConfigV2
import com.vanguard.portfoliowidget.domain.PrettyJson
import com.vanguard.portfoliowidget.domain.parseOrMigrateConfigJson
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.time.Instant
import java.util.concurrent.TimeUnit

sealed class DriveAuthResult {
    data class Authorized(val accessToken: String) : DriveAuthResult()
    data class NeedsResolution(val pendingIntent: PendingIntent) : DriveAuthResult()
}

data class DriveSyncOutcome(
    val email: String?,
    val fileId: String,
    val lastSyncedAt: String,
    val config: PortfolioConfigV2,
)

class GoogleDriveSyncManager(
    private val context: Context,
    private val repository: PortfolioRepository,
) {
    companion object {
        private const val DRIVE_APPDATA_SCOPE = "https://www.googleapis.com/auth/drive.appdata"
        private const val EMAIL_SCOPE = "email"
        private const val DRIVE_FILES_URL = "https://www.googleapis.com/drive/v3/files"
        private const val DRIVE_UPLOAD_URL = "https://www.googleapis.com/upload/drive/v3/files"
        private const val PORTFOLIO_FILENAME = "portfolio.json"
    }

    private val http = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(20, TimeUnit.SECONDS)
        .build()

    private val authClient = Identity.getAuthorizationClient(context)

    suspend fun requestAuthorization(): DriveAuthResult {
        val request = AuthorizationRequest.builder()
            .setRequestedScopes(listOf(Scope(DRIVE_APPDATA_SCOPE), Scope(EMAIL_SCOPE)))
            .build()
        val result = authClient.authorize(request).await()
        return if (result.hasResolution() && result.pendingIntent != null) {
            DriveAuthResult.NeedsResolution(result.pendingIntent!!)
        } else {
            val token = result.accessToken
                ?: throw IllegalStateException("Google no devolvió un token de acceso.")
            DriveAuthResult.Authorized(token)
        }
    }

    fun extractTokenFromIntent(intent: Intent?): String? {
        if (intent == null) return null
        val authResult = authClient.getAuthorizationResultFromIntent(intent)
        return authResult.accessToken
    }

    private suspend fun fetchEmail(token: String): String? = withContext(Dispatchers.IO) {
        runCatching {
            val req = Request.Builder()
                .url("https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)")
                .header("Authorization", "Bearer $token")
                .build()
            http.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return@runCatching null
                val json = AppJson.parseToJsonElement(resp.body?.string().orEmpty()).jsonObject
                json["user"]?.jsonObject?.get("emailAddress")?.jsonPrimitive?.contentOrNull
            }
        }.getOrNull()
    }

    private suspend fun findPortfolioFileId(token: String): String? = withContext(Dispatchers.IO) {
        val req = Request.Builder()
            .url("$DRIVE_FILES_URL?spaces=appDataFolder&q=name%3D%27$PORTFOLIO_FILENAME%27%20and%20trashed%3Dfalse&fields=files(id,name)&pageSize=1")
            .header("Authorization", "Bearer $token")
            .build()
        http.newCall(req).execute().use { resp ->
            if (!resp.isSuccessful) {
                throw IllegalStateException("Error buscando en appDataFolder (HTTP ${resp.code})")
            }
            val root = AppJson.parseToJsonElement(resp.body?.string().orEmpty()).jsonObject
            root["files"]?.jsonArray?.firstOrNull()?.jsonObject?.get("id")?.jsonPrimitive?.contentOrNull
        }
    }

    private suspend fun downloadPortfolio(token: String, fileId: String): PortfolioConfigV2 =
        withContext(Dispatchers.IO) {
            val req = Request.Builder()
                .url("$DRIVE_FILES_URL/$fileId?alt=media")
                .header("Authorization", "Bearer $token")
                .build()
            http.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) {
                    throw IllegalStateException("Error descargando portfolio.json (HTTP ${resp.code})")
                }
                parseOrMigrateConfigJson(resp.body?.string().orEmpty()).config
            }
        }

    private suspend fun uploadPortfolio(
        token: String,
        existingFileId: String?,
        cfg: PortfolioConfigV2,
    ): String = withContext(Dispatchers.IO) {
        val jsonBytes = PrettyJson.encodeToString(PortfolioConfigV2.serializer(), cfg)
        val jsonMedia = "application/json; charset=utf-8".toMediaType()
        if (existingFileId != null) {
            val req = Request.Builder()
                .url("$DRIVE_UPLOAD_URL/$existingFileId?uploadType=media")
                .header("Authorization", "Bearer $token")
                .patch(jsonBytes.toRequestBody(jsonMedia))
                .build()
            http.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) {
                    throw IllegalStateException("Error actualizando portfolio.json (HTTP ${resp.code})")
                }
            }
            existingFileId
        } else {
            val meta = """{"name":"$PORTFOLIO_FILENAME","parents":["appDataFolder"],"mimeType":"application/json"}"""
            val body = MultipartBody.Builder()
                .setType("multipart/related".toMediaType())
                .addPart(meta.toRequestBody(jsonMedia))
                .addPart(jsonBytes.toRequestBody(jsonMedia))
                .build()
            val req = Request.Builder()
                .url("$DRIVE_UPLOAD_URL?uploadType=multipart&fields=id")
                .header("Authorization", "Bearer $token")
                .post(body)
                .build()
            http.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) {
                    throw IllegalStateException("Error creando portfolio.json (HTTP ${resp.code})")
                }
                val root = AppJson.parseToJsonElement(resp.body?.string().orEmpty()).jsonObject
                root["id"]?.jsonPrimitive?.contentOrNull
                    ?: throw IllegalStateException("Drive no devolvió fileId.")
            }
        }
    }

    suspend fun sync(token: String, direction: String = "auto"): DriveSyncOutcome {
        val local = repository.loadConfig()
        val email = fetchEmail(token)
        val (_, cachedFileId, _) = repository.getDriveMetadata()
        var fileId = cachedFileId ?: findPortfolioFileId(token)

        val finalCfg = when {
            direction == "upload" -> {
                fileId = uploadPortfolio(token, fileId, local)
                local
            }
            direction == "download" && fileId != null -> {
                repository.backupConfig(local)
                val remote = downloadPortfolio(token, fileId)
                repository.saveConfig(remote)
            }
            direction == "download" -> {
                throw IllegalStateException("No existe portfolio.json en tu cuenta Google.")
            }
            fileId != null -> {
                val remote = downloadPortfolio(token, fileId)
                val (winner, _) = PortfolioAnalytics.resolveConflict(local, remote)
                if (winner == "remote") {
                    repository.backupConfig(local)
                    repository.saveConfig(remote)
                } else {
                    uploadPortfolio(token, fileId, local)
                    local
                }
            }
            else -> {
                fileId = uploadPortfolio(token, null, local)
                local
            }
        }

        val now = Instant.now().toString()
        repository.saveDriveMetadata(email, fileId, now)
        return DriveSyncOutcome(email = email, fileId = fileId!!, lastSyncedAt = now, config = finalCfg)
    }

    suspend fun disconnect() {
        repository.saveDriveMetadata(null, null, null)
    }
}
