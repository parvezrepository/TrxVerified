package com.trxverified.receiver.data

import android.content.Context
import androidx.room.Dao
import androidx.room.Database
import androidx.room.Entity
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.PrimaryKey
import androidx.room.Query
import androidx.room.Room
import androidx.room.RoomDatabase
import com.trxverified.receiver.model.LocalSyncState
import kotlinx.coroutines.flow.Flow

@Entity(tableName = "queued_transactions")
data class QueuedTransactionEntity(
    @PrimaryKey val eventId: String,
    val provider: String,
    val trxId: String?,
    val senderNumber: String?,
    val receivedAmount: String?,
    val currency: String,
    val receivingAccountAlias: String?,
    val transactionTimestamp: String,
    val sourceType: String,
    val parserVersion: String,
    val parsingConfidence: Double,
    val rawNotificationRedacted: String,
    val syncState: String = LocalSyncState.PENDING.name,
    val retryCount: Int = 0,
    val lastError: String? = null,
    val createdAtMs: Long = System.currentTimeMillis()
)

@Dao
interface QueuedTransactionDao {
    @Insert(onConflict = OnConflictStrategy.IGNORE)
    suspend fun insertIgnoreDuplicate(entity: QueuedTransactionEntity): Long

    @Query("SELECT * FROM queued_transactions WHERE syncState IN ('PENDING', 'FAILED') ORDER BY createdAtMs ASC LIMIT 50")
    suspend fun getPendingBatch(): List<QueuedTransactionEntity>

    @Query("SELECT * FROM queued_transactions ORDER BY createdAtMs DESC LIMIT 50")
    suspend fun getRecentLogs(): List<QueuedTransactionEntity>

    @Query("SELECT * FROM queued_transactions ORDER BY createdAtMs DESC LIMIT 50")
    fun observeRecentLogs(): Flow<List<QueuedTransactionEntity>>

    @Query("UPDATE queued_transactions SET syncState = 'SYNCED', lastError = NULL WHERE eventId = :eventId")
    suspend fun markSynced(eventId: String)

    @Query("UPDATE queued_transactions SET syncState = :state, retryCount = retryCount + 1, lastError = :error WHERE eventId = :eventId")
    suspend fun markFailed(eventId: String, state: String, error: String?)

    @Query("UPDATE queued_transactions SET syncState = 'PENDING', lastError = NULL WHERE syncState = 'PERMANENT_FAILED'")
    suspend fun requeuePermanentFailed()

    @Query("UPDATE queued_transactions SET syncState = :state, retryCount = retryCount + 1, lastError = :error WHERE eventId = :eventId")
    suspend fun updateSyncStatus(eventId: String, state: String, error: String?)
}

@Database(entities = [QueuedTransactionEntity::class], version = 1, exportSchema = false)
abstract class AppDatabase : RoomDatabase() {
    abstract fun queuedTransactionDao(): QueuedTransactionDao

    companion object {
        @Volatile
        private var instance: AppDatabase? = null

        fun getInstance(context: Context): AppDatabase {
            return instance ?: synchronized(this) {
                instance ?: Room.databaseBuilder(
                    context.applicationContext,
                    AppDatabase::class.java,
                    "trxverified_receiver.db"
                ).build().also { instance = it }
            }
        }
    }
}
