package ai.onno.companion

import android.Manifest
import android.app.Activity
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.net.Network
import android.os.Bundle
import android.widget.Button
import android.widget.EditText
import android.widget.TextView
import android.widget.Toast
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/**
 * Owner-facing screen: pairing, consent, connection status, sync
 * history, pause/resume. The layout is built in code to keep the
 * project small (no XML resources to drift out of sync).
 */
/* Plain framework Activity on purpose (v1.1 fix): v1.0 extended
 * AppCompatActivity but the app ships no AppCompat theme, so it crashed
 * instantly on open on real devices ("You need to use a Theme.AppCompat
 * theme"). The UI is framework widgets only — AppCompat is not needed. */
class MainActivity : Activity() {
    private lateinit var status: TextView
    private lateinit var history: TextView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val root = android.widget.LinearLayout(this).apply {
            orientation = android.widget.LinearLayout.VERTICAL
            setPadding(48, 64, 48, 48)
        }
        setContentView(root)

        root.addView(TextView(this).apply { text = "Onno AI — Payment Companion"; textSize = 20f })
        root.addView(TextView(this).apply {
            text = "\nThis app forwards ONLY payment notification SMS from bKash, Nagad, Rocket and Upay " +
                "to your Onno AI server, so payments can be matched automatically. It never reads your " +
                "inbox, OTPs, or personal messages. You can pause it at any time.\n"
        })

        val urlInput = EditText(this).apply { hint = "Server URL (https://…)"; setText(TokenStore.serverUrl(this@MainActivity)) }
        val codeInput = EditText(this).apply { hint = "Pairing code from the Owner Dashboard" }
        root.addView(urlInput); root.addView(codeInput)
        root.addView(Button(this).apply {
            text = "Pair this phone"
            setOnClickListener { pair(urlInput.text.toString().trim(), codeInput.text.toString().trim()) }
        })
        root.addView(Button(this).apply {
            text = "Allow SMS permission"
            setOnClickListener {
                requestPermissions(arrayOf(Manifest.permission.RECEIVE_SMS), 7)
            }
        })
        status = TextView(this).apply { setPadding(0, 32, 0, 8) }
        root.addView(status)
        root.addView(Button(this).apply {
            text = "Sync now"
            setOnClickListener { SyncManager.syncNow(this@MainActivity); refresh() }
        })
        root.addView(Button(this).apply {
            text = if (SyncManager.isPaused(this@MainActivity)) "Resume sync" else "Pause sync"
            setOnClickListener {
                val now = !SyncManager.isPaused(this@MainActivity)
                SyncManager.setPaused(this@MainActivity, now)
                text = if (now) "Resume sync" else "Pause sync"
                refresh()
            }
        })
        history = TextView(this).apply { setPadding(0, 24, 0, 0); textSize = 12f }
        root.addView(history)

        // Retry the queue whenever connectivity comes back.
        val cm = getSystemService(ConnectivityManager::class.java)
        cm?.registerDefaultNetworkCallback(object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) { SyncManager.syncNow(this@MainActivity) }
        })
        refresh()
    }

    override fun onResume() { super.onResume(); SyncManager.syncNow(this); refresh() }

    private fun refresh() {
        val paired = TokenStore.token(this).isNotEmpty()
        val smsOk = checkSelfPermission(Manifest.permission.RECEIVE_SMS) == PackageManager.PERMISSION_GRANTED
        val (pending, sent) = OutboxDb(this).counts()
        status.text = "Paired: ${if (paired) "yes" else "no"} • SMS permission: ${if (smsOk) "granted" else "NOT granted"} • " +
            "Online: ${SyncManager.isOnline(this)} • Paused: ${SyncManager.isPaused(this)} • Queued: $pending • Synced: $sent"
        history.text = "Recent:\n" + OutboxDb(this).recent().joinToString("\n")
    }

    private fun pair(serverUrl: String, code: String) {
        if (serverUrl.isEmpty() || code.isEmpty()) { toast("Enter the server URL and pairing code."); return }
        CoroutineScope(Dispatchers.IO).launch {
            try {
                val payload = JSONObject().put("code", code).put("label", android.os.Build.MODEL ?: "Owner phone").toString()
                val conn = (URL("${serverUrl.trimEnd('/')}/api/payments/mfs/device/pair").openConnection() as HttpURLConnection).apply {
                    requestMethod = "POST"; doOutput = true
                    setRequestProperty("Content-Type", "application/json")
                    connectTimeout = 15_000; readTimeout = 15_000
                }
                conn.outputStream.use { it.write(payload.toByteArray(Charsets.UTF_8)) }
                val codeResp = conn.responseCode
                val body = (if (codeResp in 200..299) conn.inputStream else conn.errorStream)?.bufferedReader()?.readText() ?: ""
                val token = JSONObject(body).optString("token", "")
                withContext(Dispatchers.Main) {
                    if (token.isNotEmpty()) {
                        TokenStore.save(this@MainActivity, serverUrl, token)
                        toast("Paired. This phone can now sync payment SMS.")
                    } else toast("Pairing failed (HTTP $codeResp). Check the code and try again.")
                    refresh()
                }
            } catch (e: Exception) {
                withContext(Dispatchers.Main) { toast("Pairing failed: ${e.message}"); refresh() }
            }
        }
    }

    private fun toast(msg: String) = Toast.makeText(this, msg, Toast.LENGTH_LONG).show()
}
