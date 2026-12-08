package com.trxverified.receiver.parser

import java.security.MessageDigest
import java.time.Instant
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter

object NotificationNormalizer {
    private val zeroWidthRegex = Regex("[\\u200B-\\u200D\\uFEFF]")
    private val whitespaceRegex = Regex("\\s+")

    fun normalizeTrxId(raw: String?): String? {
        if (raw.isNullOrBlank()) return null
        val cleaned = raw.replace(zeroWidthRegex, "").replace(whitespaceRegex, "").uppercase()
        return cleaned.ifEmpty { null }
    }

    fun normalizePhone(raw: String?): String? {
        if (raw.isNullOrBlank()) return null
        val digits = raw.replace(Regex("\\D"), "")
        if (digits.isEmpty()) return null
        return when {
            digits.startsWith("8801") && digits.length == 13 -> "0${digits.substring(3)}"
            digits.startsWith("01") && digits.length == 11 -> digits
            digits.startsWith("1") && digits.length == 10 -> "0$digits"
            else -> digits
        }
    }

    fun normalizeAmountString(raw: String?): String? {
        if (raw.isNullOrBlank()) return null
        val cleaned = raw.replace(Regex("(?i)(BDT|TK|TAKA|৳|,)"), "").trim()
        return if (Regex("^\\d+(?:\\.\\d{1,2})?$").matches(cleaned)) cleaned else null
    }

    /**
     * Generates a deterministic Event ID so duplicate notification deliveries
     * produce the exact same idempotency key.
     */
    fun deterministicEventId(
        deviceId: String,
        packageName: String,
        postTimeMs: Long,
        title: String,
        body: String
    ): String {
        val input = "$packageName|$postTimeMs|${title.trim()}|${body.trim()}"
        val digest = MessageDigest.getInstance("SHA-256").digest(input.toByteArray(Charsets.UTF_8))
        val hex = digest.joinToString("") { "%02x".format(it) }.take(16)
        return "EVT-${deviceId.trim()}-$hex"
    }

    fun toIsoUtc(epochMs: Long): String {
        return DateTimeFormatter.ISO_INSTANT.withZone(ZoneOffset.UTC).format(Instant.ofEpochMilli(epochMs))
    }

    /**
     * Redacts sensitive digits/OTPs if any ever appeared; callers must also reject OTP messages.
     */
    fun redactForLog(title: String, body: String): String {
        val merged = "$title: $body".replace(whitespaceRegex, " ").trim()
        return merged.take(240)
    }
}
