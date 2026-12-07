import { config, assertProductionSafety } from './config.js';
import { openDb } from './db.js';
import { createApp } from './app.js';
import { createBot } from './bot.js';
import { setFlowNotifier, runDueWorkflows, runDueReminders, runFlowMaintenance } from './flow.js';
import { verifySmtp } from './mailer.js';
import { ensureTtsBn } from './ttsBn.js';
import { detectOffice } from './office.js';

assertProductionSafety();
const db = openDb(config.databasePath);
const app = createApp(db);
app.listen(config.port, () => console.log(`ONNO AI API listening on :${config.port}`));
void verifySmtp();
/* Bengali TTS assets download once into the data volume; the module
 * reports 'unavailable' honestly if anything fails. Never blocks boot. */
void ensureTtsBn(config.uploadsDir);
/* Stage 9E: probe for the LibreOffice converter (present only in the
 * Docker image). The office endpoints report honestly until ready. */
void detectOffice();

if (config.botToken) {
  const bot = createBot(db);
  // Phase 7: notifications deliver through the bot (in-app rows are
  // always stored; Telegram delivery respects the user's preference).
  setFlowNotifier(async (telegramId, text) => { await bot.api.sendMessage(telegramId, text); });
  bot.start({ onStart: () => console.log(`ONNO AI bot @${config.botUsername} started (long polling)`) })
    .catch((e) => console.error('Bot failed to start:', e));
} else {
  console.warn('BOT_TOKEN not set — API only mode (bot disabled).');
}

// Phase 7 scheduler: due workflows + due reminders, every minute.
// Step A adds the Flow maintenance sweep to the same tick (stuck-run
// reaper, approval expiry, delay resume) and runs it once at boot so
// runs abandoned by a restart are closed immediately, not an hour in.
void runFlowMaintenance(db).catch((e) => console.error('[flow] maintenance error:', e instanceof Error ? e.message : e));
setInterval(() => {
  runDueReminders(db);
  void runDueWorkflows(db).catch((e) => console.error('[flow] scheduler error:', e instanceof Error ? e.message : e));
  void runFlowMaintenance(db).catch((e) => console.error('[flow] maintenance error:', e instanceof Error ? e.message : e));
}, 60_000);
