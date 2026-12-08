package com.trxverified.receiver.ui

import android.content.ComponentName
import android.content.Intent
import android.os.Bundle
import android.provider.Settings
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.lifecycleScope
import com.trxverified.receiver.R
import com.trxverified.receiver.data.AppDatabase
import com.trxverified.receiver.data.DeviceConfigStore
import com.trxverified.receiver.model.PaymentProvider
import com.trxverified.receiver.service.PaymentNotificationListenerService
import com.trxverified.receiver.worker.SyncTransactionsWorker
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

class MainActivity : AppCompatActivity() {
    private lateinit var configStore: DeviceConfigStore
    private lateinit var statusText: TextView
    private lateinit var syncLogsText: TextView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)
        configStore = DeviceConfigStore(this)

        statusText = findViewById(R.id.tvPermissionStatus)
        syncLogsText = findViewById(R.id.tvSyncLogs)

        val etBackendUrl = findViewById<EditText>(R.id.etBackendUrl)
        val etDeviceId = findViewById<EditText>(R.id.etDeviceId)
        val etDeviceToken = findViewById<EditText>(R.id.etDeviceToken)

        etBackendUrl.setText(configStore.backendBaseUrl)
        etDeviceId.setText(configStore.deviceId)
        etDeviceToken.setText(configStore.deviceToken)

        val cbBkash = findViewById<CheckBox>(R.id.cbBkash)
        val cbNagad = findViewById<CheckBox>(R.id.cbNagad)
        val cbRocket = findViewById<CheckBox>(R.id.cbRocket)
        val cbBank = findViewById<CheckBox>(R.id.cbBank)

        cbBkash.isChecked = configStore.isProviderEnabled(PaymentProvider.BKASH)
        cbNagad.isChecked = configStore.isProviderEnabled(PaymentProvider.NAGAD)
        cbRocket.isChecked = configStore.isProviderEnabled(PaymentProvider.ROCKET)
        cbBank.isChecked = configStore.isProviderEnabled(PaymentProvider.BANK_TRANSFER)

        cbBkash.setOnCheckedChangeListener { _, checked -> configStore.setProviderEnabled(PaymentProvider.BKASH, checked) }
        cbNagad.setOnCheckedChangeListener { _, checked -> configStore.setProviderEnabled(PaymentProvider.NAGAD, checked) }
        cbRocket.setOnCheckedChangeListener { _, checked -> configStore.setProviderEnabled(PaymentProvider.ROCKET, checked) }
        cbBank.setOnCheckedChangeListener { _, checked -> configStore.setProviderEnabled(PaymentProvider.BANK_TRANSFER, checked) }

        findViewById<Button>(R.id.btnNotificationSettings).setOnClickListener {
            startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
        }

        findViewById<Button>(R.id.btnSaveConfig).setOnClickListener {
            val url = etBackendUrl.text.toString().trim()
            if (!url.startsWith("https://")) {
                Toast.makeText(this, "Backend URL must start with https://", Toast.LENGTH_LONG).show()
                return@setOnClickListener
            }
            configStore.backendBaseUrl = url
            configStore.deviceId = etDeviceId.text.toString()
            configStore.deviceToken = etDeviceToken.text.toString()
            Toast.makeText(this, "Device configuration saved securely", Toast.LENGTH_SHORT).show()
            refreshStatusAndLogs()
        }

        findViewById<Button>(R.id.btnSyncNow).setOnClickListener {
            lifecycleScope.launch {
                withContext(Dispatchers.IO) {
                    AppDatabase.getInstance(applicationContext).queuedTransactionDao().requeuePermanentFailed()
                }
                SyncTransactionsWorker.enqueueSync(this@MainActivity)
                Toast.makeText(this@MainActivity, "Sync worker scheduled", Toast.LENGTH_SHORT).show()
                refreshStatusAndLogs()
            }
        }
    }

    override fun onResume() {
        super.onResume()
        refreshStatusAndLogs()
    }

    private fun isNotificationAccessEnabled(): Boolean {
        val enabled = Settings.Secure.getString(contentResolver, "enabled_notification_listeners") ?: return false
        val flatName = ComponentName(this, PaymentNotificationListenerService::class.java).flattenToString()
        return enabled.contains(flatName)
    }

    private fun refreshStatusAndLogs() {
        val permGranted = isNotificationAccessEnabled()
        val configured = configStore.isConfigured()
        statusText.text = buildString {
            append("Notification Access: ").append(if (permGranted) "GRANTED" else "NOT GRANTED")
            append("\nDevice Credentials: ").append(if (configured) "CONFIGURED (HTTPS)" else "INCOMPLETE")
        }

        lifecycleScope.launch {
            val logs = withContext(Dispatchers.IO) {
                AppDatabase.getInstance(applicationContext).queuedTransactionDao().getRecentLogs()
            }
            syncLogsText.text = if (logs.isEmpty()) {
                "No queued notification events yet."
            } else {
                logs.joinToString("\n\n") { tx ->
                    "[${tx.syncState}] ${tx.provider} | TRX=${tx.trxId ?: "N/A"} | Amt=${tx.receivedAmount ?: "N/A"}\nEvent=${tx.eventId}${tx.lastError?.let { "\nError=$it" } ?: ""}"
                }
            }
        }
    }
}
