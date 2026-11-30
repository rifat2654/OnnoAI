import { config, assertProductionSafety } from './config.js';
import { openDb } from './db.js';
import { createApp } from './app.js';
import { createBot } from './bot.js';
import { verifySmtp } from './mailer.js';

assertProductionSafety();
const db = openDb(config.databasePath);
const app = createApp(db);
app.listen(config.port, () => console.log(`ONNO AI API listening on :${config.port}`));
void verifySmtp();

if (config.botToken) {
  const bot = createBot(db);
  bot.start({ onStart: () => console.log(`ONNO AI bot @${config.botUsername} started (long polling)`) })
    .catch((e) => console.error('Bot failed to start:', e));
} else {
  console.warn('BOT_TOKEN not set — API only mode (bot disabled).');
}
