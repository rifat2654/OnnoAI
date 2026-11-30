# ONNO AI সেটআপ — সহজ ধাপে ধাপে (Rifat-এর জন্য)

⚠️ **নিয়ম: Bot Token কখনো চ্যাটে পেস্ট করবেন না।** Token শুধু BotFather → Railway Variables-এ যাবে।

## ধাপ ১ — বট তৈরি (BotFather)
1. Telegram-এ **@BotFather** খুলুন → `/newbot` পাঠান
2. Name দিন: **ONNO AI**
3. Username দিন (শেষে `bot` থাকতে হবে), যেমন: **OnnoAI_bot** (অন্য কেউ নিয়ে থাকলে OnnoAI_BD_bot চেষ্টা করুন)
4. BotFather একটা **Token** দেবে — ওটা কপি করে নিজের কাছে রাখুন, কারো সাথে শেয়ার করবেন না

## ধাপ ২ — আপনার Telegram ID বের করুন
1. Telegram-এ **@userinfobot** খুলুন → Start চাপুন
2. একটা সংখ্যা দেখাবে (যেমন 123456789) — এটাই আপনার ID, এটা দিয়েই আপনি **Owner** হবেন

## ধাপ ৩ — GitHub-এ কোড তুলুন
আমি বলে দিলে Muse নিজে repo বানিয়ে push করে দেবে (আপনাকে কিছু করতে হবে না), অথবা আপনি চাইলে পরে করা যাবে।

## ধাপ ৪ — Railway-তে Deploy
1. **railway.com** → New Project → Deploy from GitHub → **ONNO AI repo** বেছে নিন
2. সার্ভিসে ক্লিক → **Variables** ট্যাবে এইগুলো একটা একটা যোগ করুন:
   - `BOT_TOKEN` = ধাপ ১-এর Token (শুধু এখানে বসাবেন)
   - `BOT_USERNAME` = আপনার বটের username (@ ছাড়া)
   - `OWNER_TELEGRAM_IDS` = ধাপ ২-এর আপনার ID
   - `ADMIN_SECRET` = নিজে বানানো লম্বা গোপন শব্দ (কমপক্ষে ১৬ অক্ষর)
   - `DATABASE_PATH` = `/data/onno.db`
   - `NODE_ENV` = `production`
3. **Volumes**: সার্ভিস → Settings → Volume যোগ করুন, Mount path: `/data`
4. **Domain**: Settings → Networking → Generate Domain — একটা লিংক পাবেন
5. ওই লিংকটা Variables-এ যোগ করুন: `WEBAPP_URL` = ওই লিংক (শেষে `/` ছাড়া) → অটো redeploy হবে

## ধাপ ৫ — BotFather-এ Mini App বাটন
1. @BotFather → `/mybots` → আপনার বট → **Bot Settings → Menu Button**
2. URL দিন: `<আপনার WEBAPP_URL>/app` , নাম দিন: **Open ONNO AI**

## ধাপ ৬ — টেস্ট করুন ✅
1. নিজের বট খুলে **Start** চাপুন → Welcome মেসেজ + মেনু আসবে
2. ছয়টা বাটন একে একে চাপুন → প্রতিটায় **Coming Soon** দেখাবে
3. **My Account** চাপুন → আপনার নাম, ID, Role: Customer দেখাবে
4. `/owner` লিখে পাঠান → Owner Panel আসবে (শুধু আপনার ID থেকেই আসবে, অন্য কারো আসবে না)

## ধাপ ৭ — Owner Dashboard দিয়ে প্রোডাক্ট যোগ করা 👑
1. ব্রাউজারে খুলুন: `<আপনার লিংক>/admin` (যেমন https://....up.railway.app/admin)
2. **ADMIN_SECRET** (Railway Variables-এ যেটা বসিয়েছিলেন) দিয়ে **Load dashboard** চাপুন
3. ফর্মে প্রোডাক্টের নাম, Section (Market/Books), Category, বিবরণ, দাম (0 = ফ্রি), চাইলে Discount দাম, Cover ছবি আর Digital ফাইল (PDF/ZIP ইত্যাদি) দিয়ে **Save** করুন — প্রথমে Draft থাকবে
4. **👁 Preview** দিয়ে কাস্টমার কী দেখবে যাচাই করুন, তারপর তালিকা থেকে **🚀 Publish** চাপলেই কাস্টমাররা Mini App-এ দেখতে পাবে। **🙈 Hide** দিলে আবার লুকিয়ে যাবে
5. ⚠️ পেমেন্ট এখনো চালু হয়নি — দামি প্রোডাক্টের Buy Now চাপলে কাস্টমার "payments are not open yet" দেখবে; ফ্রি প্রোডাক্টের ফাইল সরাসরি ডাউনলোড হবে

## সমস্যা হলে
- বট জবাব না দিলে: Railway → Deployments → Logs দেখুন, অথবা আমাকে বলুন, আমি যাচাই করে দেবো।
- Token ভুল করে কোথাও শেয়ার হয়ে গেলে: @BotFather → `/revoke` দিয়ে নতুন Token নিন, Railway Variables-এ বদলে দিন।
