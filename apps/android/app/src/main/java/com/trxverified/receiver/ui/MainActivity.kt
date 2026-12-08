package com.trxverified.receiver.ui

import android.content.ComponentName
import android.content.Intent
import android.content.res.Configuration
import android.os.Bundle
import android.provider.Settings
import android.view.View
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.lifecycleScope
import androidx.lifecycle.repeatOnLifecycle
import com.trxverified.receiver.R
import com.trxverified.receiver.data.AppDatabase
import com.trxverified.receiver.data.DeviceConfigStore
import com.trxverified.receiver.data.QueuedTransactionEntity
import com.trxverified.receiver.model.LocalSyncState
import com.trxverified.receiver.model.PaymentProvider
import com.trxverified.receiver.network.ApiDeliveryResult
import com.trxverified.receiver.network.BackendApiClient
import com.trxverified.receiver.service.PaymentNotificationListenerService
import com.trxverified.receiver.worker.SyncTransactionsWorker
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

class MainActivity : AppCompatActivity() {
    private lateinit var configStore: DeviceConfigStore
    private lateinit var statusText: TextView
    private lateinit var syncLogsText: TextView
    private lateinit var queueSummaryText: TextView
    private lateinit var connectionResultText: TextView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        setContentView(R.layout.activity_main)

        val isNight = (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) ==
            Configuration.UI_MODE_NIGHT_YES
        WindowInsetsControllerCompat(window, window.decorView).apply {
            isAppearanceLightStatusBars = !isNight
            isAppearanceLightNavigationBars = !isNight
        }

        val rootScroll = findViewById<ScrollView>(R.id.rootScroll)
        val basePadPx = (16 * resources.displayMetrics.density).toInt()
        ViewCompat.setOnApplyWindowInsetsListener(rootScroll) { view, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            view.setPadding(
                bars.left + basePadPx,
                bars.top + basePadPx,
                bars.right + basePadPx,
                bars.bottom + basePadPx
            )
            insets
        }

        configStore = DeviceConfigStore(this)

        statusText = findViewById(R.id.tvPermissionStatus)
        syncLogsText = findViewById(R.id.tvSyncLogs)
        queueSummaryText = findViewById(R.id.tvQueueSummary)
        connectionResultText = findViewById(R.id.tvConnectionResult)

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
            refreshStatusHeader()
        }

        val btnTestConnection = findViewById<Button>(R.id.btnTestConnection)
        btnTestConnection.setOnClickListener {
            val url = etBackendUrl.text.toString().trim()
            if (!url.startsWith("https://")) {
                connectionResultText.visibility = View.VISIBLE
                connectionResultText.text = "Backend URL must start with https://"
                return@setOnClickListener
            }
            btnTestConnection.isEnabled = false
            connectionResultText.visibility = View.VISIBLE
            connectionResultText.text = "Checking $url/api/health ..."

            lifecycleScope.launch {
                val result = withContext(Dispatchers.IO) {
                    BackendApiClient().checkHealth(url)
                }
                btnTestConnection.isEnabled = true
                connectionResultText.text = when (result) {
                    is ApiDeliveryResult.Success -> "Connected: HTTPS server healthy (200 OK)"
                    is ApiDeliveryResult.RetryableError -> "Connection failed: ${result.message}"
                    is ApiDeliveryResult.PermanentError -> "Invalid URL: ${result.message}"
                }
            }
        }

        findViewById<Button>(R.id.btnSyncNow).setOnClickListener {
            lifecycleScope.launch {
                withContext(Dispatchers.IO) {
                    AppDatabase.getInstance(applicationContext).queuedTransactionDao().requeuePermanentFailed()
                }
                SyncTransactionsWorker.enqueueSync(this@MainActivity)
                Toast.makeText(this@MainActivity, "Sync worker scheduled", Toast.LENGTH_SHORT).show()
            }
        }

        lifecycleScope.launch {
            repeatOnLifecycle(Lifecycle.State.STARTED) {
                AppDatabase.getInstance(applicationContext)
                    .queuedTransactionDao()
                    .observeRecentLogs()
                    .collect { logs -> renderQueueLogs(logs) }
            }
        }
    }

    override fun onResume() {
        super.onResume()
        refreshStatusHeader()
    }

    private fun isNotificationAccessEnabled(): Boolean {
        val enabled = Settings.Secure.getString(contentResolver, "enabled_notification_listeners") ?: return false
        val flatName = ComponentName(this, PaymentNotificationListenerService::class.java).flattenToString()
        return enabled.contains(flatName)
    }

    private fun refreshStatusHeader() {
        val permGranted = isNotificationAccessEnabled()
        val configured = configStore.isConfigured()
        statusText.text = buildString {
            append("Notification Access: ").append(if (permGranted) "GRANTED" else "NOT GRANTED")
            append("\nDevice Credentials:  ").append(if (configured) "CONFIGURED (HTTPS)" else "INCOMPLETE")
        }
    }

    private fun renderQueueLogs(logs: List<QueuedTransactionEntity>) {
        val synced = logs.count { it.syncState == LocalSyncState.SYNCED.name }
        val pending = logs.count { it.syncState == LocalSyncState.PENDING.name }
        val failed = logs.count {
            it.syncState == LocalSyncState.FAILED.name ||
                it.syncState == LocalSyncState.PERMANENT_FAILED.name
        }
        queueSummaryText.text = "Synced: $synced  |  Pending: $pending  |  Failed: $failed"

        syncLogsText.text = if (logs.isEmpty()) {
            "No queued notification events yet.\nListening for bKash, Nagad, Rocket & Bank alerts."
        } else {
            logs.joinToString("\n\n") { tx ->
                "[${tx.syncState}] ${tx.provider} | TRX=${tx.trxId ?: "N/A"} | Amt=${tx.receivedAmount ?: "N/A"}\nEvent=${tx.eventId}${tx.lastError?.let { "\nError=$it" } ?: ""}"
            }
        }
    }
}
