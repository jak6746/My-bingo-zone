import { Telegraf, Markup } from "telegraf";
import http from "http";

const BOT_TOKEN = process.env.BOT_TOKEN;
const MINI_APP_URL = process.env.MINI_APP_URL || "https://example.com";
const ADMIN_CHAT_ID = process.env.ADMIN_CHAT_ID;

if (!BOT_TOKEN) throw new Error("Missing BOT_TOKEN environment variable");

const bot = new Telegraf(BOT_TOKEN);

const pendingDeposits = new Map();
const userBalances = new Map();
let depCounter = 100;
function validateDepositAmount(rawText) {
  const amount = Number(String(rawText ?? "").trim());
  if (!Number.isFinite(amount) || amount < 50) {
    return {
      ok: false,
      message: "ዝቅተኛው የማስገቢያ መጠን 50 ETB ነው። እባክዎ 50 ETB ወይም ከዚያ በላይ ያስገቡ።",
    };
  }
  return { ok: true, amount };
}

function validateWithdrawAmount(rawText, userBalance) {
  const amount = Number(String(rawText ?? "").trim());
  if (!Number.isFinite(amount) || amount < 200) {
    return {
      ok: false,
      message: "ዝቅተኛው የማውጫ መጠን 200 ETB ነው። እባክዎ 200 ETB ወይም ከዚያ በላይ ያስገቡ።",
    };
  }
  if (amount > Number(userBalance ?? 0)) {
    return {
      ok: false,
      message: `በቂ ቀሪ ሂሳብ የለዎትም። የአሁኑ ቀሪ ሂሳብ፡ ${userBalance} ETB`,
    };
  }
  return { ok: true, amount };
}

function mainMenu() {
  return Markup.keyboard([
    [Markup.button.webApp("🎮 Play Bingo", MINI_APP_URL)],
    ["💰 Balance", "👤 Profile"],
    ["📥 Deposit", "📤 Withdraw"],
    ["👥 Invite & Earn", "📜 History"],
  ]).resize();
}

bot.start((ctx) => {
  ctx.reply(
    "🎱 እንኳን ወደ My Bingo Zone በደህና መጡ! ከታች ያሉትን ቁልፎች ይጠቀሙ፦",
    mainMenu()
  );
});

bot.help((ctx) => ctx.reply("እርዳታ ለማግኘት ከታች ያሉትን ቁልፎች ይጠቀሙ።"));

bot.hears("💰 Balance", (ctx) => {
  const bal = userBalances.get(ctx.from.id) || 0;
  ctx.reply(`ቀሪ ሂሳብ፦ ${bal.toFixed(2)}`);
});

bot.hears("👤 Profile", (ctx) => {
  ctx.reply(`መለያ፦ @${ctx.from.username || ctx.from.first_name}`);
});

bot.hears("📥 Deposit", (ctx) => {
  ctx.reply(
    "ገቢ ለማድረግ የመክፈያ መንገድ ይምረጡ፦",
    Markup.inlineKeyboard([
      [Markup.button.callback("📱 Telebirr", "dep_telebirr")],
      [Markup.button.callback("🏦 CBE Birr", "dep_cbe")],
    ])
  );
});

bot.action("dep_telebirr", async (ctx) => {
  await ctx.answerCbQuery();
  const userId = ctx.from.id;
  pendingDeposits.set(userId, { step: "amount", method: "Telebirr" });
  await ctx.reply(
    "📱 Telebirr Deposit\n" +
      "አካውንት/ስልክ፦ 0990316863\n" +
      "ስም፦ Omer\n\n" +
      "ገንዘብ ከላኩ በኋላ የላኩትን መጠን በቁጥር ያስገቡ (ለምሳሌ፦ 100)።"
  );
});

bot.action("dep_cbe", async (ctx) => {
  await ctx.answerCbQuery();
  await ctx.reply("🏦 CBE Birr አማራጭ በቅርቡ ይታከላል።");
});

bot.on("photo", async (ctx) => {
  const userId = ctx.from.id;
  const state = pendingDeposits.get(userId);
  if (!state || state.step !== "txid") return;

  const depId = `DEP-${++depCounter}`;
  pendingDeposits.delete(userId);
  const photoId = ctx.message.photo[ctx.message.photo.length - 1].file_id;

  await ctx.reply(`✅ የደረሰኝ ፎቶ (${depId}) ለማረጋገጫ ተልኳል። ሲጸድቅ ሂሳብዎ ይዘምናል።`);

  if (ADMIN_CHAT_ID) {
    await ctx.telegram.sendPhoto(ADMIN_CHAT_ID, photoId, {
      caption:
        `📥 አዲስ Telebirr Deposit (${depId})\n` +
        `ተጠቃሚ፦ @${ctx.from.username || ctx.from.first_name} (${userId})\n` +
        `መጠን፦ ${state.amount} ETB`,
      reply_markup: Markup.inlineKeyboard([
        [
          Markup.button.callback("✅ Approve", `approve_${userId}_${state.amount}_${depId}`),
          Markup.button.callback("❌ Reject", `reject_${userId}_${depId}`),
        ],
      ]).reply_markup,
    });
  }
});

