const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");
const express = require("express");
const multer = require("multer");
const db = require("../database/database");
const { requireAdmin, requireSameOrigin } = require("../middleware/auth");

const router = express.Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 3 * 1024 * 1024, files: 1 },
  fileFilter(req, file, callback) {
    const allowed = new Set(["image/jpeg", "image/png", "image/webp"]);
    if (!allowed.has(file.mimetype)) {
      const error = new Error("Upload a JPG, PNG or WebP image.");
      error.status = 400;
      return callback(error);
    }
    return callback(null, true);
  }
});
const settingKeys = new Set([
  "channel_name", "channel_handle", "channel_description", "channel_url", "contact_email"
]);
const imageSettingKeys = new Set(["profile_image", "channel_banner"]);
const settingsUpsert = db.prepare(
  "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
);
const findVideoById = db.prepare("SELECT id, youtube_id FROM videos WHERE id = ?");
const findLinkById = db.prepare("SELECT id FROM protected_links WHERE id = ?");

function cleanText(value, field, maxLength, required) {
  if (typeof value !== "string") throw new Error(`${field} must be text.`);
  const text = value.trim();
  if (required && !text) throw new Error(`${field} is required.`);
  if (text.length > maxLength) throw new Error(`${field} must be ${maxLength} characters or fewer.`);
  return text;
}

