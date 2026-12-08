# Keep Room entities, DAOs, database, models, and network payload builders intact
-keep class com.trxverified.receiver.data.** { *; }
-keep class com.trxverified.receiver.model.** { *; }
-keep class * extends androidx.room.RoomDatabase
-keep @androidx.room.Entity class *
-dontwarn androidx.room.paging.**

# Keep WorkManager worker and NotificationListenerService entrypoints
-keep class com.trxverified.receiver.worker.SyncTransactionsWorker { *; }
-keep class com.trxverified.receiver.service.PaymentNotificationListenerService { *; }

# OkHttp / Okio optional platform & annotation references
-dontwarn okhttp3.**
-dontwarn okio.**
-dontwarn javax.annotation.**
-dontwarn org.conscrypt.**
-dontwarn org.bouncycastle.**
-dontwarn org.openjsse.**
-dontwarn kotlin.jvm.internal.**
