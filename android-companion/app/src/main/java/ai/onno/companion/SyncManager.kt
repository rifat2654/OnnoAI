package ai.onno.companion

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/** Sends queued payment SMS to the backend over HTTPS with the device
 *  token. Retries happen on: new SMS arrival, app open, connectivity
 *  restore (MainActivity registers a callback), and manual "Sync now".
 *  Failures stay queued — nothing is ever dropped silently. */
object SyncManager {
    private const val PREFS = "onno_state"
    private val scope = CoroutineScope(Dispatchers.IO)

    fun isPaused(ctx: Context): Boolean =
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean("paused", false)

    fun setPaused(ctx: Context, paused: Boolean) {
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean("paused", paused).apply()
    }

    fun isOnline(ctx: Context): Boolean {
        val cm = ctx.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        val caps = cm.getNetworkCapabilities(cm.activeNetwork ?: return false) ?: return false
        return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
    }

    fun syncNow(ctx: Context) {
        if (isPaused(ctx)) return
        val token = TokenStore.token(ctx)
        val base = TokenStore.serverUrl(ctx)
        if (token.isEmpty() || base.isEmpty()) return
        scope.launch {
            val db = OutboxDb(ctx)
            for (item in db.pending()) {
                try {
                    val code = postOne(base, token, item)
                    if (code in 200..299) db.markSent(item.id) else db.markFailed(item.id, "HTTP $code")
                    if (code == 401) break // revoked device: stop hammering
                } catch (e: Exception) {
                    db.markFailed(item.id, e.message ?: "network error")
                    break // offline: keep the rest queued for the next retry
                }
            }
            ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
                .putLong("last_sync_attempt", System.currentTimeMillis()).apply()
        }
    }

    private fun postOne(base: String, token: String, item: OutboxItem): Int {
        val fmt = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US).apply { timeZone = TimeZone.getTimeZone("UTC") }
        val payload = JSONObject()
            .put("senderId", item.sender)
            .put("text", item.body)
            .put("receivedAt", fmt.format(Date(item.receivedAt)))
            .toString()
        val conn = (URL("$base/api/mfs/sms-ingest").openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            connectTimeout = 15_000
            readTimeout = 15_000
            doOutput = true
            setRequestProperty("Content-Type", "application/json")
            setRequestProperty("x-device-token", token)
        }
        conn.outputStream.use { it.write(payload.toByteArray(Charsets.UTF_8)) }
        val code = conn.responseCode
        conn.disconnect()
        return code
    }
}
