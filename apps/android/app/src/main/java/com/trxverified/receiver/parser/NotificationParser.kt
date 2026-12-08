package com.trxverified.receiver.parser

import com.trxverified.receiver.model.ParsedTransaction
import com.trxverified.receiver.model.PaymentProvider
import com.trxverified.receiver.model.RawNotificationInput

object SmsMessagingPackages {
    val packages: Set<String> = setOf(
        "com.google.android.apps.messaging",
        "com.android.mms",
        "com.samsung.android.messaging",
        "com.oneplus.mms",
        "com.miui.mms",
        "com.xiaomi.mms",
        "com.coloros.mms",
        "com.oplus.mms"
    )
}

interface NotificationParser {
    val provider: PaymentProvider
    val supportedPackages: Set<String>
    val parserVersion: String

    fun canParse(input: RawNotificationInput): Boolean
    fun parse(input: RawNotificationInput): ParsedTransaction?
}

object SensitiveMessageGuard {
    // Reject OTP, PIN, or login alerts unconditionally.
    private val forbiddenKeywords = Regex(
        "(?i)\\b(otp|one[-\\s]?time|pin|password|verification\\s*code|secret\\s*code|login\\s*alert)\\b"
    )

    private val incomingPaymentHint = Regex(
        "(?i)(received|cash\\s*in|payment\\s*received|credited|deposited|you\\s+have\\s+received)"
    )

    fun isSensitiveOrNonIncoming(text: String): Boolean {
        if (forbiddenKeywords.containsMatchIn(text)) return true
        return !incomingPaymentHint.containsMatchIn(text)
    }
}

private fun extractFirst(pattern: Regex, text: String): String? {
    return pattern.find(text)?.groupValues?.getOrNull(1)?.trim()
}

private fun calculateConfidence(trxId: String?, amount: String?, sender: String?): Double {
    var score = 0.2
    if (trxId != null) score += 0.35
    if (amount != null) score += 0.30
    if (sender != null) score += 0.15
    return score.coerceAtMost(1.0)
}

class BkashNotificationParser : NotificationParser {
    override val provider = PaymentProvider.BKASH
    override val supportedPackages = setOf("com.bKash.customerapp", "com.trxverified.test.bkash")
    override val parserVersion = "bkash-v1.1.0"

    private val smsHintRegex = Regex("(?i)\\b(bkash|16247)\\b")
    private val amountRegex = Regex("(?i)(?:tk|bdt|৳)\\s*([0-9,]+(?:\\.[0-9]{1,2})?)")
    private val senderRegex = Regex("(?i)(?:from|sender)\\s*(\\+?880?1[3-9][0-9-]{8,11}|01[3-9][0-9-]{8,10})")
    private val trxRegex = Regex("(?i)(?:trx\\s*id|trxid|txnid)[:\\s#-]*([A-Z0-9]{6,20})")

    override fun canParse(input: RawNotificationInput): Boolean {
        if (input.packageName in supportedPackages) return true
        return input.packageName in SmsMessagingPackages.packages &&
            smsHintRegex.containsMatchIn("${input.title} ${input.body}")
    }

    override fun parse(input: RawNotificationInput): ParsedTransaction? {
        val merged = "${input.title} ${input.body}"
        if (SensitiveMessageGuard.isSensitiveOrNonIncoming(merged)) return null

        val trxId = NotificationNormalizer.normalizeTrxId(extractFirst(trxRegex, merged))
        val amount = NotificationNormalizer.normalizeAmountString(extractFirst(amountRegex, merged))
        val sender = NotificationNormalizer.normalizePhone(extractFirst(senderRegex, merged))

        return ParsedTransaction(
            provider = provider,
            trxId = trxId,
            senderNumber = sender,
            receivedAmount = amount,
            receivingAccountAlias = null,
            transactionTimestampIso = NotificationNormalizer.toIsoUtc(input.postTimeMs),
            parserVersion = parserVersion,
            parsingConfidence = calculateConfidence(trxId, amount, sender),
            redactedSummary = NotificationNormalizer.redactForLog(input.title, input.body)
        )
    }
}

class NagadNotificationParser : NotificationParser {
    override val provider = PaymentProvider.NAGAD
    override val supportedPackages = setOf("com.konasl.nagad", "com.trxverified.test.nagad")
    override val parserVersion = "nagad-v1.1.0"

