package com.trxverified.receiver

import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.trxverified.receiver.data.AppDatabase
import com.trxverified.receiver.data.QueuedTransactionDao
import com.trxverified.receiver.data.QueuedTransactionEntity
import com.trxverified.receiver.model.LocalSyncState
import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class RoomQueueDaoTest {

    private lateinit var db: AppDatabase
    private lateinit var dao: QueuedTransactionDao

    @Before
    fun setUp() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        db = Room.inMemoryDatabaseBuilder(context, AppDatabase::class.java)
            .allowMainThreadQueries()
            .build()
        dao = db.queuedTransactionDao()
    }

    @After
    fun tearDown() {
        db.close()
    }

    @Test
    fun insertIgnoreDuplicateSkipsExistingEventId() = runTest {
        val first = sampleEntity(eventId = "EVT-DUP-01", trxId = "TRXFIRST1", createdAtMs = 1000L)
        val duplicate = sampleEntity(eventId = "EVT-DUP-01", trxId = "TRXSECOND", createdAtMs = 2000L)

        val firstRowId = dao.insertIgnoreDuplicate(first)
        val secondRowId = dao.insertIgnoreDuplicate(duplicate)

        assertTrue(firstRowId > 0L)
        assertEquals(-1L, secondRowId)

        val pending = dao.getPendingBatch()
        assertEquals(1, pending.size)
        assertEquals("TRXFIRST1", pending[0].trxId)
    }

    @Test
    fun getPendingBatchReturnsPendingAndFailedOrderedByCreatedAtAsc() = runTest {
        dao.insertIgnoreDuplicate(
            sampleEntity(eventId = "EVT-3", trxId = "TRX3", syncState = LocalSyncState.PENDING.name, createdAtMs = 300L)
        )
        dao.insertIgnoreDuplicate(
            sampleEntity(eventId = "EVT-SYNCED", trxId = "TRXSYNC", syncState = LocalSyncState.SYNCED.name, createdAtMs = 50L)
        )
        dao.insertIgnoreDuplicate(
            sampleEntity(eventId = "EVT-2", trxId = "TRX2", syncState = LocalSyncState.FAILED.name, createdAtMs = 200L)
        )
        dao.insertIgnoreDuplicate(
            sampleEntity(eventId = "EVT-1", trxId = "TRX1", syncState = LocalSyncState.PENDING.name, createdAtMs = 100L)
        )

        val batch = dao.getPendingBatch()
        assertEquals(listOf("EVT-1", "EVT-2", "EVT-3"), batch.map { it.eventId })

        val recentLogs = dao.getRecentLogs()
        assertEquals(listOf("EVT-3", "EVT-2", "EVT-1", "EVT-SYNCED"), recentLogs.map { it.eventId })
    }

    @Test
    fun markFailedAndMarkSyncedHandlePermanentFailureAndPreserveRetryCount() = runTest {
        dao.insertIgnoreDuplicate(
            sampleEntity(eventId = "EVT-RETRY-01", trxId = "TRXRETRY1", createdAtMs = 1000L)
        )
        dao.insertIgnoreDuplicate(
            sampleEntity(eventId = "EVT-PERM-01", trxId = "TRXPERM1", createdAtMs = 2000L)
        )

        dao.markFailed(
            eventId = "EVT-RETRY-01",
            state = LocalSyncState.FAILED.name,
            error = "HTTP 503: Service Unavailable"
        )
        dao.markFailed(
            eventId = "EVT-PERM-01",
            state = LocalSyncState.PERMANENT_FAILED.name,
            error = "HTTP 401: Unauthorized"
        )

        // Only retryable FAILED remains in getPendingBatch; PERMANENT_FAILED is excluded
        val afterFailureBatch = dao.getPendingBatch()
        assertEquals(listOf("EVT-RETRY-01"), afterFailureBatch.map { it.eventId })
        assertEquals(1, afterFailureBatch.single().retryCount)
        assertEquals("HTTP 503: Service Unavailable", afterFailureBatch.single().lastError)

        // markSynced must NOT increment retryCount
        dao.markSynced(eventId = "EVT-RETRY-01")
        assertTrue(dao.getPendingBatch().isEmpty())
        val syncedLog = dao.getRecentLogs().first { it.eventId == "EVT-RETRY-01" }
        assertEquals(LocalSyncState.SYNCED.name, syncedLog.syncState)
        assertEquals(1, syncedLog.retryCount)
        assertNull(syncedLog.lastError)

        // Manual re-queue restores PERMANENT_FAILED items to PENDING
        dao.requeuePermanentFailed()
        val requeued = dao.getPendingBatch()
        assertEquals(listOf("EVT-PERM-01"), requeued.map { it.eventId })
        assertEquals(LocalSyncState.PENDING.name, requeued.single().syncState)
    }

    private fun sampleEntity(
        eventId: String,
        trxId: String,
        syncState: String = LocalSyncState.PENDING.name,
        createdAtMs: Long
    ): QueuedTransactionEntity {
        return QueuedTransactionEntity(
            eventId = eventId,
            provider = "BKASH",
            trxId = trxId,
            senderNumber = "01712345678",
            receivedAmount = "500.00",
            currency = "BDT",
            receivingAccountAlias = null,
            transactionTimestamp = "2026-12-08T10:00:00Z",
            sourceType = "ANDROID_NOTIFICATION",
            parserVersion = "bkash-v1.0.0",
            parsingConfidence = 1.0,
            rawNotificationRedacted = "bKash: You have received Tk 500.00",
            syncState = syncState,
            retryCount = 0,
            lastError = null,
            createdAtMs = createdAtMs
        )
    }
}
