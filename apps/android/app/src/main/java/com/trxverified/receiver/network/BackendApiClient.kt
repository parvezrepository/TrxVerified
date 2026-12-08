package com.trxverified.receiver.network

import com.trxverified.receiver.data.QueuedTransactionEntity
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.util.concurrent.TimeUnit

sealed class ApiDeliveryResult {
    data object Success : ApiDeliveryResult()
    data class RetryableError(val message: String) : ApiDeliveryResult()
    data class PermanentError(val message: String) : ApiDeliveryResult()
}

class BackendApiClient(
    private val client: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(20, TimeUnit.SECONDS)
        .build()
) {
    private val jsonMediaType = "application/json; charset=utf-8".toMediaType()

    fun sendIncomingTransaction(
        baseUrl: String,
        deviceId: String,
        deviceToken: String,
        tx: QueuedTransactionEntity
    ): ApiDeliveryResult {
        if (!baseUrl.startsWith("https://")) {
            return ApiDeliveryResult.PermanentError("HTTPS URL required")
        }

        val payload = JSONObject().apply {
            put("eventId", tx.eventId)
            put("provider", tx.provider)
            if (tx.trxId != null) put("trxId", tx.trxId)
            if (tx.senderNumber != null) put("senderNumber", tx.senderNumber)
            if (tx.receivedAmount != null) put("receivedAmount", tx.receivedAmount)
            put("currency", tx.currency)
            if (tx.receivingAccountAlias != null) put("receivingAccountAlias", tx.receivingAccountAlias)
            put("transactionTimestamp", tx.transactionTimestamp)
            put("sourceType", tx.sourceType)
            put("parserVersion", tx.parserVersion)
            put("parsingConfidence", tx.parsingConfidence)
            put("rawNotificationRedacted", tx.rawNotificationRedacted)
        }

        val request = Request.Builder()
            .url("$baseUrl/api/incoming-transactions")
            .addHeader("Authorization", "Bearer $deviceToken")
            .addHeader("X-Device-Id", deviceId)
            .post(payload.toString().toRequestBody(jsonMediaType))
            .build()

        return try {
            client.newCall(request).execute().use { response ->
                val rawBody = response.body?.string().orEmpty()
                when {
                    response.isSuccessful -> ApiDeliveryResult.Success
                    response.code == 401 || response.code == 403 || response.code == 400 ->
                        ApiDeliveryResult.PermanentError(
                            formatHttpError(response.code, response.message, rawBody)
                        )
                    else ->
                        ApiDeliveryResult.RetryableError(
                            formatHttpError(response.code, response.message, rawBody)
                        )
                }
            }
        } catch (ex: Exception) {
            ApiDeliveryResult.RetryableError(ex.message ?: "Network failure")
        }
    }

    /** Performs a quick HTTPS health check against GET /api/health to verify connectivity. */
    fun checkHealth(baseUrl: String): ApiDeliveryResult {
        val cleanUrl = baseUrl.trim().trimEnd('/')
        if (!cleanUrl.startsWith("https://")) {
            return ApiDeliveryResult.PermanentError("HTTPS URL required")
        }
        val request = Request.Builder()
            .url("$cleanUrl/api/health")
            .get()
            .build()

        return try {
            client.newCall(request).execute().use { response ->
                val rawBody = response.body?.string().orEmpty()
                if (response.isSuccessful) {
                    ApiDeliveryResult.Success
                } else {
                    ApiDeliveryResult.RetryableError(
                        formatHttpError(response.code, response.message, rawBody)
                    )
                }
            }
        } catch (ex: Exception) {
            ApiDeliveryResult.RetryableError(ex.message ?: "Network failure")
        }
    }

    private fun formatHttpError(code: Int, statusMessage: String, rawBody: String): String {
        val apiDetail = runCatching {
            val root = JSONObject(rawBody)
            root.optJSONObject("error")?.optString("message")?.takeIf { it.isNotBlank() }
                ?: root.optString("message").takeIf { it.isNotBlank() }
        }.getOrNull()
        val detail = apiDetail ?: statusMessage
        return "HTTP $code: $detail"
    }
}
