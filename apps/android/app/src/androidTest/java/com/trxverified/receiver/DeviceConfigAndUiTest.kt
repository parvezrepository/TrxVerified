package com.trxverified.receiver

import android.content.Context
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import androidx.test.espresso.Espresso.onView
import androidx.test.espresso.action.ViewActions.click
import androidx.test.espresso.action.ViewActions.closeSoftKeyboard
import androidx.test.espresso.action.ViewActions.replaceText
import androidx.test.espresso.action.ViewActions.scrollTo
import androidx.test.espresso.assertion.ViewAssertions.matches
import androidx.test.espresso.matcher.ViewMatchers.isChecked
import androidx.test.espresso.matcher.ViewMatchers.isNotChecked
import androidx.test.espresso.matcher.ViewMatchers.withId
import androidx.test.espresso.matcher.ViewMatchers.withText
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.trxverified.receiver.data.DeviceConfigStore
import com.trxverified.receiver.model.PaymentProvider
import com.trxverified.receiver.ui.MainActivity
import org.hamcrest.CoreMatchers.containsString
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class DeviceConfigAndUiTest {

    private lateinit var context: Context

    @Before
    fun clearSecureConfig() {
        context = ApplicationProvider.getApplicationContext()
        context.deleteSharedPreferences("trxverified_secure_config")
    }

    @Test
    fun rejectsHttpUrlThenSavesHttpsCredentialsAndProviderToggles() {
        ActivityScenario.launch(MainActivity::class.java).use {
            onView(withId(R.id.tvPermissionStatus))
                .perform(scrollTo())
                .check(matches(withText(containsString("INCOMPLETE"))))

            // Attempt saving non-HTTPS backend URL; must be rejected by validation.
            onView(withId(R.id.etBackendUrl))
                .perform(scrollTo(), replaceText("http://insecure.example.com"), closeSoftKeyboard())
            onView(withId(R.id.etDeviceId))
                .perform(scrollTo(), replaceText("DEV-ANDROID-01"), closeSoftKeyboard())
            onView(withId(R.id.etDeviceToken))
                .perform(scrollTo(), replaceText("trxv_dev_token_987654"), closeSoftKeyboard())
            onView(withId(R.id.btnSaveConfig))
                .perform(scrollTo(), click())

            val storeAfterHttp = DeviceConfigStore(context)
            assertFalse(storeAfterHttp.isConfigured())
            assertEquals("", storeAfterHttp.backendBaseUrl)

            onView(withId(R.id.tvPermissionStatus))
                .perform(scrollTo())
                .check(matches(withText(containsString("INCOMPLETE"))))

            // Update to HTTPS backend URL and save securely into EncryptedSharedPreferences.
            onView(withId(R.id.etBackendUrl))
                .perform(scrollTo(), replaceText("https://trxverified.example.com/"), closeSoftKeyboard())
            onView(withId(R.id.btnSaveConfig))
                .perform(scrollTo(), click())

            onView(withId(R.id.tvPermissionStatus))
                .perform(scrollTo())
                .check(matches(withText(containsString("CONFIGURED (HTTPS)"))))

            val storeAfterHttps = DeviceConfigStore(context)
            assertTrue(storeAfterHttps.isConfigured())
            assertEquals("https://trxverified.example.com", storeAfterHttps.backendBaseUrl)
            assertEquals("DEV-ANDROID-01", storeAfterHttps.deviceId)
            assertEquals("trxv_dev_token_987654", storeAfterHttps.deviceToken)

            // Toggle provider checkboxes inside ScrollView and assert persistence.
            onView(withId(R.id.cbBkash)).perform(scrollTo(), click())
            onView(withId(R.id.cbRocket)).perform(scrollTo(), click())

            val storeAfterToggles = DeviceConfigStore(context)
            assertFalse(storeAfterToggles.isProviderEnabled(PaymentProvider.BKASH))
            assertTrue(storeAfterToggles.isProviderEnabled(PaymentProvider.NAGAD))
            assertFalse(storeAfterToggles.isProviderEnabled(PaymentProvider.ROCKET))
            assertTrue(storeAfterToggles.isProviderEnabled(PaymentProvider.BANK_TRANSFER))

            // Re-enable bKash and confirm state updates.
            onView(withId(R.id.cbBkash)).perform(scrollTo(), click())
            assertTrue(DeviceConfigStore(context).isProviderEnabled(PaymentProvider.BKASH))
        }
    }

    @Test
    fun restoresEncryptedConfigAndCheckboxesAcrossActivityRecreation() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            onView(withId(R.id.etBackendUrl))
                .perform(scrollTo(), replaceText("https://prod.trxverified.app"), closeSoftKeyboard())
            onView(withId(R.id.etDeviceId))
                .perform(scrollTo(), replaceText("DEV-RECREATE-02"), closeSoftKeyboard())
            onView(withId(R.id.etDeviceToken))
                .perform(scrollTo(), replaceText("trxv_dev_recreate_token"), closeSoftKeyboard())
            onView(withId(R.id.btnSaveConfig))
                .perform(scrollTo(), click())
            onView(withId(R.id.cbNagad))
                .perform(scrollTo(), click())

            scenario.recreate()

            onView(withId(R.id.tvPermissionStatus))
                .perform(scrollTo())
                .check(matches(withText(containsString("CONFIGURED (HTTPS)"))))
            onView(withId(R.id.etBackendUrl))
                .perform(scrollTo())
                .check(matches(withText("https://prod.trxverified.app")))
            onView(withId(R.id.etDeviceId))
                .perform(scrollTo())
                .check(matches(withText("DEV-RECREATE-02")))
            onView(withId(R.id.cbBkash))
                .perform(scrollTo())
                .check(matches(isChecked()))
            onView(withId(R.id.cbNagad))
                .perform(scrollTo())
                .check(matches(isNotChecked()))
        }
    }
}
