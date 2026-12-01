require("dotenv").config();

const fs = require("node:fs");
const path = require("node:path");
const express = require("express");
const session = require("express-session");
const helmet = require("helmet");
const db = require("./database/database");
const SQLiteSessionStore = require("./middleware/sqliteSessionStore");
const { viewLimiter } = require("./middleware/rateLimit");
const authRoutes = require("./routes/authRoutes");
const adminRoutes = require("./routes/adminRoutes");
const linkRoutes = require("./routes/linkRoutes");

if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32) {
  throw new Error("SESSION_SECRET must be set to at least 32 characters. Copy .env.example to .env and configure it.");
}
if (process.env.NODE_ENV === "production" && !process.env.PUBLIC_BASE_URL) {
  throw new Error("PUBLIC_BASE_URL must be configured in production.");
}

const app = express();
const publicDirectory = path.join(__dirname, "public");
const projectDirectory = __dirname;
const uploadDirectory = path.resolve(process.env.UPLOAD_DIR || "./uploads");
fs.mkdirSync(uploadDirectory, { recursive: true });
if (process.env.TRUST_PROXY === "true") app.set("trust proxy", 1);
app.disable("x-powered-by");

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "https://cdnjs.cloudflare.com", "https://challenges.cloudflare.com"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
      imgSrc: ["'self'", "data:", "https://img.youtube.com"],
      fontSrc: ["'self'", "https://fonts.gstatic.com"],
      connectSrc: ["'self'", "https://challenges.cloudflare.com"],
      frameSrc: ["https://challenges.cloudflare.com"],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      formAction: ["'self'"],
      upgradeInsecureRequests: process.env.NODE_ENV === "production" ? [] : null
    }
  },
  crossOriginEmbedderPolicy: false
}));
app.use(express.json({ limit: "30kb" }));
app.use(express.urlencoded({ extended: false, limit: "30kb" }));
app.use((req, res, next) => {
  if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) req.body = {};
  next();
});
const sessionStore = new SQLiteSessionStore(db);
app.locals.sessionStore = sessionStore;
app.use(session({
  name: "orbit.sid",
  store: sessionStore,
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    maxAge: 8 * 60 * 60 * 1000
  }
}));

app.get("/api/public/config", (req, res) => {
  const settings = Object.fromEntries(db.prepare("SELECT key, value FROM settings").all().map(({ key, value }) => [key, value]));
  res.set("Cache-Control", "no-store");
  res.json({
    channel: {
      name: settings.channel_name,
      handle: settings.channel_handle,
      description: settings.channel_description,
      url: settings.channel_url,
      subscribeUrl: (() => {
        const url = new URL(settings.channel_url);
        url.searchParams.set("sub_confirmation", "1");
        return url.href;
      })(),
      contactEmail: settings.contact_email,
      profileImage: settings.profile_image,
      banner: settings.channel_banner
    },
    turnstileSiteKey: process.env.TURNSTILE_SITE_KEY || ""
  });
});
app.get("/api/public/videos", (req, res) => {
  const videos = db.prepare(`
    SELECT id, youtube_id AS youtubeId, title, description, thumbnail_path AS thumbnail
    FROM videos
    WHERE active = 1
    ORDER BY created_at DESC, id DESC
  `).all();
  res.set("Cache-Control", "no-store");
  res.json(videos);
});
app.get("/api/public/resources", (req, res) => {
  res.json(db.prepare(`
    SELECT slug, title, description, thumbnail_path AS thumbnail
    FROM protected_links
    WHERE active = 1
    ORDER BY created_at DESC
  `).all());
});
app.get("/api/public/featured", (req, res) => {
  res.json(db.prepare(`
    SELECT slug, title, description, thumbnail_path AS thumbnail
    FROM protected_links
    WHERE active = 1 AND thumbnail_path IS NOT NULL AND thumbnail_path <> ''
    ORDER BY created_at DESC, id DESC
    LIMIT 5
  `).all());
});
app.get("/api/public/popular", (req, res) => {
  const links = db.prepare(`
    SELECT l.id, l.slug, l.title, l.description, l.thumbnail_path AS thumbnail, COUNT(c.id) AS clicks
    FROM protected_links l
    LEFT JOIN click_records c ON c.protected_link_id = l.id
    WHERE l.active = 1 AND l.popular = 1
    GROUP BY l.id
    ORDER BY clicks DESC, l.created_at DESC, l.id DESC
    LIMIT 5
  `).all();
  const videos = db.prepare(`
    SELECT id, youtube_id AS youtubeId, title, description, thumbnail_path AS thumbnail, click_count AS clicks
    FROM videos
    WHERE active = 1 AND popular = 1
    ORDER BY click_count DESC, created_at DESC, id DESC
    LIMIT 5
  `).all();
  res.set("Cache-Control", "no-store");
  res.json({ links, videos });
});
app.get("/watch/:id", viewLimiter, (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(404).send("Video not found.");
  const video = db.prepare("SELECT youtube_id FROM videos WHERE id = ? AND active = 1").get(id);
  if (!video) return res.status(404).send("Video not found.");
  db.prepare("UPDATE videos SET click_count = click_count + 1 WHERE id = ?").run(id);
  const destination = new URL("https://www.youtube.com/watch");
  destination.searchParams.set("v", video.youtube_id);
  res.set("Cache-Control", "no-store");
  return res.redirect(302, destination.href);
});