function parseHttpUrl(value, field) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${field} must be a valid URL.`);
  }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
    throw new Error(`${field} must use HTTP or HTTPS and must not contain credentials.`);
  }
  return url.href;
}

function youtubeVideoId(value) {
  const input = cleanText(value, "YouTube URL or ID", 500, true);
  if (/^[A-Za-z0-9_-]{11}$/.test(input)) return input;
  let url;
  try {
    url = new URL(input);
  } catch {
    throw new Error("Enter a valid YouTube video URL or 11-character video ID.");
  }
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  let id = "";
  if (host === "youtu.be") id = url.pathname.split("/").filter(Boolean)[0] || "";
  if (host === "youtube.com" || host === "m.youtube.com") {
    if (url.pathname === "/watch") id = url.searchParams.get("v") || "";
    else if (/^\/(embed|shorts)\/[^/]+/.test(url.pathname)) id = url.pathname.split("/")[2] || "";
  }
  if (!/^[A-Za-z0-9_-]{11}$/.test(id)) throw new Error("Enter a valid YouTube video URL or 11-character video ID.");
  return id;
}

async function storeImage(file) {
  if (!file) return null;
  const signatures = [
    { mime: "image/png", bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
    { mime: "image/jpeg", bytes: [0xff, 0xd8, 0xff] },
    { mime: "image/webp", bytes: [0x52, 0x49, 0x46, 0x46], webp: true }
  ];
  const match = signatures.find(({ mime, bytes, webp }) =>
    file.mimetype === mime &&
    bytes.every((byte, index) => file.buffer[index] === byte) &&
    (!webp || file.buffer.subarray(8, 12).toString("ascii") === "WEBP")
  );
  if (!match) throw new Error("The uploaded file content does not match a supported image format.");
  const extension = match.mime === "image/jpeg" ? ".jpg" : match.mime === "image/png" ? ".png" : ".webp";
  const filename = `${crypto.randomBytes(18).toString("hex")}${extension}`;
  const uploadDirectory = path.resolve(process.env.UPLOAD_DIR || "./uploads");
  await fs.mkdir(uploadDirectory, { recursive: true });
  await fs.writeFile(path.join(uploadDirectory, filename), file.buffer, { flag: "wx" });
  return `/uploads/${filename}`;
}

router.use(requireSameOrigin, requireAdmin);

router.get("/links", (req, res) => {
  const rows = db.prepare(`
    SELECT l.id, l.slug, l.title, l.description, l.destination_url, l.thumbnail_path,
           l.active, l.popular, l.created_at, COUNT(c.id) AS clicks
    FROM protected_links l
    LEFT JOIN click_records c ON c.protected_link_id = l.id
    GROUP BY l.id
    ORDER BY l.created_at DESC
  `).all();
  res.json(rows);
});

router.post("/links", upload.single("thumbnail"), async (req, res, next) => {
  try {
    const title = cleanText(req.body.title, "Title", 120, true);
    const description = cleanText(req.body.description || "", "Description", 1000, false);
    const destination = parseHttpUrl(cleanText(req.body.destination, "Destination URL", 2000, true), "Destination URL");
    const thumbnail = await storeImage(req.file);
    let slug;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      slug = crypto.randomBytes(7).toString("base64url");
      try {
        const result = db.prepare(`
          INSERT INTO protected_links (slug, title, description, destination_url, thumbnail_path)
          VALUES (?, ?, ?, ?, ?)
        `).run(slug, title, description, destination, thumbnail);
        return res.status(201).json({ id: result.lastInsertRowid, slug });
      } catch (error) {
        if (!String(error.message).includes("protected_links.slug")) throw error;
      }
    }
    return res.status(500).json({ error: "Could not generate a unique link. Please try again." });
  } catch (error) {
    if (error instanceof multer.MulterError) return res.status(400).json({ error: error.message });
    if (error.message.includes("Upload") || error.message.includes("uploaded file")) return res.status(400).json({ error: error.message });
    if (error instanceof Error && !error.code) return res.status(400).json({ error: error.message });
    next(error);
  }
});

router.put("/links/:id", upload.single("thumbnail"), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || !findLinkById.get(id)) return res.status(404).json({ error: "Link not found." });
    const title = cleanText(req.body.title, "Title", 120, true);
    const description = cleanText(req.body.description || "", "Description", 1000, false);
    const destination = parseHttpUrl(cleanText(req.body.destination, "Destination URL", 2000, true), "Destination URL");
    const thumbnail = await storeImage(req.file);
    if (thumbnail) {
      db.prepare(`UPDATE protected_links SET title = ?, description = ?, destination_url = ?, thumbnail_path = ?, updated_at = datetime('now') WHERE id = ?`)
        .run(title, description, destination, thumbnail, id);
    } else {
      db.prepare(`UPDATE protected_links SET title = ?, description = ?, destination_url = ?, updated_at = datetime('now') WHERE id = ?`)
        .run(title, description, destination, id);
    }
    res.json({ updated: true });
  } catch (error) {
    if (error instanceof multer.MulterError) return res.status(400).json({ error: error.message });
    if (error.message.includes("Upload") || error.message.includes("uploaded file")) return res.status(400).json({ error: error.message });
    if (error instanceof Error && !error.code) return res.status(400).json({ error: error.message });
    next(error);
  }
});

router.patch("/links/:id/status", (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || !findLinkById.get(id)) return res.status(404).json({ error: "Link not found." });
  if (typeof req.body.active !== "boolean") return res.status(400).json({ error: "Link status must be true or false." });
  db.prepare("UPDATE protected_links SET active = ?, updated_at = datetime('now') WHERE id = ?").run(Number(req.body.active), id);
  res.json({ updated: true });
});

router.patch("/links/:id/popular", (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || !findLinkById.get(id)) return res.status(404).json({ error: "Link not found." });
  if (typeof req.body.popular !== "boolean") return res.status(400).json({ error: "Popular status must be true or false." });
  db.prepare("UPDATE protected_links SET popular = ?, updated_at = datetime('now') WHERE id = ?")
    .run(Number(req.body.popular), id);
  res.json({ updated: true });
});

router.delete("/links/:id", (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id)) return res.status(404).json({ error: "Link not found." });
  const result = db.prepare("DELETE FROM protected_links WHERE id = ?").run(id);
  if (!result.changes) return res.status(404).json({ error: "Link not found." });
  res.json({ deleted: true });
});

router.get("/videos", (req, res) => {
  res.json(db.prepare(`
    SELECT id, youtube_id, title, description, thumbnail_path, active, popular,
           click_count AS clicks, created_at
    FROM videos
    ORDER BY created_at DESC, id DESC
  `).all());
});

router.post("/videos", upload.single("thumbnail"), async (req, res, next) => {
  try {
    const youtubeId = youtubeVideoId(req.body.youtubeUrl);
    const title = cleanText(req.body.title, "Title", 160, true);
    const description = cleanText(req.body.description || "", "Description", 1000, false);
    const thumbnail = await storeImage(req.file);
    const result = db.prepare("INSERT INTO videos (youtube_id, title, description, thumbnail_path) VALUES (?, ?, ?, ?)")
      .run(youtubeId, title, description, thumbnail);
    res.status(201).json({ id: result.lastInsertRowid });
  } catch (error) {
    if (error.code === "SQLITE_CONSTRAINT_UNIQUE") return res.status(409).json({ error: "That video is already listed." });
    if (error instanceof multer.MulterError) return res.status(400).json({ error: error.message });
    if (error instanceof Error && !error.code) return res.status(400).json({ error: error.message });
    return next(error);
  }
});

router.put("/videos/:id", upload.single("thumbnail"), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const video = Number.isSafeInteger(id) ? findVideoById.get(id) : null;
    if (!video) return res.status(404).json({ error: "Video not found." });
    const youtubeId = youtubeVideoId(req.body.youtubeUrl);
    const title = cleanText(req.body.title, "Title", 160, true);
    const description = cleanText(req.body.description || "", "Description", 1000, false);
    const thumbnail = await storeImage(req.file);
    if (thumbnail) {
      db.prepare("UPDATE videos SET youtube_id = ?, title = ?, description = ?, thumbnail_path = ?, updated_at = datetime('now') WHERE id = ?")
        .run(youtubeId, title, description, thumbnail, id);
    } else if (video.youtube_id !== youtubeId) {
      db.prepare("UPDATE videos SET youtube_id = ?, title = ?, description = ?, thumbnail_path = NULL, updated_at = datetime('now') WHERE id = ?")
        .run(youtubeId, title, description, id);
    } else {
      db.prepare("UPDATE videos SET youtube_id = ?, title = ?, description = ?, updated_at = datetime('now') WHERE id = ?")
        .run(youtubeId, title, description, id);
    }
    res.json({ updated: true });
  } catch (error) {
    if (error.code === "SQLITE_CONSTRAINT_UNIQUE") return res.status(409).json({ error: "That video is already listed." });
    if (error instanceof multer.MulterError) return res.status(400).json({ error: error.message });
    if (error instanceof Error && !error.code) return res.status(400).json({ error: error.message });
    return next(error);
  }
});

router.patch("/videos/:id/status", (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || !findVideoById.get(id)) return res.status(404).json({ error: "Video not found." });
  if (typeof req.body.active !== "boolean") return res.status(400).json({ error: "Video status must be true or false." });
  db.prepare("UPDATE videos SET active = ?, updated_at = datetime('now') WHERE id = ?")
    .run(Number(req.body.active), id);
  res.json({ updated: true });
});

router.patch("/videos/:id/popular", (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || !findVideoById.get(id)) return res.status(404).json({ error: "Video not found." });
  if (typeof req.body.popular !== "boolean") return res.status(400).json({ error: "Popular status must be true or false." });
  db.prepare("UPDATE videos SET popular = ?, updated_at = datetime('now') WHERE id = ?")
    .run(Number(req.body.popular), id);
  res.json({ updated: true });
});

router.delete("/videos/:id", (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id)) return res.status(404).json({ error: "Video not found." });
  const result = db.prepare("DELETE FROM videos WHERE id = ?").run(id);
  if (!result.changes) return res.status(404).json({ error: "Video not found." });
  res.json({ deleted: true });
});

router.get("/settings", (req, res) => {
  const settings = Object.fromEntries(db.prepare("SELECT key, value FROM settings").all().map(({ key, value }) => [key, value]));
  res.json(settings);
});

router.put("/settings", (req, res) => {
  try {
    const updates = [];
    for (const [key, value] of Object.entries(req.body)) {
      if (!settingKeys.has(key)) throw new Error(`Unknown setting: ${key}.`);
      const max = key === "channel_description" ? 600 : key === "channel_url" ? 300 : key === "contact_email" ? 254 : 100;
      const cleaned = cleanText(value, key.replaceAll("_", " "), max, key !== "contact_email");
      if (key === "channel_url") {
        const url = new URL(parseHttpUrl(cleaned, "Channel URL"));
        if (!["youtube.com", "www.youtube.com", "m.youtube.com"].includes(url.hostname.toLowerCase())) {
          throw new Error("Channel URL must point to youtube.com.");
        }
      }
      if (key === "contact_email" && cleaned && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)) throw new Error("Enter a valid contact email.");
      updates.push([key, cleaned]);
    }
    const transaction = db.transaction((values) => values.forEach(([key, value]) => settingsUpsert.run(key, value)));
    transaction(updates);
    res.json({ updated: true });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

router.post("/settings/:key/image", upload.single("image"), async (req, res, next) => {
  try {
    if (!imageSettingKeys.has(req.params.key)) return res.status(400).json({ error: "Unknown image setting." });
    if (!req.file) return res.status(400).json({ error: "Choose an image to upload." });
    const filePath = await storeImage(req.file);
    settingsUpsert.run(req.params.key, filePath);
    res.json({ path: filePath });
  } catch (error) {
    if (error instanceof multer.MulterError) return res.status(400).json({ error: error.message });
    if (error.message.includes("Upload") || error.message.includes("uploaded file")) return res.status(400).json({ error: error.message });
    next(error);
  }
});

module.exports = router;
