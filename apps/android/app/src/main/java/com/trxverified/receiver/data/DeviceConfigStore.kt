package com.trxverified.receiver.data

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import com.trxverified.receiver.model.PaymentProvider

/**
 * Stores device credentials in Android Keystore-backed EncryptedSharedPreferences.
 * Never hardcodes API tokens or secrets inside the APK.
 */
class DeviceConfigStore(context: Context) {
    private val prefs: SharedPreferences

    init {
        val masterKey = MasterKey.Builder(context)
            .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
            .build()

        prefs = EncryptedSharedPreferences.create(
            context,
            "trxverified_secure_config",
            masterKey,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
        )
    }

    var backendBaseUrl: String
        get() = prefs.getString(KEY_BACKEND_URL, "") ?: ""
        set(value) = prefs.edit().putString(KEY_BACKEND_URL, value.trim().trimEnd('/')).apply()

    var deviceId: String
        get() = prefs.getString(KEY_DEVICE_ID, "") ?: ""
        set(value) = prefs.edit().putString(KEY_DEVICE_ID, value.trim()).apply()

    var deviceToken: String
        get() = prefs.getString(KEY_DEVICE_TOKEN, "") ?: ""
        set(value) = prefs.edit().putString(KEY_DEVICE_TOKEN, value.trim()).apply()

    fun isProviderEnabled(provider: PaymentProvider): Boolean {
        return prefs.getBoolean("provider_${provider.name}", true)
    }

    fun setProviderEnabled(provider: PaymentProvider, enabled: Boolean) {
        prefs.edit().putBoolean("provider_${provider.name}", enabled).apply()
    }

    fun getEnabledProviders(): Set<PaymentProvider> {
        return PaymentProvider.entries.filter { isProviderEnabled(it) }.toSet()
    }

    fun isConfigured(): Boolean {
        return backendBaseUrl.startsWith("https://") &&
            deviceId.isNotBlank() &&
            deviceToken.isNotBlank()
    }

    companion object {
        private const val KEY_BACKEND_URL = "backend_base_url"
        private const val KEY_DEVICE_ID = "device_id"
        private const val KEY_DEVICE_TOKEN = "device_token"
    }
}
