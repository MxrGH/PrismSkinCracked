// SPDX-License-Identifier: GPL-3.0-only
// PrismSkinCracked self-hosted Yggdrasil-compatible skin service.
// Requires Node.js 20+. Never expose this service over plain HTTP in production.
"use strict";

const express = require("express");
const helmet = require("helmet");
const { rateLimit } = require("express-rate-limit");
const multer = require("multer");
const argon2 = require("argon2");
const Database = require("better-sqlite3");
const sharp = require("sharp");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const PORT = Number(process.env.PORT || 3000);
const ORIGIN = (process.env.PUBLIC_ORIGIN || "").replace(/\/$/, "");
if (!ORIGIN.startsWith("https://") && process.env.NODE_ENV === "production") {
  throw new Error("PUBLIC_ORIGIN must use HTTPS in production");
}
if (!ORIGIN) throw new Error("Set PUBLIC_ORIGIN to the externally reachable HTTPS URL");
const DATA_DIR = path.resolve(process.env.DATA_DIR || "./data");
const DB_FILE = path.resolve(process.env.DATABASE_FILE || path.join(DATA_DIR, "accounts.sqlite"));
const PRIVATE_KEY_FILE = path.resolve(process.env.PRIVATE_KEY_FILE || path.join(DATA_DIR, "signing-private.pem"));
const PUBLIC_KEY_FILE = path.resolve(process.env.PUBLIC_KEY_FILE || path.join(DATA_DIR, "signing-public.pem"));
const SKIN_DIR = path.join(DATA_DIR, "skins");
const TOKEN_TTL = Math.max(900, Number(process.env.TOKEN_TTL_SECONDS || 86400));
const REFRESH_TTL = Math.max(TOKEN_TTL, Number(process.env.REFRESH_TTL_SECONDS || 2592000));
const MAX_UPLOAD = Math.min(2 * 1024 * 1024, Math.max(1024, Number(process.env.MAX_UPLOAD_BYTES || 1048576)));

fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
fs.mkdirSync(SKIN_DIR, { recursive: true, mode: 0o755 });

function loadOrCreateKeys() {
  if (fs.existsSync(PRIVATE_KEY_FILE) && fs.existsSync(PUBLIC_KEY_FILE)) {
    return {
      privateKey: fs.readFileSync(PRIVATE_KEY_FILE, "utf8"),
      publicKey: fs.readFileSync(PUBLIC_KEY_FILE, "utf8")
    };
  }
  const pair = crypto.generateKeyPairSync("rsa", {
    modulusLength: 3072,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" }
  });
  fs.writeFileSync(PRIVATE_KEY_FILE, pair.privateKey, { mode: 0o600, flag: "wx" });
  fs.writeFileSync(PUBLIC_KEY_FILE, pair.publicKey, { mode: 0o644, flag: "wx" });
  return pair;
}
const keys = loadOrCreateKeys();