bot.on("text", async (ctx, next) => {
  const userId = ctx.from.id;
  const state = pendingDeposits.get(userId);
  if (!state) return next();

  const text = ctx.message.text.trim();

  if (state.step === "amount") {
    const amount = Number(text);
     
   const dep = validateDepositAmount(text);
if (!dep.ok) {
  return ctx.reply(dep.message);
}

    
    state.amount = amount;
    state.step = "txid";
    return ctx.reply(
      `መጠን፦ ${amount} ETB ተመዝግቧል።\n` +
        "አሁን የTelebirr TxID ይላኩ ወይም የደረሰኝ ፎቶ (screenshot) ይላኩ።"
    );
  }

  if (state.step === "txid") {
    const depId = `DEP-${++depCounter}`;
    pendingDeposits.delete(userId);

    await ctx.reply(`✅ ጥያቄዎ (${depId}) ለማረጋገጫ ተልኳል። ሲጸድቅ ሂሳብዎ ይዘምናል።`);

    if (ADMIN_CHAT_ID) {
      await ctx.telegram.sendMessage(
        ADMIN_CHAT_ID,
        `📥 አዲስ Telebirr Deposit (${depId})\n` +
          `ተጠቃሚ፦ @${ctx.from.username || ctx.from.first_name} (${userId})\n` +
          `መጠን፦ ${state.amount} ETB\n` +
          `TxID፦ ${text}`,
        Markup.inlineKeyboard([
          [
            Markup.button.callback("✅ Approve", `approve_${userId}_${state.amount}_${depId}`),
            Markup.button.callback("❌ Reject", `reject_${userId}_${depId}`),
          ],
        ])
      );
    }
  }
});

bot.action(/^approve_(\d+)_([\d.]+)_(.+)$/, async (ctx) => {
  const userId = Number(ctx.match[1]);
  const amount = Number(ctx.match[2]);
  const depId = ctx.match[3];

  const current = userBalances.get(userId) || 0;
  const nextBalance = current + amount;
  userBalances.set(userId, nextBalance);

  await ctx.answerCbQuery("ጸድቋል");
  await ctx.editMessageReplyMarkup({ inline_keyboard: [] }).catch(() => {});
  await ctx.telegram.sendMessage(
    userId,
    `🎉 የTelebirr deposit (${depId}) በ${amount} ETB ጸድቋል። አዲስ ቀሪ ሂሳብ፦ ${nextBalance.toFixed(2)}`
  );
});

bot.action(/^reject_(\d+)_(.+)$/, async (ctx) => {
  const userId = Number(ctx.match[1]);
  const depId = ctx.match[2];

  await ctx.answerCbQuery("ተ reject ተደርጓል");
  await ctx.editMessageReplyMarkup({ inline_keyboard: [] }).catch(() => {});
  await ctx.telegram.sendMessage(
    userId,
    `❌ የTelebirr deposit (${depId}) አልተረጋገጠም። እባክዎ TxID ወይም ደረሰኝ እንደገና ያረጋግጡ።`
  );
});

bot.hears("📤 Withdraw", (ctx) => {
  ctx.reply("ገንዘብ ለማውጣት መጠን እና አካውንት ያስገቡ።");
});

bot.hears("👥 Invite & Earn", (ctx) => {
  ctx.reply(`የግብዣ ሊንክዎ፦ https://t.me/My_bingo_zone_bot?start=${ctx.from.id}`);
});

bot.hears("📜 History", (ctx) => {
  ctx.reply("የቅርብ ጊዜ እንቅስቃሴዎች እዚህ ይታያሉ።");
});

bot.launch({ dropPendingUpdates: true });

process.once("SIGINT", () => bot.stop("SIGINT"));
process.once("SIGTERM", () => bot.stop("SIGTERM"));
console.log("My Bingo Zone bot is running...");

const PORT = process.env.PORT || 3000;
http
  .createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "text/plain" });
    res.end("OK");
  })
  .listen(PORT, () => {
    console.log(`HTTP health server listening on port ${PORT}`);
  });
