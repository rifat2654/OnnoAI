package ai.onno.companion

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import java.security.MessageDigest

data class OutboxItem(val id: Long, val sender: String, val body: String, val receivedAt: Long, val state: String, val attempts: Int)

/** Local queue of recognized payment SMS awaiting sync. Deduped by a
 *  hash of (sender, body, timestamp) so the same SMS is never queued
 *  twice; the server dedupes again by provider transaction ID. */
class OutboxDb(ctx: Context) : SQLiteOpenHelper(ctx, "onno_outbox.db", null, 1) {
    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL(
            "CREATE TABLE outbox (id INTEGER PRIMARY KEY AUTOINCREMENT, dedupe TEXT UNIQUE, sender TEXT, body TEXT, received_at INTEGER, state TEXT DEFAULT 'pending', attempts INTEGER DEFAULT 0, last_error TEXT, synced_at INTEGER)"
        )
    }
    override fun onUpgrade(db: SQLiteDatabase, old: Int, new: Int) {}

    fun enqueue(sender: String, body: String, receivedAt: Long): Boolean {
        val dedupe = sha256("$sender|$receivedAt|$body")
        val v = ContentValues().apply {
            put("dedupe", dedupe); put("sender", sender); put("body", body); put("received_at", receivedAt)
        }
        return writableDatabase.insertWithOnConflict("outbox", null, v, SQLiteDatabase.CONFLICT_IGNORE) != -1L
    }
    fun pending(limit: Int = 20): List<OutboxItem> {
        val out = mutableListOf<OutboxItem>()
        readableDatabase.query("outbox", arrayOf("id", "sender", "body", "received_at", "state", "attempts"), "state = 'pending'", null, null, null, "id ASC", limit.toString()).use { c ->
            while (c.moveToNext()) out.add(OutboxItem(c.getLong(0), c.getString(1), c.getString(2), c.getLong(3), c.getString(4), c.getInt(5)))
        }
        return out
    }
    fun markSent(id: Long) {
        writableDatabase.execSQL("UPDATE outbox SET state = 'sent', synced_at = ? WHERE id = ?", arrayOf(System.currentTimeMillis(), id))
    }
    fun markFailed(id: Long, error: String) {
        writableDatabase.execSQL("UPDATE outbox SET attempts = attempts + 1, last_error = ? WHERE id = ?", arrayOf(error.take(200), id))
    }
    fun counts(): Pair<Int, Int> {
        var pending = 0; var sent = 0
        readableDatabase.rawQuery("SELECT state, COUNT(*) FROM outbox GROUP BY state", null).use { c ->
            while (c.moveToNext()) { if (c.getString(0) == "pending") pending = c.getInt(1); if (c.getString(0) == "sent") sent = c.getInt(1) }
        }
        return pending to sent
    }
    fun recent(limit: Int = 30): List<String> {
        val out = mutableListOf<String>()
        readableDatabase.query("outbox", arrayOf("sender", "state", "received_at"), null, null, null, null, "id DESC", limit.toString()).use { c ->
            while (c.moveToNext()) out.add("${c.getString(0)} • ${c.getString(1)} • ${java.util.Date(c.getLong(2))}")
        }
        return out
    }
    private fun sha256(s: String): String =
        MessageDigest.getInstance("SHA-256").digest(s.toByteArray()).joinToString("") { "%02x".format(it) }
}
