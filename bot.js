import { Telegraf, Markup } from "telegraf";
import http from "http";
import pg from "pg";

const BOT_TOKEN = process.env.BOT_TOKEN;
const MINI_APP_URL =
  process.env.MINI_APP_URL || "https://jak6746.github.io/My-bingo-zone/";
const ADMIN_CHAT_ID = process.env.ADMIN_CHAT_ID
  ? Number(process.env.ADMIN_CHAT_ID)
  : null;
const DATABASE_URL = process.env.DATABASE_URL;
const PORT = Number(process.env.PORT || 10000);
const DEPOSIT_PHONE = "0990316863";
const DEPOSIT_NAME = "Omer";

if (!BOT_TOKEN) throw new Error("Missing BOT_TOKEN environment variable");

const pool = DATABASE_URL
  ? new pg.Pool({
      connectionString: DATABASE_URL,
      ssl: { rejectUnauthorized: false },
    })
  : null;

const bot = new Telegraf(BOT_TOKEN);
const pendingAction = new Map();

const MENU_BUTTONS = new Set([
  "💰 Balance",
  "👤 Profile",
  "💳 Deposit",
  "📤 Withdraw",
  "👥 Invite & Earn",
  "📜 History",
]);

async function initDb() {
  if (!pool) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      telegram_id BIGINT PRIMARY KEY,
      username TEXT DEFAULT '',
      balance NUMERIC(12,2) NOT NULL DEFAULT 20.00,
      referred_by BIGINT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS transactions (
      id SERIAL PRIMARY KEY,
      telegram_id BIGINT NOT NULL REFERENCES users(telegram_id) ON DELETE CASCADE,
      type TEXT NOT NULL,
      amount NUMERIC(12,2) NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
}

async function ensureUser(ctx, referrerId = null) {
  const userId = Number(ctx.from.id);
  const username = ctx.from.username
    ? `@${ctx.from.username}`
    : ctx.from.first_name || "User";

  if (!pool) {
    return { telegram_id: userId, username, balance: "20.00" };
  }

  const existing = await pool.query(
    "SELECT * FROM users WHERE telegram_id = $1",
    [userId]
  );
  if (existing.rows.length > 0) {
    if (existing.rows[0].username !== username) {
      await pool.query(
        "UPDATE users SET username = $1 WHERE telegram_id = $2",
        [username, userId]
      );
    }
    return existing.rows[0];
  }

  const validRef =
    referrerId &&
    Number.isFinite(Number(referrerId)) &&
    Number(referrerId) !== userId
      ? Number(referrerId)
      : null;

  const inserted = await pool.query(
    `INSERT INTO users (telegram_id, username, balance, referred_by)
     VALUES ($1, $2, 20.00, $3)
     RETURNING *`,
    [userId, username, validRef]
  );

  if (validRef) {
    await pool.query(
      `INSERT INTO users (telegram_id, username, balance)
       VALUES ($1, '', 20.00)
       ON CONFLICT (telegram_id) DO NOTHING`,
      [validRef]
    );
    await pool.query(
      "UPDATE users SET balance = balance + 10.00 WHERE telegram_id = $1",
      [validRef]
    );
  }

  return inserted.rows[0];
}

async function addTx(userId, type, amount, status = "PENDING") {
  if (!pool) return;
  await pool.query(
    `INSERT INTO transactions (telegram_id, type, amount, status)
     VALUES ($1, $2, $3, $4)`,
    [Number(userId), type, amount, status]
  );
}

function validateDepositAmount(rawText) {
  const amount = Number(String(rawText ?? "").trim());
  if (!Number.isFinite(amount) || amount < 50) {
    return {
      ok: false,
      message: "ከታች ያለው የማስገቢያ መጠን 50 ETB ነው። እባክህ 50 ETB ወይም ከዚያ በላይ ያስገባ።",
    };
  }
  return { ok: true, amount };
}

function validateWithdrawAmount(rawText, userBalance) {
  const amount = Number(String(rawText ?? "").trim());
  if (!Number.isFinite(amount) || amount < 200) {
    return {
      ok: false,
      message: "ከታች ያለው የማውጫ መጠን 200 ETB ነው። እባክህ 200 ETB ወይም ከዚያ በላይ ያስገባ።",
    };
  }
  if (amount > Number(userBalance ?? 0)) {
    return {
      ok: false,
      message: `በቂ ቀሪ ሂሳብ የለዎትም። የአሁኑ ቀሪ ሂሳብ፦ ${Number(
        userBalance ?? 0
      ).toFixed(2)} ETB`,
    };
  }
  return { ok: true, amount };
}

function mainMenu() {
  return Markup.keyboard([
    [Markup.button.webApp("🎮 Play Bingo", MINI_APP_URL)],
    ["💰 Balance", "👤 Profile"],
    ["💳 Deposit", "📤 Withdraw"],
    ["👥 Invite & Earn", "📜 History"],
  ]).resize();
}

bot.start(async (ctx) => {
  const payload = (ctx.startPayload || "").trim();
  const referrerId = payload ? Number(payload) : null;
  await ensureUser(ctx, referrerId);
  await ctx.reply(
    "እንኳን ወደ My Bingo Zone በደህና መጡ! 20 ETB የመጀመሪያ ቦነስ ተሰጥቶታል።",
    mainMenu()
  );
});

bot.hears("💰 Balance", async (ctx) => {
  const user = await ensureUser(ctx);
  await ctx.reply(
    `የአሁኑ ቀሪ ሂሳብ፦ ${Number(user.balance).toFixed(2)} ETB`
  );
});

bot.hears("👤 Profile", async (ctx) => {
  const user = await ensureUser(ctx);
  await ctx.reply(`መለያ፦ ${user.username || `@${ctx.from.id}`}`);
});

bot.hears("💳 Deposit", async (ctx) => {
  await ensureUser(ctx);
  pendingAction.set(ctx.from.id, "DEPOSIT");
  await ctx.reply(
    `Telebirr Deposit\nስም፦ ${DEPOSIT_PHONE} - ${DEPOSIT_NAME}\nበመጀመሪያ በስልክ ገንዘብ ልከው መጠን ያስገቡ (ቢያንስ 50 ETB)`
  );
});

bot.hears("📤 Withdraw", async (ctx) => {
  const user = await ensureUser(ctx);
  pendingAction.set(ctx.from.id, "WITHDRAW");
  await ctx.reply(
    `ገንዘብ ለማውጣት የሚፈልጉትን መጠን ያስገቡ (ቢያንስ 200 ETB)።\nየአሁኑ ቀሪ ሂሳብ፦ ${Number(
      user.balance
    ).toFixed(2)} ETB`
  );
});

bot.hears("👥 Invite & Earn", async (ctx) => {
  await ensureUser(ctx);
  const botUsername = ctx.botInfo?.username || "My_bingo_zone_bot";
  await ctx.reply(
    `የግብዣ ሊንክዎ፦ https://t.me/${botUsername}?start=${ctx.from.id}`
  );
});

bot.hears("📜 History", async (ctx) => {
  await ensureUser(ctx);
  if (!pool) {
    await ctx.reply("የቅርብ የቀርብ እንቅስቃሴዎች የሉም።");
    return;
  }
  const res = await pool.query(
    `SELECT type, amount, status
     FROM transactions
     WHERE telegram_id = $1
     ORDER BY id DESC
     LIMIT 10`,
    [Number(ctx.from.id)]
  );
  if (res.rows.length === 0) {
    await ctx.reply("የቅርብ የቀርብ እንቅስቃሴዎች የሉም።");
    return;
  }
  const lines = res.rows.map(
    (r) => `• ${r.type}: ${Number(r.amount).toFixed(2)} ETB (${r.status})`
  );
  await ctx.reply(`📜 የቅርብ እንቅስቃሴዎች፦\n${lines.join("\n")}`);
});

bot.command("approve_dep", async (ctx) => {
  if (!ADMIN_CHAT_ID || Number(ctx.from.id) !== ADMIN_CHAT_ID || !pool) return;
  const [, targetId, amountStr] = ctx.message.text.trim().split(/\s+/);
  const amount = Number(amountStr);
  if (!targetId || !Number.isFinite(amount) || amount <= 0) {
    return ctx.reply("Usage: /approve_dep <telegram_id> <amount>");
  }
  await pool.query(
    "UPDATE users SET balance = balance + $1 WHERE telegram_id = $2",
    [amount, Number(targetId)]
  );
  await addTx(Number(targetId), "DEPOSIT", amount, "APPROVED");
  await ctx.reply(`Approved ${amount.toFixed(2)} ETB for ${targetId}`);
});

bot.on("text", async (ctx) => {
  const text = (ctx.message.text || "").trim();
  if (MENU_BUTTONS.has(text)) return;

  const action = pendingAction.get(ctx.from.id);
  if (!action) return;

  const user = await ensureUser(ctx);

  if (action === "DEPOSIT") {
    const check = validateDepositAmount(text);
    if (!check.ok) return ctx.reply(check.message);
    pendingAction.delete(ctx.from.id);
    await addTx(user.telegram_id, "DEPOSIT", check.amount, "PENDING");
    if (ADMIN_CHAT_ID) {
      await bot.telegram.sendMessage(
        ADMIN_CHAT_ID,
        `💳 Deposit Request\nUser: ${user.username} (${user.telegram_id})\nAmount: ${check.amount.toFixed(
          2
        )} ETB\nApprove: /approve_dep ${user.telegram_id} ${check.amount}`
      );
    }
    await ctx.reply(
      `✅ የ ${check.amount.toFixed(2)} ETB የማስገቢያ ጥያቄ ተመዝግቧል።`
    );
  }

  if (action === "WITHDRAW") {
    const check = validateWithdrawAmount(text, user.balance);
    if (!check.ok) return ctx.reply(check.message);
    pendingAction.delete(ctx.from.id);
    if (pool) {
      await pool.query(
        "UPDATE users SET balance = balance - $1 WHERE telegram_id = $2",
        [check.amount, user.telegram_id]
      );
    }
    await addTx(user.telegram_id, "WITHDRAW", check.amount, "PENDING");
    if (ADMIN_CHAT_ID) {
      await bot.telegram.sendMessage(
        ADMIN_CHAT_ID,
        `📤 Withdraw Request\nUser: ${user.username} (${user.telegram_id})\nAmount: ${check.amount.toFixed(
          2
        )} ETB`
      );
    }
    await ctx.reply(
      `✅ የ ${check.amount.toFixed(2)} ETB የማውጫ ጥያቄ ተልኳል።`
    );
  }
});

const server = http.createServer(async (req, res) => {
  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, x-telegram-init-data",
    });
    return res.end();
  }

  if (req.url && req.url.startsWith("/api/state")) {
    try {
      const url = new URL(req.url, "http://localhost");
      const telegramId = Number(url.searchParams.get("telegram_id") || 0);

      let balance = 20;
      if (pool && telegramId) {
        const r = await pool.query(
          "SELECT balance FROM users WHERE telegram_id = $1",
          [telegramId]
        );
        if (r.rows.length > 0) balance = Number(r.rows[0].balance);
      }

      res.writeHead(200, {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": "*",
      });
      return res.end(
        JSON.stringify({
          roundId: "round-1",
          roundStatus: "WAITING",
          secondsLeft: 52,
          balance,
          mainBalance: 0,
        })
      );
    } catch {
      res.writeHead(500, {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": "*",
      });
      return res.end(JSON.stringify({ error: "state_error" }));
    }
  }

  res.writeHead(200, { "Content-Type": "text/plain" });
  res.end("OK");
});

server.listen(PORT, () => {
  console.log(`Health server listening on ${PORT}`);
});

async function startBot() {
  try {
    await initDb();
    await bot.telegram.deleteWebhook({ drop_pending_updates: false });
    await bot.launch({ dropPendingUpdates: true });
    console.log("My Bingo Zone bot is running with PostgreSQL");
  } catch (err) {
    if (err?.response?.error_code === 409) {
      console.log("409 conflict: retrying in 10s...");
      setTimeout(startBot, 10000);
      return;
    }
    console.error("Bot launch error:", err);
    setTimeout(startBot, 10000);
  }
}

startBot();

process.once("SIGINT", () => bot.stop("SIGINT"));
process.once("SIGTERM", () => bot.stop("SIGTERM"));
