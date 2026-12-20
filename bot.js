import { Telegraf, Markup } from "telegraf";
import http from "http";

const BOT_TOKEN = process.env.BOT_TOKEN;
const MINI_APP_URL = process.env.MINI_APP_URL || "https://example.com";
const ADMIN_CHAT_ID = process.env.ADMIN_CHAT_ID;

if (!BOT_TOKEN) throw new Error("Missing BOT_TOKEN environment variable");

const bot = new Telegraf(BOT_TOKEN);

const pendingDeposits = new Map();
const pendingWithdraws = new Map();
const userBalances = new Map();
const referredUsers = new Set();
let depCounter = 100;
let wdCounter = 100;

const MENU_BUTTONS = new Set([
  "💰 Balance",
  "👤 Profile",
  "📥 Deposit",
  "📤 Withdraw",
  "👥 Invite & Earn",
  "📜 History",
]);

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
      message: `በቂ ቀሪ ሂሳብ የለዎትም። የአሁኑ ቀሪ ሂሳብ፦ ${Number(userBalance ?? 0).toFixed(2)} ETB`,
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
  const userId = ctx.from.id;
  const payload = (ctx.startPayload || "").trim();

  if (!userBalances.has(userId)) {
    userBalances.set(userId, 20);
  }

  const referrerId = Number(payload);
  if (
    payload &&
    Number.isFinite(referrerId) &&
    referrerId !== userId &&
    !referredUsers.has(userId)
  ) {
    referredUsers.add(userId);
    const refBal = userBalances.get(referrerId) || 0;
    userBalances.set(referrerId, refBal + 10);
  }

  ctx.reply(
    "🎉 እንኳን ወደ My Bingo Zone በደህና መጡ! 20 ETB የመጀመሪያ ቦነስ ተሰጥቶዎታል። ከታች ያሉትን ቁልፎች ይጠቀሙ፦",
    mainMenu()
  );
});

bot.help((ctx) => ctx.reply("እርዳታ ለማግኘት ከታች ያሉትን ቁልፎች ይጠቀሙ።"));

bot.hears("💰 Balance", (ctx) => {
  const bal = userBalances.get(ctx.from.id) || 0;
  ctx.reply(`ቀሪ ሂሳብ፦ ${bal.toFixed(2)} ETB`);
});

bot.hears("👤 Profile", (ctx) => {
  ctx.reply(`መለያ፦ @${ctx.from.username || ctx.from.first_name}`);
});

bot.hears("📥 Deposit", (ctx) => {
  ctx.reply(
    "ገቢ ለማድረግ የሚፈልጉትን መንገድ ይምረጡ፦",
    Markup.inlineKeyboard([
      [Markup.button.callback("📱 Telebirr", "dep_telebirr")],
      [Markup.button.callback("🏦 CBE Birr", "dep_cbe")],
    ])
  );
});

bot.action("dep_telebirr", async (ctx) => {
  await ctx.answerCbQuery();
  const userId = ctx.from.id;
  pendingWithdraws.delete(userId);
  pendingDeposits.set(userId, { step: "amount", method: "Telebirr" });
  await ctx.reply(
    "📱 Telebirr Deposit\n" +
      "አካውንት/ስልክ፦ 0990316863\n" +
      "ስም፦ Omer\n\n" +
      "ገንዘብ ከላኩ በኋላ የላኩትን መጠን በቁጥር ያስገቡ (ቢያንስ 50 ETB)፦"
  );
});

bot.action("dep_cbe", async (ctx) => {
  await ctx.answerCbQuery();
  await ctx.reply("🏦 CBE Birr አማራጭ በቅርቡ ይታከላል።");
});

bot.hears("📤 Withdraw", (ctx) => {
  const userId = ctx.from.id;
  const bal = userBalances.get(userId) || 0;
  pendingDeposits.delete(userId);
  pendingWithdraws.set(userId, { step: "amount" });
  ctx.reply(
    `ገንዘብ ለማውጣት የሚፈልጉትን መጠን በቁጥር ያስገቡ (ቢያንስ 200 ETB)።\nየአሁኑ ቀሪ ሂሳብ፦ ${bal.toFixed(2)} ETB`
  );
});

bot.hears("👥 Invite & Earn", (ctx) => {
  ctx.reply(
    `የግብዣ ሊንክዎ፦ https://t.me/My_bingo_zone_bot?start=${ctx.from.id}`
  );
});

bot.hears("📜 History", (ctx) => {
  ctx.reply("የቀረቡ የቅርብ እንቅስቃሴዎች እዚህ ይታያሉ።");
});

