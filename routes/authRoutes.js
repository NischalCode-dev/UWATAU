const express = require("express");
const bcrypt = require("bcrypt");
const db = require("../database/database");
const { requireAdmin, requireSameOrigin } = require("../middleware/auth");
const { loginLimiter } = require("../middleware/rateLimit");

const router = express.Router();
const findAdmin = db.prepare("SELECT id, username, password_hash FROM admin_users WHERE username = ?");
const dummyPasswordHash = bcrypt.hash("invalid-admin-password", 12);

router.get("/me", (req, res) => {
  if (!req.session.adminId) return res.json({ authenticated: false });
  res.json({ authenticated: true, username: req.session.username });
});

router.post("/login", requireSameOrigin, loginLimiter, async (req, res, next) => {
  try {
    const username = typeof req.body.username === "string" ? req.body.username.trim() : "";
    const password = typeof req.body.password === "string" ? req.body.password : "";
    if (!username || username.length > 64 || !password || password.length > 200) {
      return res.status(400).json({ error: "Enter a valid username and password." });
    }

    const admin = findAdmin.get(username);
    const passwordHash = admin ? admin.password_hash : await dummyPasswordHash;
    const passwordMatches = await bcrypt.compare(password, passwordHash);
    if (!admin || !passwordMatches) {
      return res.status(401).json({ error: "The username or password is incorrect." });
    }

    req.session.regenerate((error) => {
      if (error) return next(error);
      req.session.adminId = admin.id;
      req.session.username = admin.username;
      req.session.save((saveError) => {
        if (saveError) return next(saveError);
        res.json({ authenticated: true, username: admin.username });
      });
    });
  } catch (error) {
    next(error);
  }
});

router.post("/logout", requireSameOrigin, requireAdmin, (req, res, next) => {
  req.session.destroy((error) => {
    if (error) return next(error);
    res.clearCookie("orbit.sid");
    res.json({ authenticated: false });
  });
});

module.exports = router;