    private val smsHintRegex = Regex("(?i)\\b(nagad|16167)\\b")
    private val amountRegex = Regex("(?i)(?:tk|bdt|amount|৳)[:\\s]*([0-9,]+(?:\\.[0-9]{1,2})?)")
    private val senderRegex = Regex("(?i)(?:from|sender)\\s*(\\+?880?1[3-9][0-9-]{8,11}|01[3-9][0-9-]{8,10})")
    private val trxRegex = Regex("(?i)(?:txn\\s*id|txnid|trx\\s*id)[:\\s#-]*([A-Z0-9]{6,20})")

    override fun canParse(input: RawNotificationInput): Boolean {
        if (input.packageName in supportedPackages) return true
        return input.packageName in SmsMessagingPackages.packages &&
            smsHintRegex.containsMatchIn("${input.title} ${input.body}")
    }

    override fun parse(input: RawNotificationInput): ParsedTransaction? {
        val merged = "${input.title} ${input.body}"
        if (SensitiveMessageGuard.isSensitiveOrNonIncoming(merged)) return null

        val trxId = NotificationNormalizer.normalizeTrxId(extractFirst(trxRegex, merged))
        val amount = NotificationNormalizer.normalizeAmountString(extractFirst(amountRegex, merged))
        val sender = NotificationNormalizer.normalizePhone(extractFirst(senderRegex, merged))

        return ParsedTransaction(
            provider = provider,
            trxId = trxId,
            senderNumber = sender,
            receivedAmount = amount,
            receivingAccountAlias = null,
            transactionTimestampIso = NotificationNormalizer.toIsoUtc(input.postTimeMs),
            parserVersion = parserVersion,
            parsingConfidence = calculateConfidence(trxId, amount, sender),
            redactedSummary = NotificationNormalizer.redactForLog(input.title, input.body)
        )
    }
}

class RocketNotificationParser : NotificationParser {
    override val provider = PaymentProvider.ROCKET
    override val supportedPackages = setOf("com.dbbl.mfs.rocket", "com.trxverified.test.rocket")
    override val parserVersion = "rocket-v1.1.0"

    private val smsHintRegex = Regex("(?i)\\b(rocket|dbbl|16216)\\b")
    private val amountRegex = Regex("(?i)(?:tk|bdt|amount|৳)[:\\s]*([0-9,]+(?:\\.[0-9]{1,2})?)")
    private val senderRegex = Regex("(?i)(?:from|a/c)\\s*(\\+?880?1[3-9][0-9-]{8,12}|01[3-9][0-9-]{8,11})")
    private val trxRegex = Regex("(?i)(?:txn\\s*id|trx\\s*id|ref)[:\\s#-]*([A-Z0-9]{6,24})")

    override fun canParse(input: RawNotificationInput): Boolean {
        if (input.packageName in supportedPackages) return true
        return input.packageName in SmsMessagingPackages.packages &&
            smsHintRegex.containsMatchIn("${input.title} ${input.body}")
    }

    override fun parse(input: RawNotificationInput): ParsedTransaction? {
        val merged = "${input.title} ${input.body}"
        if (SensitiveMessageGuard.isSensitiveOrNonIncoming(merged)) return null

        val trxId = NotificationNormalizer.normalizeTrxId(extractFirst(trxRegex, merged))
        val amount = NotificationNormalizer.normalizeAmountString(extractFirst(amountRegex, merged))
        val sender = NotificationNormalizer.normalizePhone(extractFirst(senderRegex, merged))

        return ParsedTransaction(
            provider = provider,
            trxId = trxId,
            senderNumber = sender,
            receivedAmount = amount,
            receivingAccountAlias = null,
            transactionTimestampIso = NotificationNormalizer.toIsoUtc(input.postTimeMs),
            parserVersion = parserVersion,
            parsingConfidence = calculateConfidence(trxId, amount, sender),
            redactedSummary = NotificationNormalizer.redactForLog(input.title, input.body)
        )
    }
}