app.use("/api/auth", authRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/l", linkRoutes);
app.use("/uploads", express.static(uploadDirectory, { dotfiles: "deny", index: false, maxAge: "1d" }));

app.get("/", (req, res) => res.sendFile(path.join(projectDirectory, "index.html")));
for (const page of ["about.html", "contact.html", "privacy.html", "terms.html"]) {
  app.get(`/${page}`, (req, res) => res.sendFile(path.join(projectDirectory, page)));
}
app.get("/l/:slug", (req, res) => res.sendFile(path.join(publicDirectory, "unlock.html")));
app.get("/admin", (req, res) => res.redirect("/admin/login.html"));
app.get("/admin/dashboard.html", (req, res) => {
  if (!req.session.adminId) return res.redirect("/admin/login.html");
  return res.sendFile(path.join(publicDirectory, "admin", "dashboard.html"));
});
app.use("/assets", express.static(path.join(projectDirectory, "assets"), { dotfiles: "deny", index: false }));
app.use("/assets", express.static(path.join(publicDirectory, "assets"), { dotfiles: "deny", index: false }));
app.use(express.static(publicDirectory, { dotfiles: "deny", index: "index.html" }));

app.use((req, res) => {
  if (req.path.startsWith("/api/")) return res.status(404).json({ error: "Not found." });
  res.status(404).sendFile(path.join(publicDirectory, "404.html"), (error) => {
    if (error && !res.headersSent) res.status(404).send("Page not found.");
  });
});
app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (error.type === "entity.too.large") return res.status(413).json({ error: "Request is too large." });
  if (error.type === "entity.parse.failed") return res.status(400).json({ error: "Request body must contain valid JSON." });
  if (error.code === "LIMIT_FILE_SIZE") return res.status(413).json({ error: "Images must be 3 MB or smaller." });
  if (error.status === 400 && error.message) return res.status(400).json({ error: error.message });
  console.error(error);
  res.status(500).json({ error: "An unexpected server error occurred." });
});

function startServer(port) {
  const serverPort = port || Number(process.env.PORT) || 3000;
  return app.listen(serverPort, () => {
    console.log(`Orbit is listening on ${process.env.PUBLIC_BASE_URL || `http://localhost:${serverPort}`}`);
    if (!process.env.TURNSTILE_SITE_KEY || !process.env.TURNSTILE_SECRET_KEY) {
      console.warn("Turnstile is not configured; resource unlocking is unavailable until CAPTCHA keys are added.");
    }
  });
}

if (require.main === module) {
  const server = startServer();
  function shutdown() {
    server.close(() => {
      sessionStore.close();
      db.close();
      process.exit(0);
    });
  }
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

module.exports = { app, startServer };
