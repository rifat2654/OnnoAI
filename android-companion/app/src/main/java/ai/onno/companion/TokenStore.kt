package ai.onno.companion

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey

/** Device token + server URL, stored encrypted. The token is the
 *  device's own credential (issued at pairing, revocable server-side).
 *  No API secrets are ever placed in the app. */
object TokenStore {
    private const val FILE = "onno_secure"
    private fun prefs(ctx: Context): SharedPreferences {
        val key = MasterKey.Builder(ctx).setKeyScheme(MasterKey.KeyScheme.AES256_GCM).build()
        return EncryptedSharedPreferences.create(
            ctx, FILE, key,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
        )
    }
    fun save(ctx: Context, serverUrl: String, token: String) {
        prefs(ctx).edit().putString("server_url", serverUrl.trimEnd('/')).putString("device_token", token).apply()
    }
    fun serverUrl(ctx: Context): String = prefs(ctx).getString("server_url", "") ?: ""
    fun token(ctx: Context): String = prefs(ctx).getString("device_token", "") ?: ""
    fun clear(ctx: Context) { prefs(ctx).edit().clear().apply() }
}
