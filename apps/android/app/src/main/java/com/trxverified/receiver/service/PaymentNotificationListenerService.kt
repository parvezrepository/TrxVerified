package com.trxverified.receiver.service

import android.app.Notification
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import com.trxverified.receiver.data.AppDatabase
import com.trxverified.receiver.data.DeviceConfigStore
import com.trxverified.receiver.data.QueuedTransactionEntity
import com.trxverified.receiver.model.RawNotificationInput
import com.trxverified.receiver.parser.NotificationNormalizer
import com.trxverified.receiver.parser.NotificationParserRegistry
import com.trxverified.receiver.worker.SyncTransactionsWorker
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

/**
 * Authorized NotificationListenerService detecting incoming payment notifications
 * exclusively from user-enabled payment app packages.
 */
class PaymentNotificationListenerService : NotificationListenerService() {
    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val registry = NotificationParserRegistry()

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        if (sbn == null || sbn.isOngoing) return
        if (!registry.supportsPackage(sbn.packageName)) return

        val extras = sbn.notification?.extras ?: return
        val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString().orEmpty()
        val bigText = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString()
        val text = bigText ?: extras.getCharSequence(Notification.EXTRA_TEXT)?.toString().orEmpty()
        if (title.isBlank() && text.isBlank()) return

        val packageName = sbn.packageName
        val postTimeMs = sbn.postTime

        serviceScope.launch {
            val config = DeviceConfigStore(applicationContext)
            val input = RawNotificationInput(
                packageName = packageName,
                title = title,
                body = text,
                postTimeMs = postTimeMs
            )

            val parsed = registry.parse(input, config.getEnabledProviders()) ?: return@launch
            val deviceId = config.deviceId.ifBlank { "UNREGISTERED_DEVICE" }
            val eventId = NotificationNormalizer.deterministicEventId(
                deviceId = deviceId,
                packageName = packageName,
                postTimeMs = postTimeMs,
                title = title,
                body = text
            )

            val entity = QueuedTransactionEntity(
                eventId = eventId,
                provider = parsed.provider.name,
                trxId = parsed.trxId,
                senderNumber = parsed.senderNumber,
                receivedAmount = parsed.receivedAmount,
                currency = parsed.currency,
                receivingAccountAlias = parsed.receivingAccountAlias,
                transactionTimestamp = parsed.transactionTimestampIso,
                sourceType = "ANDROID_NOTIFICATION",
                parserVersion = parsed.parserVersion,
                parsingConfidence = parsed.parsingConfidence,
                rawNotificationRedacted = parsed.redactedSummary
            )

            val dao = AppDatabase.getInstance(applicationContext).queuedTransactionDao()
            dao.insertIgnoreDuplicate(entity)
            SyncTransactionsWorker.enqueueSync(applicationContext)
        }
    }

    override fun onDestroy() {
        serviceScope.cancel()
        super.onDestroy()
    }
}