bot.on("photo", async (ctx) => {
  const userId = ctx.from.id;
  const state = pendingDeposits.get(userId);
  if (!state || state.step !== "txid") return;

  const depId = `DEP-${++depCounter}`;
  pendingDeposits.delete(userId);
  const photoId = ctx.message.photo[ctx.message.photo.length - 1].file_id;

  await ctx.reply(
    `✅ የክፍያ ፎቶ (${depId}) ለማረጋገጫ ተልኳል። ሲጸድቅ ሂሳብዎ ይዘምናል።`
  );

  if (ADMIN_CHAT_ID) {
    await ctx.telegram.sendPhoto(ADMIN_CHAT_ID, photoId, {
      caption:
        `📥 Telebirr Deposit (${depId})\n` +
        `ተጠቃሚ፦ @${ctx.from.username || ctx.from.first_name} (${userId})\n` +
        `መጠን፦ ${state.amount} ETB`,
      reply_markup: Markup.inlineKeyboard([
        [
          Markup.button.callback(
            "✅ Approve",
            `approve_${userId}_${state.amount}_${depId}`
          ),
          Markup.button.callback("❌ Reject", `reject_${userId}_${depId}`),
        ],
      ]).reply_markup,
    });
  }
});

bot.on("text", async (ctx, next) => {
  const userId = ctx.from.id;
  const text = ctx.message.text.trim();

  if (MENU_BUTTONS.has(text)) {
    pendingDeposits.delete(userId);
    pendingWithdraws.delete(userId);
    return next();
  }

  const depState = pendingDeposits.get(userId);
  if (depState) {
    if (depState.step === "amount") {
      const dep = validateDepositAmount(text);
      if (!dep.ok) {
        return ctx.reply(dep.message);
      }
      depState.amount = dep.amount;
      depState.step = "txid";
      return ctx.reply(
        `መጠን፦ ${dep.amount} ETB ተመዝግቧል።\n` +
          "እባክዎ የTelebirr TxID ይላኩ ወይም የደረሰኝ ፎቶ (screenshot) ይላኩ፦"
      );
    }

    if (depState.step === "txid") {
      const depId = `DEP-${++depCounter}`;
      pendingDeposits.delete(userId);

      await ctx.reply(
        `✅ ጥያቄዎ (${depId}) ለማረጋገጫ ተልኳል። ሲጸድቅ ሂሳብዎ ይዘምናል።`
      );

      if (ADMIN_CHAT_ID) {
        await ctx.telegram.sendMessage(
          ADMIN_CHAT_ID,
          `📥 Telebirr Deposit (${depId})\n` +
            `ተጠቃሚ፦ @${ctx.from.username || ctx.from.first_name} (${userId})\n` +
            `መጠን፦ ${depState.amount} ETB\n` +
            `TxID፦ ${text}`,
          Markup.inlineKeyboard([
            [
              Markup.button.callback(
                "✅ Approve",
                `approve_${userId}_${depState.amount}_${depId}`
              ),
              Markup.button.callback("❌ Reject", `reject_${userId}_${depId}`),
            ],
          ])
        );
      }
      return;
    }
  }

  const wdState = pendingWithdraws.get(userId);
  if (wdState && wdState.step === "amount") {
    const bal = userBalances.get(userId) || 0;
    const wd = validateWithdrawAmount(text, bal);
    if (!wd.ok) {
      return ctx.reply(wd.message);
    }

    wdState.amount = wd.amount;
    wdState.step = "account";
    return ctx.reply(
      `መጠን፦ ${wd.amount} ETB ተመዝግቧል።\nእባክዎ የሚቀበሉበትን የTelebirr ወይም የባንክ አካውንት ያስገቡ፦`
    );
  }

  if (wdState && wdState.step === "account") {
    const wdId = `WD-${++wdCounter}`;
    const bal = userBalances.get(userId) || 0;
    if (wdState.amount > bal) {
      pendingWithdraws.delete(userId);
      return ctx.reply(`በቂ ቀሪ ሂሳብ የለዎትም። የአሁኑ ቀሪ ሂሳብ፦ ${bal.toFixed(2)} ETB`);
    }

    userBalances.set(userId, bal - wdState.amount);
    pendingWithdraws.delete(userId);

    await ctx.reply(
      `✅ የማውጫ ጥያቄዎ (${wdId}) ለ${wdState.amount} ETB ተመዝግቧል።`
    );

    if (ADMIN_CHAT_ID) {
      await ctx.telegram.sendMessage(
        ADMIN_CHAT_ID,
        `📤 Withdraw Request (${wdId})\n` +
          `ተጠቃሚ፦ @${ctx.from.username || ctx.from.first_name} (${userId})\n` +
          `መጠን፦ ${wdState.amount} ETB\n` +
          `አካውንት፦ ${text}`
      );
    }
    return;
  }

  return next();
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
    `✅ Telebirr deposit (${depId}) በ${amount} ETB ጸድቋል። አሁን ቀሪ ሂሳብዎ፦ ${nextBalance.toFixed(2)} ETB`
  );
});

bot.action(/^reject_(\d+)_(.+)$/, async (ctx) => {
  const userId = Number(ctx.match[1]);
  const depId = ctx.match[2];

  await ctx.answerCbQuery("ተቀባይነት አላገኘም");
  await ctx.editMessageReplyMarkup({ inline_keyboard: [] }).catch(() => {});
  await ctx.telegram.sendMessage(
    userId,
    `❌ Telebirr deposit (${depId}) አልተረጋገጠም። እባክዎ TxID ወይም ደረሰኝ እንደገና ያረጋግጡ።`
  );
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
