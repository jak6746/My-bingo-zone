import { Telegraf, Markup } from "telegraf";
import http from "http";

const BOT_TOKEN = process.env.BOT_TOKEN;
const MINI_APP_URL = process.env.MINI_APP_URL || "https://example.com";

if (!BOT_TOKEN) throw new Error("Missing BOT_TOKEN environment variable");

const bot = new Telegraf(BOT_TOKEN);

bot.start((ctx) => {
  ctx.reply(
    "🎱 እንኳን ወደ My Bingo Zone በደህና መጡ!\nካርድ ይምረጡ፣ ቁጥሮችን ይከታተሉ እና ያሸንፉ።",
    Markup.keyboard([
      [Markup.button.webApp("🎮 Play Bingo", MINI_APP_URL)],
      ["💰 Balance", "👤 Profile"],
      ["📥 Deposit", "📤 Withdraw"],
      ["👥 Invite & Earn", "📜 History"],
    ]).resize()
  );
});

bot.help((ctx) => ctx.reply("እርዳታ ለማግኘት ከታች ያሉትን ቁልፎች ይጠቀሙ።"));
bot.hears("💰 Balance", (ctx) => ctx.reply("ቀሪ ሂሳብዎ፡ 0.00"));
bot.hears("👤 Profile", (ctx) => ctx.reply(`መለያ፡ @${ctx.from.username || ctx.from.first_name}`));
bot.hears("📥 Deposit", (ctx) => ctx.reply("ገቢ ለማድረግ የመክፈያ መንገድ ይምረጡ።"));
bot.hears("📤 Withdraw", (ctx) => ctx.reply("ገንዘብ ለማውጣት መጠን እና አካውንት ያስገቡ።"));
bot.hears("👥 Invite & Earn", (ctx) => ctx.reply(`የግብዣ ሊንክዎ፡ https://t.me/My_bingo_zone_bot?start=${ctx.from.id}`));
bot.hears("📜 History", (ctx) => ctx.reply("የቅርብ ጊዜ እንቅስቃሴዎች እዚህ ይታያሉ።"));

bot.launch();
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
