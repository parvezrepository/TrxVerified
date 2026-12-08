package com.trxverified.receiver.worker

import android.content.Context
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.trxverified.receiver.data.AppDatabase
import com.trxverified.receiver.data.DeviceConfigStore
import com.trxverified.receiver.model.LocalSyncState
import com.trxverified.receiver.network.ApiDeliveryResult
import com.trxverified.receiver.network.BackendApiClient
import java.util.concurrent.TimeUnit

class SyncTransactionsWorker(
    appContext: Context,
    workerParams: WorkerParameters
) : CoroutineWorker(appContext, workerParams) {

    override suspend fun doWork(): Result {
        val config = DeviceConfigStore(applicationContext)
        if (!config.isConfigured()) {
            return Result.success()
        }

        val dao = AppDatabase.getInstance(applicationContext).queuedTransactionDao()
        val pending = dao.getPendingBatch()
        if (pending.isEmpty()) {
            return Result.success()
        }

        val apiClient = BackendApiClient()
        var needsRetry = false

        for (tx in pending) {
            when (
                val outcome = apiClient.sendIncomingTransaction(
                    baseUrl = config.backendBaseUrl,
                    deviceId = config.deviceId,
                    deviceToken = config.deviceToken,
                    tx = tx
                )
            ) {
                is ApiDeliveryResult.Success -> {
                    dao.markSynced(tx.eventId)
                }
                is ApiDeliveryResult.RetryableError -> {
                    dao.markFailed(tx.eventId, LocalSyncState.FAILED.name, outcome.message)
                    needsRetry = true
                }
                is ApiDeliveryResult.PermanentError -> {
                    dao.markFailed(tx.eventId, LocalSyncState.PERMANENT_FAILED.name, outcome.message)
                }
            }
        }

        return if (needsRetry) Result.retry() else Result.success()
    }

    companion object {
        private const val WORK_NAME = "trxverified_sync_queue"

        fun enqueueSync(context: Context) {
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()

            val request = OneTimeWorkRequestBuilder<SyncTransactionsWorker>()
                .setConstraints(constraints)
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
                .build()

            WorkManager.getInstance(context).enqueueUniqueWork(
                WORK_NAME,
                ExistingWorkPolicy.APPEND_OR_REPLACE,
                request
            )
        }
    }
}