const db = new Database(DB_FILE);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    skin_model TEXT NOT NULL DEFAULT 'classic',
    skin_file TEXT,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS tokens (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK(kind IN ('access','refresh')),
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS tokens_user_id ON tokens(user_id);
  CREATE TABLE IF NOT EXISTS joins (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    server_id TEXT NOT NULL,
    joined_at INTEGER NOT NULL
  );
`);

const app = express();
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: "draft-7", legacyHeaders: false });
const uploadLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 12, standardHeaders: "draft-7", legacyHeaders: false });
app.disable("x-powered-by");
app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
app.use(express.json({ limit: "32kb" }));
app.use("/skins", express.static(SKIN_DIR, { fallthrough: false, immutable: true, maxAge: "7d" }));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD, files: 1 },
  fileFilter: (_req, file, cb) => {
    // MIME is only an early filter; sharp verifies the actual PNG contents.
    cb(null, file.mimetype === "image/png");
  }
});

const now = () => Math.floor(Date.now() / 1000);
const uuid = () => crypto.randomUUID().replace(/-/g, "");
const token = () => crypto.randomBytes(32).toString("base64url");
const hashToken = value => crypto.createHash("sha256").update(value).digest("hex");
const validName = value => typeof value === "string" && /^[A-Za-z0-9_]{3,16}$/.test(value);
const fail = (res, status, error, cause) => res.status(status).json({ error, errorMessage: cause });

function issueToken(userId, kind, ttl) {
  const raw = token();
  db.prepare("INSERT INTO tokens(token_hash,user_id,kind,expires_at) VALUES(?,?,?,?)")
    .run(hashToken(raw), userId, kind, now() + ttl);
  return raw;
}
function getToken(raw, kind) {
  if (typeof raw !== "string" || raw.length < 32 || raw.length > 256) return null;
  const row = db.prepare(`
    SELECT u.*, t.expires_at FROM tokens t JOIN users u ON u.id=t.user_id
    WHERE t.token_hash=? AND t.kind=? AND t.expires_at>?
  `).get(hashToken(raw), kind, now());
  return row || null;
}
function bearer(req) {
  const h = req.get("authorization") || "";
  return h.startsWith("Bearer ") ? h.slice(7) : "";
}
function requireAccess(req, res, next) {
  const user = getToken(bearer(req), "access");
  if (!user) return fail(res, 401, "ForbiddenOperationException", "Invalid or expired access token");
  req.user = user;
  next();
}
function profile(user) {
  return { id: user.id, name: user.username };
}
function signTexture(user) {
  const textures = {};
  if (user.skin_file) {
    const skin = { url: ORIGIN + "/skins/" + encodeURIComponent(user.skin_file) };
    if (user.skin_model === "slim") skin.metadata = { model: "slim" };
    textures.SKIN = skin;
  }
  const payload = {
    timestamp: Date.now(),
    profileId: user.id,
    profileName: user.username,
    textures
  };
  const value = Buffer.from(JSON.stringify(payload), "utf8").toString("base64");
  // authlib-injector verifies this as an RSA signature over the exact base64 value.
  const signature = crypto.sign("RSA-SHA1", Buffer.from(value, "utf8"), keys.privateKey).toString("base64");
  return { name: "textures", value, signature };
}
function sessionProfile(user, unsigned) {
  const result = { id: user.id, name: user.username };
  const property = signTexture(user);
  result.properties = [unsigned ? { name: property.name, value: property.value } : property];
  return result;
}

app.get("/", (_req, res) => res.json({
  meta: {
    serverName: "PrismSkinCracked Skin Server",
    implementationName: "PrismSkinCracked-Yggdrasil",
    implementationVersion: "1.0.0",
    links: { homepage: ORIGIN }
  },
  skinDomains: [new URL(ORIGIN).hostname],
  publicKey: keys.publicKey,
  signaturePublickey: keys.publicKey
}));

// Account registration is intentionally separate from Mojang/Microsoft login.
app.post("/api/register", authLimiter, async (req, res) => {
  const { username, password } = req.body || {};
  if (!validName(username) || typeof password !== "string" || password.length < 10 || password.length > 128) {
    return fail(res, 400, "IllegalArgumentException", "Username must be 3-16 ASCII letters/numbers/underscores; password must be 10-128 characters");
  }
  try {
    const id = uuid();
    const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
    db.prepare("INSERT INTO users(id,username,password_hash,created_at) VALUES(?,?,?,?)")
      .run(id, username, passwordHash, now());
    return res.status(201).json({ id, name: username });
  } catch (e) {
    if (String(e.code).includes("CONSTRAINT")) return fail(res, 409, "Conflict", "Username already exists");
    console.error("Registration failed:", e);
    return fail(res, 500, "InternalServerError", "Could not create account");
  }
});

app.post("/authserver/authenticate", authLimiter, async (req, res) => {
  const body = req.body || {};
  const username = body.username;
  const password = body.password;
  if (typeof username !== "string" || typeof password !== "string") {
    return fail(res, 400, "IllegalArgumentException", "username and password are required");
  }
  const user = db.prepare("SELECT * FROM users WHERE username=? COLLATE NOCASE").get(username);
  if (!user || !(await argon2.verify(user.password_hash, password).catch(() => false))) {
    return fail(res, 403, "ForbiddenOperationException", "Invalid credentials");
  }
  const accessToken = issueToken(user.id, "access", TOKEN_TTL);
  const refreshToken = issueToken(user.id, "refresh", REFRESH_TTL);
  return res.json({
    accessToken, refreshToken, clientToken: typeof body.clientToken === "string" ? body.clientToken : crypto.randomUUID(),
    selectedProfile: profile(user), availableProfiles: [profile(user)],
    user: { id: user.id, properties: [] }
  });
});

app.post("/authserver/refresh", authLimiter, (req, res) => {
  const body = req.body || {};
  const old = getToken(body.refreshToken || body.accessToken, body.refreshToken ? "refresh" : "access");
  if (!old) return fail(res, 403, "ForbiddenOperationException", "Invalid or expired access token");
  if (body.clientToken && typeof body.clientToken !== "string") {
    return fail(res, 400, "IllegalArgumentException", "Invalid clientToken");
  }
  db.prepare("DELETE FROM tokens WHERE user_id=? AND kind IN ('access','refresh')").run(old.id);
  return res.json({
    accessToken: issueToken(old.id, "access", TOKEN_TTL),
    refreshToken: issueToken(old.id, "refresh", REFRESH_TTL),
    clientToken: body.clientToken || crypto.randomUUID(),
    selectedProfile: profile(old), availableProfiles: [profile(old)]
  });
});

app.post("/authserver/validate", (req, res) => {
  const body = req.body || {};
  if (getToken(body.accessToken, "access")) return res.status(204).end();
  return res.status(403).json({ error: "ForbiddenOperationException", errorMessage: "Invalid token" });
});

app.post("/authserver/invalidate", (req, res) => {
  const raw = req.body && req.body.accessToken;
  if (typeof raw === "string") db.prepare("DELETE FROM tokens WHERE token_hash=?").run(hashToken(raw));
  return res.status(204).end();
});

// Minecraft server sends this after the client joins. hasJoined checks this one-time record.
app.post("/sessionserver/session/minecraft/join", (req, res) => {
  const { selectedProfile, serverId, accessToken } = req.body || {};
  const user = getToken(accessToken, "access");
  if (!user || !selectedProfile || selectedProfile.id !== user.id || typeof serverId !== "string" || serverId.length > 128) {
    return fail(res, 403, "ForbiddenOperationException", "Invalid profile or serverId");
  }
  db.prepare("INSERT INTO joins(user_id,server_id,joined_at) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET server_id=excluded.server_id, joined_at=excluded.joined_at")
    .run(user.id, serverId, now());
  return res.status(204).end();
});

app.get("/sessionserver/session/minecraft/hasJoined", (req, res) => {
  const username = req.query.username;
  const serverId = req.query.serverId;
  if (typeof username !== "string" || typeof serverId !== "string") return res.status(400).end();
  const user = db.prepare("SELECT * FROM users WHERE username=? COLLATE NOCASE").get(username);
  if (!user) return res.status(204).end();
  const joined = db.prepare("SELECT * FROM joins WHERE user_id=? AND server_id=? AND joined_at>?")
    .get(user.id, serverId, now() - 120);
  if (!joined) return res.status(204).end();
  db.prepare("DELETE FROM joins WHERE user_id=?").run(user.id);
  return res.json(sessionProfile(user, req.query.unsigned === "true"));
});

app.get("/sessionserver/session/minecraft/profile/:uuid", (req, res) => {
  const id = String(req.params.uuid).replace(/-/g, "").toLowerCase();
  if (!/^[a-f0-9]{32}$/.test(id)) return res.status(400).json({ error: "Invalid UUID" });
  const user = db.prepare("SELECT * FROM users WHERE id=?").get(id);
  if (!user) return res.status(404).json({ error: "Not found" });
  return res.json(sessionProfile(user, req.query.unsigned === "true"));
});

app.post("/api/user/skin", uploadLimiter, requireAccess, upload.single("file"), async (req, res) => {
  if (!req.file) return fail(res, 400, "InvalidSkin", "Attach a PNG in multipart field 'file'");
  const model = req.body.model;
  if (model !== "classic" && model !== "slim") return fail(res, 400, "InvalidSkin", "model must be classic or slim");
  try {
    const meta = await sharp(req.file.buffer, { failOn: "error" }).metadata();
    if (meta.format !== "png" || meta.width !== 64 || ![32, 64].includes(meta.height) || meta.pages > 1) {
      return fail(res, 400, "InvalidSkin", "Skin must be a non-animated 64x64 or legacy 64x32 PNG");
    }
    const filename = req.user.id + "-" + crypto.randomBytes(8).toString("hex") + ".png";
    const destination = path.join(SKIN_DIR, filename);
    await sharp(req.file.buffer).png().toFile(destination);
    const previous = req.user.skin_file;
    db.prepare("UPDATE users SET skin_file=?, skin_model=? WHERE id=?").run(filename, model, req.user.id);
    if (previous) fs.promises.unlink(path.join(SKIN_DIR, path.basename(previous))).catch(() => {});
    return res.json({ success: true, model, url: ORIGIN + "/skins/" + filename });
  } catch (e) {
    console.warn("Rejected skin upload:", e.message);
    return fail(res, 400, "InvalidSkin", "File is not a valid PNG skin");
  }
});

// CustomSkinLoader CustomSkinAPI compatibility.
// Clients with CustomSkinLoader can fetch these skins without any server-side Minecraft plugin.
app.get("/csl/:username.json", (req, res) => {
  const username = String(req.params.username || "");
  if (!validName(username)) return fail(res, 400, "InvalidUsername", "Username must be 3-16 ASCII letters/numbers/underscores");
  const user = db.prepare("SELECT username, skin_model, skin_file FROM users WHERE username=? COLLATE NOCASE").get(username);
  if (!user || !user.skin_file) return res.status(404).end();
  const modelKey = user.skin_model === "slim" ? "slim" : "default";
  res.set("Cache-Control", "public, max-age=30");
  return res.json({ username: user.username, textures: { [modelKey]: user.skin_file } });
});

app.get("/csl/textures/:resource", (req, res) => {
  const resource = String(req.params.resource || "");
  // Resource IDs are generated by the upload route; never accept arbitrary filesystem paths.
  if (!/^[a-f0-9]{32}-[a-f0-9]{16}\\.png$/.test(resource)) return res.status(404).end();
  const user = db.prepare("SELECT id FROM users WHERE skin_file=?").get(resource);
  if (!user) return res.status(404).end();
  res.set("Cache-Control", "public, max-age=86400, immutable");
  res.type("png");
  return res.sendFile(path.join(SKIN_DIR, resource), err => {
    if (err && !res.headersSent) res.status(err.statusCode || 404).end();
  });
});

app.get("/csl/ExtraList.json", (_req, res) => {
  res.set("Content-Disposition", 'attachment; filename="PrismSkinCracked.json"');
  return res.json({ name: "PrismSkinCracked", type: "CustomSkinAPI", root: ORIGIN + "/csl/" });
});

// Public, read-only skin lookup for PrismSkinCracked-compatible game clients.
// This endpoint intentionally exposes only the selected skin, never account credentials or tokens.
app.get("/api/skins/:username", (req, res) => {
  const username = String(req.params.username || "");
  if (!validName(username)) return fail(res, 400, "InvalidUsername", "Username must be 3-16 ASCII letters/numbers/underscores");
  const user = db.prepare("SELECT username, skin_model, skin_file FROM users WHERE username=? COLLATE NOCASE").get(username);
  if (!user) return fail(res, 404, "NotFound", "No PrismSkinCracked profile exists for this username");
  res.set("Cache-Control", "public, max-age=30");
  return res.json({
    name: user.username,
    model: user.skin_model,
    skinUrl: user.skin_file ? ORIGIN + "/skins/" + encodeURIComponent(user.skin_file) : null
  });
});

app.get("/api/user/profile", requireAccess, (req, res) => {
  res.json({ ...profile(req.user), model: req.user.skin_model, skinUrl: req.user.skin_file ? ORIGIN + "/skins/" + req.user.skin_file : null });
});

app.use((err, _req, res, _next) => {
  if (err instanceof multer.MulterError) return fail(res, 400, "UploadError", err.message);
  console.error(err);
  return fail(res, 500, "InternalServerError", "Unexpected server error");
});

app.listen(PORT, "0.0.0.0", () => console.log("PrismSkinCracked Yggdrasil server listening on port " + PORT));
