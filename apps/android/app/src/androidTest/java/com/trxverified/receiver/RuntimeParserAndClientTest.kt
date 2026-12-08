package com.trxverified.receiver

import androidx.test.ext.junit.runners.AndroidJUnit4
import com.trxverified.receiver.data.QueuedTransactionEntity
import com.trxverified.receiver.model.PaymentProvider
import com.trxverified.receiver.model.RawNotificationInput
import com.trxverified.receiver.network.ApiDeliveryResult
import com.trxverified.receiver.network.BackendApiClient
import com.trxverified.receiver.parser.NotificationNormalizer
import com.trxverified.receiver.parser.NotificationParserRegistry
import com.trxverified.receiver.parser.SensitiveMessageGuard
import okhttp3.OkHttpClient
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.tls.HandshakeCertificates
import okhttp3.tls.HeldCertificate
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class RuntimeParserAndClientTest {

    @Test
    fun parserRegistryNormalizerAndGuardOperateCorrectlyOnAndroidRuntime() {
        val registry = NotificationParserRegistry()
        val enabled = setOf(PaymentProvider.BKASH, PaymentProvider.NAGAD)

        // Valid bKash notification
        val bkashInput = RawNotificationInput(
            packageName = "com.bKash.customerapp",
            title = "bKash",
            body = "You have received Tk 1,250.50 from +8801712345678. TrxID BKA9988ZZ.",
            postTimeMs = 1733667900000L
        )
        val parsed = registry.parse(bkashInput, enabled)
        assertNotNull(parsed)
        assertEquals(PaymentProvider.BKASH, parsed!!.provider)
        assertEquals("BKA9988ZZ", parsed.trxId)
        assertEquals("01712345678", parsed.senderNumber)
        assertEquals("1250.50", parsed.receivedAmount)

        // Sensitive OTP notification must be blocked
        assertTrue(SensitiveMessageGuard.isSensitiveOrNonIncoming("Your OTP code is 445566. You have received an OTP."))
        assertFalse(SensitiveMessageGuard.isSensitiveOrNonIncoming("You have received Tk 500.00 from 01712345678."))
        val otpInput = RawNotificationInput(
            packageName = "com.bKash.customerapp",
            title = "bKash Security",
            body = "You have received OTP 123456 for login.",
            postTimeMs = 1733667901000L
        )
        assertNull(registry.parse(otpInput, enabled))

        // Disabled provider must be skipped
        val rocketInput = RawNotificationInput(
            packageName = "com.dbbl.mfs.rocket",
            title = "Rocket",
            body = "Received Tk 300.00 from 01911223344. TxnID: RKT778899",
            postTimeMs = 1733667902000L
        )
        assertNull(registry.parse(rocketInput, enabled))

        // Normalizer runtime parity checks
        assertEquals("BKA13XYZ", NotificationNormalizer.normalizeTrxId(" bka 13\u200Bxyz "))
        assertEquals("01712345678", NotificationNormalizer.normalizePhone("+880 1712-345678"))
        assertEquals("1250.50", NotificationNormalizer.normalizeAmountString("৳ 1,250.50"))
        assertEquals(
            NotificationNormalizer.deterministicEventId("DEV-1", "com.bKash.customerapp", 1733667900000L, "bKash", "body"),
            NotificationNormalizer.deterministicEventId("DEV-1", "com.bKash.customerapp", 1733667900000L, "bKash", "body")
        )
    }

    @Test
    fun rejectsNonHttpsBaseUrlWithPermanentError() {
        val client = BackendApiClient()
        val result = client.sendIncomingTransaction(
            baseUrl = "http://insecure.trxverified.local",
            deviceId = "DEV-01",
            deviceToken = "trxv_dev_token",
            tx = sampleTx()
        )
        assertEquals(ApiDeliveryResult.PermanentError("HTTPS URL required"), result)
    }

    @Test
    fun sendsHttpsRequestWithHeadersJsonSchemaAndMapsStatusCodes() {
        val localhostCert = HeldCertificate.Builder()
            .commonName("localhost")
            .addSubjectAlternativeName("localhost")
            .addSubjectAlternativeName("127.0.0.1")
            .build()

        val serverCertificates = HandshakeCertificates.Builder()
            .heldCertificate(localhostCert)
            .build()

        val clientCertificates = HandshakeCertificates.Builder()
            .addTrustedCertificate(localhostCert.certificate)
            .build()

        val okHttp = OkHttpClient.Builder()
            .sslSocketFactory(clientCertificates.sslSocketFactory(), clientCertificates.trustManager)
            .build()

        val apiClient = BackendApiClient(okHttp)

        val server = MockWebServer()
        server.useHttps(serverCertificates.sslSocketFactory(), false)
        server.start()

        try {
            server.enqueue(MockResponse().setResponseCode(201).setBody("""{"success":true}"""))
            server.enqueue(MockResponse().setResponseCode(401).setBody("""{"success":false}"""))
            server.enqueue(MockResponse().setResponseCode(403).setBody("""{"success":false}"""))
            server.enqueue(MockResponse().setResponseCode(503).setBody("""{"success":false}"""))

            val baseUrl = server.url("").toString().trimEnd('/')
            val tx = sampleTx()

            // 201 -> Success + verify request headers and JSON payload schema
            val res201 = apiClient.sendIncomingTransaction(baseUrl, "DEV-ANDROID-09", "trxv_dev_secret_abc", tx)
            assertEquals(ApiDeliveryResult.Success, res201)

            val recorded = server.takeRequest()
            assertEquals("POST", recorded.method)
            assertEquals("/api/incoming-transactions", recorded.path)
            assertEquals("Bearer trxv_dev_secret_abc", recorded.getHeader("Authorization"))
            assertEquals("DEV-ANDROID-09", recorded.getHeader("X-Device-Id"))
            assertTrue(recorded.getHeader("Content-Type")?.contains("application/json") == true)

            val json = JSONObject(recorded.body.readUtf8())
            assertEquals(tx.eventId, json.getString("eventId"))
            assertEquals(tx.provider, json.getString("provider"))
            assertEquals(tx.trxId, json.getString("trxId"))
            assertEquals(tx.senderNumber, json.getString("senderNumber"))
            assertEquals(tx.receivedAmount, json.getString("receivedAmount"))
            assertEquals(tx.currency, json.getString("currency"))
            assertEquals(tx.receivingAccountAlias, json.getString("receivingAccountAlias"))
            assertEquals(tx.transactionTimestamp, json.getString("transactionTimestamp"))
            assertEquals(tx.sourceType, json.getString("sourceType"))
            assertEquals(tx.parserVersion, json.getString("parserVersion"))
            assertEquals(tx.parsingConfidence, json.getDouble("parsingConfidence"), 0.0001)
            assertEquals(tx.rawNotificationRedacted, json.getString("rawNotificationRedacted"))

            // 401 -> PermanentError
            val res401 = apiClient.sendIncomingTransaction(baseUrl, "DEV-ANDROID-09", "bad_token", tx)
            assertTrue(res401 is ApiDeliveryResult.PermanentError)
            assertTrue((res401 as ApiDeliveryResult.PermanentError).message.contains("401"))

            // 403 -> PermanentError
            val res403 = apiClient.sendIncomingTransaction(baseUrl, "DEV-ANDROID-09", "disabled_token", tx)
            assertTrue(res403 is ApiDeliveryResult.PermanentError)
            assertTrue((res403 as ApiDeliveryResult.PermanentError).message.contains("403"))

            // 503 -> RetryableError
            val res503 = apiClient.sendIncomingTransaction(baseUrl, "DEV-ANDROID-09", "trxv_dev_secret_abc", tx)
            assertTrue(res503 is ApiDeliveryResult.RetryableError)
            assertTrue((res503 as ApiDeliveryResult.RetryableError).message.contains("503"))
        } finally {
            server.shutdown()
        }
    }

    private fun sampleTx(): QueuedTransactionEntity {
        return QueuedTransactionEntity(
            eventId = "EVT-DEV-ANDROID-09-abc123",
            provider = "BKASH",
            trxId = "BKA9988ZZ",
            senderNumber = "01712345678",
            receivedAmount = "1250.50",
            currency = "BDT",
            receivingAccountAlias = "Club bKash",
            transactionTimestamp = "2026-12-08T10:15:00Z",
            sourceType = "ANDROID_NOTIFICATION",
            parserVersion = "bkash-v1.0.0",
            parsingConfidence = 1.0,
            rawNotificationRedacted = "bKash: You have received Tk 1,250.50 from 01712345678."
        )
    }
}
