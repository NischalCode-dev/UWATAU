const crypto = require("node:crypto");
const express = require("express");
const db = require("../database/database");
const { verifyLimiter, viewLimiter } = require("../middleware/rateLimit");

const router = express.Router();
const findActiveLink = db.prepare(
  "SELECT id, slug, title, description, thumbnail_path FROM protected_links WHERE slug = ? AND active = 1"
);
const insertClick = db.prepare("INSERT INTO click_records (protected_link_id) VALUES (?)");
const findLinkBySlug = db.prepare(
  "SELECT id, destination_url FROM protected_links WHERE slug = ? AND active = 1"
);
const TOKEN_TTL_SECONDS = 5 * 60;

function signPayload(payload) {
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = crypto.createHmac("sha256", process.env.SESSION_SECRET).update(encoded).digest("base64url");
  return `${encoded}.${signature}`;
}

function verifyUnlockToken(token, slug) {
  if (typeof token !== "string" || token.length > 2048) return false;
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const expected = crypto.createHmac("sha256", process.env.SESSION_SECRET).update(parts[0]).digest();
  let actual;
  try {
    actual = Buffer.from(parts[1], "base64url");
  } catch {
    return false;
  }
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return false;
  try {
    const payload = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
    return payload.slug === slug && Number.isInteger(payload.exp) && payload.exp > Math.floor(Date.now() / 1000);
  } catch {
    return false;
  }
}

router.get("/:slug", viewLimiter, (req, res) => {
  const link = findActiveLink.get(req.params.slug);
  if (!link) return res.status(404).json({ error: "This resource is unavailable." });
  insertClick.run(link.id);
  res.json({
    slug: link.slug,
    title: link.title,
    description: link.description,
    thumbnail: link.thumbnail_path,
    channel: {
      name: db.prepare("SELECT value FROM settings WHERE key = 'channel_name'").get().value,
      handle: db.prepare("SELECT value FROM settings WHERE key = 'channel_handle'").get().value,
      url: db.prepare("SELECT value FROM settings WHERE key = 'channel_url'").get().value,
      profileImage: db.prepare("SELECT value FROM settings WHERE key = 'profile_image'").get().value
    }
  });
});

router.post("/:slug/verify", verifyLimiter, async (req, res, next) => {
  try {
    const link = findActiveLink.get(req.params.slug);
    if (!link) return res.status(404).json({ error: "This resource is unavailable or disabled." });
    const { turnstileToken } = req.body;
    if (typeof turnstileToken !== "string" || turnstileToken.length < 1 || turnstileToken.length > 2048) {
      return res.status(400).json({ error: "Complete the CAPTCHA challenge first." });
    }
    if (!process.env.TURNSTILE_SITE_KEY || !process.env.TURNSTILE_SECRET_KEY) {
      return res.status(503).json({ error: "CAPTCHA is not configured yet. Please contact the site administrator." });
    }

    const formData = new URLSearchParams({
      secret: process.env.TURNSTILE_SECRET_KEY,
      response: turnstileToken
    });
    if (req.ip) formData.set("remoteip", req.ip);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    let response;
    try {
      response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: formData,
        signal: controller.signal
      });
    } finally {
      clearTimeout(timeout);
    }
    if (!response.ok) return res.status(502).json({ error: "CAPTCHA verification is temporarily unavailable." });
    const result = await response.json();
    if (!result.success) return res.status(400).json({ error: "CAPTCHA verification failed. Please try again." });

    const token = signPayload({ slug: link.slug, exp: Math.floor(Date.now() / 1000) + TOKEN_TTL_SECONDS });
    res.json({ unlockToken: token, expiresIn: TOKEN_TTL_SECONDS });
  } catch (error) {
    if (error.name === "AbortError") return res.status(504).json({ error: "CAPTCHA verification timed out. Please try again." });
    next(error);
  }
});

router.post("/:slug/destination", (req, res) => {
  const { unlockToken } = req.body;
  if (!verifyUnlockToken(unlockToken, req.params.slug)) {
    return res.status(401).json({ error: "Your unlock has expired. Please complete verification again." });
  }
  const link = findLinkBySlug.get(req.params.slug);
  if (!link) return res.status(404).json({ error: "This resource is unavailable or disabled." });
  res.set("Cache-Control", "no-store");
  res.json({ destination: link.destination_url });
});

module.exports = router;
