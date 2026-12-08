package com.trxverified.receiver.model

enum class PaymentProvider {
    BKASH,
    NAGAD,
    ROCKET,
    BANK_TRANSFER,
    OTHER
}

enum class LocalSyncState {
    PENDING,
    SYNCED,
    FAILED,
    PERMANENT_FAILED
}

data class RawNotificationInput(
    val packageName: String,
    val title: String,
    val body: String,
    val postTimeMs: Long
)

data class ParsedTransaction(
    val provider: PaymentProvider,
    val trxId: String?,
    val senderNumber: String?,
    val receivedAmount: String?,
    val currency: String = "BDT",
    val receivingAccountAlias: String?,
    val transactionTimestampIso: String,
    val parserVersion: String,
    val parsingConfidence: Double,
    val redactedSummary: String
)
