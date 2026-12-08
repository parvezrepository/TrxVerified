package com.trxverified.receiver

import com.trxverified.receiver.model.PaymentProvider
import com.trxverified.receiver.model.RawNotificationInput
import com.trxverified.receiver.parser.NotificationNormalizer
import com.trxverified.receiver.parser.NotificationParserRegistry
import com.trxverified.receiver.parser.StatementCsvParser
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class NotificationParserTest {
    private val registry = NotificationParserRegistry()
    private val allEnabled = PaymentProvider.entries.toSet()

    @Test
    fun parsesSyntheticBkashIncomingPayment() {
        val input = RawNotificationInput(
            packageName = "com.bKash.customerapp",
            title = "bKash",
            body = "You have received Tk 500.00 from +8801712345678. TrxID BKA9X12MNO at 08/12/2026.",
            postTimeMs = 1733667900000L
        )
        val parsed = registry.parse(input, allEnabled)
        assertNotNull(parsed)
        assertEquals(PaymentProvider.BKASH, parsed!!.provider)
        assertEquals("BKA9X12MNO", parsed.trxId)
        assertEquals("01712345678", parsed.senderNumber)
        assertEquals("500.00", parsed.receivedAmount)
        assertTrue(parsed.parsingConfidence >= 0.9)
    }

    @Test
    fun parsesSyntheticNagadIncomingPayment() {
        val input = RawNotificationInput(
            packageName = "com.konasl.nagad",
            title = "Nagad Money Received",
            body = "Cash In BDT 1,250.50 received from 01811223344. TxnID: NGD7788AA.",
            postTimeMs = 1733667910000L
        )
        val parsed = registry.parse(input, allEnabled)
        assertNotNull(parsed)
        assertEquals(PaymentProvider.NAGAD, parsed!!.provider)
        assertEquals("NGD7788AA", parsed.trxId)
        assertEquals("01811223344", parsed.senderNumber)
        assertEquals("1250.50", parsed.receivedAmount)
    }

    @Test
    fun handlesIncompleteNotificationWithoutGuessingMissingTrxId() {
        val input = RawNotificationInput(
            packageName = "com.dbbl.mfs.rocket",
            title = "Rocket",
            body = "Received Tk 300 from 01911223344",
            postTimeMs = 1733667920000L
        )
        val parsed = registry.parse(input, allEnabled)
        assertNotNull(parsed)
        assertEquals(PaymentProvider.ROCKET, parsed!!.provider)
        assertNull(parsed.trxId)
        assertEquals("300", parsed.receivedAmount)
        assertTrue(parsed.parsingConfidence < 0.7)
    }

    @Test
    fun ignoresOtpAndPinSecurityNotifications() {
        val otpInput = RawNotificationInput(
            packageName = "com.bKash.customerapp",
            title = "bKash Verification",
            body = "Your OTP code is 123456. You have received an OTP for login.",
            postTimeMs = 1733667930000L
        )
        assertNull(registry.parse(otpInput, allEnabled))
    }

    @Test
    fun respectsDisabledProviderToggleAndGeneratesDeterministicEventId() {
        val input = RawNotificationInput(
            packageName = "com.bKash.customerapp",
            title = "bKash",
            body = "You have received Tk 100.00 from 01712345678. TrxID XYZ12345.",
            postTimeMs = 1733667940000L
        )
        assertNull(registry.parse(input, setOf(PaymentProvider.NAGAD)))

        val id1 = NotificationNormalizer.deterministicEventId(
            "DEV-1", input.packageName, input.postTimeMs, input.title, input.body
        )
        val id2 = NotificationNormalizer.deterministicEventId(
            "DEV-1", input.packageName, input.postTimeMs, input.title, input.body
        )
        assertEquals(id1, id2)
    }

    @Test
    fun parsesCsvStatementFallback() {
        val csv = """
            provider,trx_id,sender_number,amount,timestamp_iso,account_alias
            BKASH,bka123456,+8801712345678,750.00,2026-12-08T10:00:00Z,Club bKash
        """.trimIndent()
        val items = StatementCsvParser.parseLines(csv)
        assertEquals(1, items.size)
        assertEquals("BKA123456", items[0].trxId)
        assertEquals("01712345678", items[0].senderNumber)
        assertEquals("750.00", items[0].receivedAmount)
    }

    @Test
    fun supportsPackagePreFilterRejectsUnrelatedAppsBeforeKeystoreAccess() {
        assertTrue(registry.supportsPackage("com.bKash.customerapp"))
        assertTrue(registry.supportsPackage("com.konasl.nagad"))
        assertTrue(registry.supportsPackage("com.dbbl.mfs.rocket"))
        assertTrue(!registry.supportsPackage("com.example.chat"))
        assertTrue(!registry.supportsPackage("com.android.systemui"))
    }
}
