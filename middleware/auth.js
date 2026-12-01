function requireAdmin(req, res, next) {
  if (!req.session || !req.session.adminId) {
    return res.status(401).json({ error: "Please sign in to continue." });
  }
  return next();
}

function requireSameOrigin(req, res, next) {
  const origin = req.get("origin");
  if (origin && origin !== `${req.protocol}://${req.get("host")}`) {
    return res.status(403).json({ error: "Cross-origin requests are not allowed." });
  }
  return next();
}

module.exports = { requireAdmin, requireSameOrigin };
