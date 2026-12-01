// MEDIAHUB server: serves the web app and the sign-up endpoint. Node 18+, no packages needed.
// The Jellyfin admin API key lives ONLY here, never in the web page.
const http = require("http");
const https = require("https");
const fs = require("fs");
const path = require("path");
const INDEX = path.join(__dirname, "public", "index.html");

const JF_URL = process.env.JF_URL || "http://100.65.89.54:8096";
const JF_API_KEY = process.env.JF_API_KEY;          // Jellyfin Dashboard > API Keys
const INVITE_CODE = process.env.INVITE_CODE || "";  // optional: only people with this code can sign up
const PORT = +(process.env.PORT || 8080);
const ORIGIN = process.env.ALLOW_ORIGIN || "*";     // set to your MEDIAHUB address to lock it down
const MAX_PER_HOUR = 5;                             // sign-ups per IP per hour

if (!JF_API_KEY) console.warn("JF_API_KEY is not set: the app will run but sign-up is disabled.");

const clientIp = req => (req.headers["cf-connecting-ip"] || (req.headers["x-forwarded-for"] || "").split(",")[0].trim() || req.socket.remoteAddress);
const buckets = new Map();
function limited(key, max, windowMs) {
  const now = Date.now(), list = (buckets.get(key) || []).filter(t => now - t < windowMs);
  list.push(now); buckets.set(key, list);
  return list.length > max;
}

// Pass-through to Jellyfin: only the paths the app needs, so the rest of Jellyfin stays unreachable from the internet.
const ALLOWED = /^\/(users|items|videos|sessions)(\/|\?|$)/i;
const BLOCKED = /^\/users\/(public|new|forgotpassword)/i;
function proxy(req, res) {
  const rest = req.url.slice(3); // drop "/jf"
  if (!ALLOWED.test(rest) || BLOCKED.test(rest)) { res.writeHead(404); return res.end(); }
  if (req.method === "POST" && /^\/users\/authenticatebyname/i.test(rest) && limited("login:" + clientIp(req), 10, 600e3)) {
    res.writeHead(429, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ error: "Too many sign-in attempts. Wait a few minutes." }));
  }
  const t = new URL(JF_URL), lib = t.protocol === "https:" ? https : http;
  const headers = { ...req.headers, host: t.host };
  delete headers.origin; delete headers.referer;
  const up = lib.request({ hostname: t.hostname, port: t.port || (lib === https ? 443 : 80), path: rest, method: req.method, headers }, r => {
    res.writeHead(r.statusCode, r.headers); r.pipe(res);
  });
  up.on("error", () => { if (!res.headersSent) res.writeHead(502); res.end(); });
  res.on("close", () => up.destroy());
  req.pipe(up);
}
const jf = (path, opts = {}) => fetch(JF_URL + path, {
  ...opts,
  headers: { "Content-Type": "application/json", Authorization: `MediaBrowser Token="${JF_API_KEY}"` },
});
const send = (res, code, obj) => {
  res.writeHead(code, { "Content-Type": "application/json", "Access-Control-Allow-Origin": ORIGIN,
    "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Allow-Methods": "POST, OPTIONS" });
  res.end(JSON.stringify(obj));
};

http.createServer(async (req, res) => {
  if (req.method === "GET" && (req.url === "/" || req.url === "/index.html")) {
    return fs.readFile(INDEX, (err, data) => {
      if (err) { res.writeHead(500); return res.end("index.html is missing"); }
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }); res.end(data);
    });
  }
  if (req.url.startsWith("/jf/")) return proxy(req, res);
  if (req.method === "GET" && req.url === "/healthz") { res.writeHead(200); return res.end("ok"); }
  if (req.method === "OPTIONS") return send(res, 204, {});
  if (req.method !== "POST" || req.url !== "/register") return send(res, 404, { error: "Not found." });
  if (!JF_API_KEY) return send(res, 503, { error: "Sign-up is not set up on this server." });
  if (limited("signup:" + clientIp(req), MAX_PER_HOUR, 3600e3)) return send(res, 429, { error: "Too many sign-ups from this device. Try again later." });

  let raw = "";
  for await (const c of req) { raw += c; if (raw.length > 2000) return send(res, 413, { error: "Request too large." }); }
  let b; try { b = JSON.parse(raw); } catch { return send(res, 400, { error: "Bad request." }); }

  const { username = "", password = "", invite = "" } = b;
  if (INVITE_CODE && invite !== INVITE_CODE) return send(res, 403, { error: "Invalid invite code." });
  if (!/^[A-Za-z0-9_.-]{3,32}$/.test(username)) return send(res, 400, { error: "Username: 3–32 letters, numbers, dot, dash or underscore." });
  if (typeof password !== "string" || password.length < 6 || password.length > 128) return send(res, 400, { error: "Password needs 6 or more characters." });

  try {
    const list = await (await jf("/Users")).json();
    if (list.some(u => u.Name.toLowerCase() === username.toLowerCase())) return send(res, 409, { error: "That username is taken." });

    const created = await jf("/Users/New", { method: "POST", body: JSON.stringify({ Name: username, Password: password }) });
    if (!created.ok) return send(res, 502, { error: "The media server refused to create the account." });
    const user = await created.json();

    // Lock the new account down to watch-only
    const policy = { ...user.Policy, IsAdministrator: false, EnableContentDeletion: false, EnableContentDownloading: false,
      EnableRemoteControlOfOtherUsers: false, EnableSharedDeviceControl: false, EnableMediaConversion: false,
      EnableSubtitleManagement: false, EnableCollectionManagement: false, EnableLiveTvManagement: false };
    await jf(`/Users/${user.Id}/Policy`, { method: "POST", body: JSON.stringify(policy) });

    send(res, 200, { ok: true });
  } catch (e) {
    send(res, 502, { error: "Can’t reach the media server right now." });
  }
}).listen(PORT, () => console.log(`MEDIAHUB running on port ${PORT}`));
