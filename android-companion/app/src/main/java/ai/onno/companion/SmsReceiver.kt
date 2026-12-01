package ai.onno.companion

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.provider.Telephony

/**
 * Listens for incoming SMS and forwards ONLY messages from the four
 * payment providers' sender IDs. Everything else — OTPs, personal
 * messages, other senders — is ignored completely and never stored
 * or transmitted. The server parses the text; this receiver makes no
 * payment decisions.
 */
class SmsReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Telephony.Sms.Intents.SMS_RECEIVED_ACTION) return
        if (SyncManager.isPaused(context)) return
        val messages = Telephony.Sms.Intents.getMessagesFromIntent(intent) ?: return
        if (messages.isEmpty()) return
        val sender = messages[0].originatingAddress ?: return
        if (!isProviderSender(sender)) return
        val body = messages.joinToString("") { it.messageBody ?: "" }
        val ts = messages[0].timestampMillis
        val db = OutboxDb(context)
        if (db.enqueue(sender, body, ts)) {
            SyncManager.syncNow(context)
        }
    }

    companion object {
        private val PROVIDER_SENDERS = listOf("bkash", "nagad", "rocket", "upay", "16216")
        fun isProviderSender(sender: String): Boolean {
            val s = sender.lowercase()
            return PROVIDER_SENDERS.any { s.contains(it) }
        }
    }
}