class BankNotificationParser(
    override val supportedPackages: Set<String> = setOf("com.trxverified.test.bank")
) : NotificationParser {
    override val provider = PaymentProvider.BANK_TRANSFER
    override val parserVersion = "bank-v1.1.0"

    private val mfsExclusionRegex = Regex("(?i)\\b(bkash|nagad|rocket|16247|16167|16216)\\b")
    private val bankSmsHintRegex = Regex("(?i)(?:\\bbank\\b|\\bnpsb\\b|\\bbeftn\\b|\\beft\\b|\\brtgs\\b|\\ba/c\\b|\\bacct\\b)")
    private val amountRegex = Regex("(?i)(?:bdt|tk|amount|৳)[:\\s]*([0-9,]+(?:\\.[0-9]{1,2})?)")
    private val trxRegex = Regex("(?i)(?:ref|trx|utr|ft)[:\\s#-]*([A-Z0-9]{6,28})")

    override fun canParse(input: RawNotificationInput): Boolean {
        if (input.packageName in supportedPackages) return true
        if (input.packageName !in SmsMessagingPackages.packages) return false
        val merged = "${input.title} ${input.body}"
        if (mfsExclusionRegex.containsMatchIn(merged)) return false
        return bankSmsHintRegex.containsMatchIn(merged)
    }

    override fun parse(input: RawNotificationInput): ParsedTransaction? {
        val merged = "${input.title} ${input.body}"
        if (SensitiveMessageGuard.isSensitiveOrNonIncoming(merged)) return null

        val trxId = NotificationNormalizer.normalizeTrxId(extractFirst(trxRegex, merged))
        val amount = NotificationNormalizer.normalizeAmountString(extractFirst(amountRegex, merged))
        if (input.packageName in SmsMessagingPackages.packages && trxId == null && amount == null) {
            return null
        }

        return ParsedTransaction(
            provider = provider,
            trxId = trxId,
            senderNumber = null,
            receivedAmount = amount,
            receivingAccountAlias = null,
            transactionTimestampIso = NotificationNormalizer.toIsoUtc(input.postTimeMs),
            parserVersion = parserVersion,
            parsingConfidence = calculateConfidence(trxId, amount, null),
            redactedSummary = NotificationNormalizer.redactForLog(input.title, input.body)
        )
    }
}

class NotificationParserRegistry(
    private val parsers: List<NotificationParser> = listOf(
        BkashNotificationParser(),
        NagadNotificationParser(),
        RocketNotificationParser(),
        BankNotificationParser()
    )
) {
    fun supportsPackage(packageName: String): Boolean {
        return packageName in SmsMessagingPackages.packages ||
            parsers.any { packageName in it.supportedPackages }
    }

    fun parse(
        input: RawNotificationInput,
        enabledProviders: Set<PaymentProvider>
    ): ParsedTransaction? {
        val parser = parsers.firstOrNull { it.canParse(input) } ?: return null
        if (parser.provider !in enabledProviders) return null
        return parser.parse(input)
    }
}

/**
 * Fallback CSV statement parser when provider notifications omit TRX ID or sender details.
 * Expected CSV header: provider,trx_id,sender_number,amount,timestamp_iso,account_alias
 */
object StatementCsvParser {
    fun parseLines(csvText: String): List<ParsedTransaction> {
        val lines = csvText.lines().map { it.trim() }.filter { it.isNotEmpty() }
        if (lines.size <= 1) return emptyList()

        return lines.drop(1).mapNotNull { line ->
            val cols = line.split(",").map { it.trim() }
            if (cols.size < 4) return@mapNotNull null

            val provider = runCatching { PaymentProvider.valueOf(cols[0].uppercase()) }
                .getOrDefault(PaymentProvider.OTHER)
            val trxId = NotificationNormalizer.normalizeTrxId(cols.getOrNull(1))
            val sender = NotificationNormalizer.normalizePhone(cols.getOrNull(2))
            val amount = NotificationNormalizer.normalizeAmountString(cols.getOrNull(3))
            val ts = cols.getOrNull(4)?.takeIf { it.isNotBlank() }
                ?: NotificationNormalizer.toIsoUtc(System.currentTimeMillis())
            val alias = cols.getOrNull(5)?.takeIf { it.isNotBlank() }

            ParsedTransaction(
                provider = provider,
                trxId = trxId,
                senderNumber = sender,
                receivedAmount = amount,
                receivingAccountAlias = alias,
                transactionTimestampIso = ts,
                parserVersion = "csv-fallback-v1",
                parsingConfidence = if (trxId != null && amount != null) 1.0 else 0.5,
                redactedSummary = "Statement import ($provider)"
            )
        }
    }
}
