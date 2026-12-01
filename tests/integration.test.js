const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { before, after, test } = require("node:test");
const Database = require("better-sqlite3");

const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "orbit-link-tests-"));
process.env.NODE_ENV = "test";
process.env.SESSION_SECRET = crypto.randomBytes(48).toString("base64url");
process.env.DATABASE_PATH = path.join(temporaryDirectory, "test.sqlite");
process.env.UPLOAD_DIR = path.join(temporaryDirectory, "uploads");
process.env.TURNSTILE_SITE_KEY = "local-test-site-key";
process.env.TURNSTILE_SECRET_KEY = "local-test-secret";
process.env.PUBLIC_BASE_URL = "http://127.0.0.1";

const legacyDatabase = new Database(process.env.DATABASE_PATH);
legacyDatabase.exec("CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
legacyDatabase.prepare("INSERT INTO settings (key, value) VALUES (?, ?)").run("contact_email", "hello@example.com");
legacyDatabase.close();

const db = require("../database/database");
const bcrypt = require("bcrypt");
const { app } = require("../server");
const realFetch = global.fetch;
let server;
let baseUrl;
let adminCookie;

async function api(url, options) {
  return realFetch(baseUrl + url, options);
}

function originHeaders(extra) {
  return Object.assign({ Origin: baseUrl }, extra || {});
}

before(async () => {
  const passwordHash = await bcrypt.hash("correct-horse-battery-staple", 4);
  db.prepare("INSERT INTO admin_users (username, password_hash) VALUES (?, ?)").run("test-admin", passwordHash);
  global.fetch = async (url, options) => {
    if (String(url) === "https://challenges.cloudflare.com/turnstile/v0/siteverify") {
      const body = new URLSearchParams(options.body);
      return new Response(JSON.stringify({ success: body.get("response") === "valid-test-token" }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    }
    return realFetch(url, options);
  };
  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = "http://127.0.0.1:" + server.address().port;
  process.env.PUBLIC_BASE_URL = baseUrl;
});

after(async () => {
  global.fetch = realFetch;
  if (server) await new Promise((resolve) => server.close(resolve));
  const sessionStore = app.locals.sessionStore;
  if (sessionStore) sessionStore.close();
  db.close();
  fs.rmSync(temporaryDirectory, { recursive: true, force: true });
});

test("public pages and APIs serve resources without exposing destinations", async () => {
  const home = await api("/");
  assert.equal(home.status, 200);
  const homepageMarkup = await home.text();
  assert.match(homepageMarkup, /id="site-search-toggle"/);
  assert.match(homepageMarkup, /id="site-search-input"/);
  for (const platform of ["YouTube channel", "Instagram", "TikTok", "Facebook"]) {
    assert.ok(homepageMarkup.includes(`aria-label="${platform}"><svg`));
  }
  const config = await (await api("/api/public/config")).json();
  assert.equal(config.channel.name, "Your Channel Name");
  assert.equal(config.channel.contactEmail, "uwatauju@gmail.com");
  const contact = await api("/contact.html");
  assert.match(await contact.text(), /https:\/\/mail\.google\.com\/mail\/\?view=cm&amp;fs=1&amp;to=uwatauju@gmail\.com/);
  const resources = await (await api("/api/public/resources")).json();
  assert.deepEqual(resources, []);
  const featured = await (await api("/api/public/featured")).json();
  assert.deepEqual(featured, []);
  const popular = await (await api("/api/public/popular")).json();
  assert.deepEqual(popular, { links: [], videos: [] });
});

test("admin authentication protects mutations and supports logout", async () => {
  const protectedDashboard = await api("/admin/dashboard.html", { redirect: "manual" });
  assert.equal(protectedDashboard.status, 302);
  assert.equal(protectedDashboard.headers.get("location"), "/admin/login.html");
  const unauthenticated = await api("/api/admin/links");
  assert.equal(unauthenticated.status, 401);

  const badLogin = await api("/api/auth/login", {
    method: "POST",
    headers: originHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ username: "test-admin", password: "incorrect" })
  });
  assert.equal(badLogin.status, 401);

  const login = await api("/api/auth/login", {
    method: "POST",
    headers: originHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ username: "test-admin", password: "correct-horse-battery-staple" })
  });
  assert.equal(login.status, 200);
  adminCookie = login.headers.get("set-cookie").split(";")[0];
  const admin = await api("/api/admin/links", { headers: { Cookie: adminCookie } });
  assert.equal(admin.status, 200);
  const dashboard = await api("/admin/dashboard.html", {
    headers: { Cookie: adminCookie },
    redirect: "manual"
  });
  assert.equal(dashboard.status, 200);

  const logout = await api("/api/auth/logout", { method: "POST", headers: originHeaders({ Cookie: adminCookie }) });
  assert.equal(logout.status, 200);
  const expiredSession = await api("/api/admin/links", { headers: { Cookie: adminCookie } });
  assert.equal(expiredSession.status, 401);
  adminCookie = null;
});

test("protected link CRUD, CAPTCHA verification, signed expiry and disabled links work", async () => {
  const login = await api("/api/auth/login", {
    method: "POST",
    headers: originHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ username: "test-admin", password: "correct-horse-battery-staple" })
  });
  adminCookie = login.headers.get("set-cookie").split(";")[0];

  const create = await api("/api/admin/links", {
    method: "POST",
    headers: originHeaders({ Cookie: adminCookie, "Content-Type": "application/json" }),
    body: JSON.stringify({
      title: "Test resource",
      description: "Test description",
      destination: "https://downloads.example.org/file"
    })
  });
  assert.equal(create.status, 201);
  const created = await create.json();
  assert.match(created.slug, /^[A-Za-z0-9_-]{9,10}$/);

  const publicResources = await (await api("/api/public/resources")).json();
  assert.equal(publicResources[0].slug, created.slug);
  assert.equal(Object.hasOwn(publicResources[0], "destination_url"), false);
  const metadata = await (await api("/api/l/" + created.slug)).json();
  assert.equal(Object.hasOwn(metadata, "destination"), false);

  const invalidImageForm = new FormData();
  invalidImageForm.append("title", "Bad image");
  invalidImageForm.append("destination", "https://downloads.example.org/file");
  invalidImageForm.append("thumbnail", new Blob(["not an image"], { type: "image/png" }), "bad.png");
  const invalidImage = await api("/api/admin/links", {
    method: "POST",
    headers: originHeaders({ Cookie: adminCookie }),
    body: invalidImageForm
  });
  assert.equal(invalidImage.status, 400);

  const turnstileSecret = process.env.TURNSTILE_SECRET_KEY;
  delete process.env.TURNSTILE_SECRET_KEY;
  const unconfiguredCaptcha = await api("/api/l/" + created.slug + "/verify", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ turnstileToken: "valid-test-token" })
  });
  process.env.TURNSTILE_SECRET_KEY = turnstileSecret;
  assert.equal(unconfiguredCaptcha.status, 503);

  const invalidCaptcha = await api("/api/l/" + created.slug + "/verify", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ turnstileToken: "invalid-token" })
  });
  assert.equal(invalidCaptcha.status, 400);

  const verified = await api("/api/l/" + created.slug + "/verify", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ turnstileToken: "valid-test-token" })
  });
  assert.equal(verified.status, 200);
  const { unlockToken } = await verified.json();
  const destination = await api("/api/l/" + created.slug + "/destination", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ unlockToken })
  });
  assert.equal(destination.status, 200);
  assert.equal((await destination.json()).destination, "https://downloads.example.org/file");

  const expiredPayload = Buffer.from(JSON.stringify({ slug: created.slug, exp: Math.floor(Date.now() / 1000) - 1 })).toString("base64url");
  const signature = crypto.createHmac("sha256", process.env.SESSION_SECRET).update(expiredPayload).digest("base64url");
  const expired = await api("/api/l/" + created.slug + "/destination", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ unlockToken: expiredPayload + "." + signature })
  });
  assert.equal(expired.status, 401);

  const edit = await api("/api/admin/links/" + created.id, {
    method: "PUT",
    headers: originHeaders({ Cookie: adminCookie, "Content-Type": "application/json" }),
    body: JSON.stringify({
      title: "Updated resource",
      description: "Updated description",
      destination: "https://downloads.example.org/updated"
    })
  });
  assert.equal(edit.status, 200);
  const adminLinks = await (await api("/api/admin/links", { headers: { Cookie: adminCookie } })).json();
  assert.equal(adminLinks.find((link) => link.id === created.id).clicks, 1);

  const secondLinkResponse = await api("/api/admin/links", {
    method: "POST",
    headers: originHeaders({ Cookie: adminCookie, "Content-Type": "application/json" }),
    body: JSON.stringify({
      title: "Another test resource",
      description: "",
      destination: "https://downloads.example.org/another"
    })
  });
  assert.equal(secondLinkResponse.status, 201);
  const secondLink = await secondLinkResponse.json();
  assert.notEqual(secondLink.slug, created.slug);
  await api("/api/admin/links/" + secondLink.id, {
    method: "DELETE", headers: originHeaders({ Cookie: adminCookie })
  });

  const disable = await api("/api/admin/links/" + created.id + "/status", {
    method: "PATCH",
    headers: originHeaders({ Cookie: adminCookie, "Content-Type": "application/json" }),
    body: JSON.stringify({ active: false })
  });
  assert.equal(disable.status, 200);
  assert.equal((await api("/api/l/" + created.slug)).status, 404);
  assert.deepEqual(await (await api("/api/public/resources")).json(), []);

  const remove = await api("/api/admin/links/" + created.id, {
    method: "DELETE", headers: originHeaders({ Cookie: adminCookie })
  });
  assert.equal(remove.status, 200);
});

test("featured slider returns only the latest five active links with images", async () => {
  const login = await api("/api/auth/login", {
    method: "POST",
    headers: originHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ username: "test-admin", password: "correct-horse-battery-staple" })
  });
  adminCookie = login.headers.get("set-cookie").split(";")[0];

  const createLink = async (title, withImage) => {
    const body = new FormData();
    body.append("title", title);
    body.append("description", "Featured description");
    body.append("destination", "https://downloads.example.org/" + encodeURIComponent(title));
    if (withImage) {
      body.append("thumbnail", new Blob([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], {
        type: "image/png"
      }), title + ".png");
    }
    const response = await api("/api/admin/links", {
      method: "POST",
      headers: originHeaders({ Cookie: adminCookie }),
      body
    });
    assert.equal(response.status, 201);
    return response.json();
  };

  const imageLinks = [];
  for (let index = 0; index < 6; index += 1) {
    imageLinks.push(await createLink("Featured " + index, true));
  }
  const inactive = await createLink("Inactive featured", true);
  const disable = await api("/api/admin/links/" + inactive.id + "/status", {
    method: "PATCH",
    headers: originHeaders({ Cookie: adminCookie, "Content-Type": "application/json" }),
    body: JSON.stringify({ active: false })
  });
  assert.equal(disable.status, 200);
  const noImage = await createLink("Active without image", false);

  const response = await api("/api/public/featured");
  assert.equal(response.status, 200);
  const featured = await response.json();
  assert.deepEqual(featured.map((slide) => slide.slug), imageLinks.slice(1).reverse().map((link) => link.slug));
  assert.equal(featured.length, 5);
  assert.equal(featured.every((slide) => typeof slide.thumbnail === "string"), true);
  assert.equal(featured.some((slide) => "destination_url" in slide || "destination" in slide), false);

  for (const link of [...imageLinks, inactive, noImage]) {
    const removed = await api("/api/admin/links/" + link.id, {
      method: "DELETE",
      headers: originHeaders({ Cookie: adminCookie })
    });
    assert.equal(removed.status, 200);
  }
});

test("video management validates IDs and stores normalized YouTube IDs", async () => {
  const unauthorized = await api("/api/admin/videos");
  assert.equal(unauthorized.status, 401);
  const login = await api("/api/auth/login", {
    method: "POST",
    headers: originHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ username: "test-admin", password: "correct-horse-battery-staple" })
  });
  adminCookie = login.headers.get("set-cookie").split(";")[0];
  const invalid = await api("/api/admin/videos", {
    method: "POST",
    headers: originHeaders({ Cookie: adminCookie, "Content-Type": "application/json" }),
    body: JSON.stringify({ youtubeUrl: "https://not-youtube.example/video", title: "Bad video" })
  });
  assert.equal(invalid.status, 400);
  const addVideo = new FormData();
  addVideo.append("youtubeUrl", "https://www.youtube.com/watch?v=abcDEF123_-");
  addVideo.append("title", "A test video");
  addVideo.append("description", "Video description");
  addVideo.append("thumbnail", new Blob([], { type: "application/octet-stream" }), "");
  const added = await api("/api/admin/videos", {
    method: "POST",
    headers: originHeaders({ Cookie: adminCookie }),
    body: addVideo
  });
  assert.equal(added.status, 201);
  const videos = await (await api("/api/public/videos")).json();
  assert.equal(videos[0].youtubeId, "abcDEF123_-");
  const update = await api("/api/admin/videos/" + videos[0].id, {
    method: "PUT",
    headers: originHeaders({ Cookie: adminCookie, "Content-Type": "application/json" }),
    body: JSON.stringify({
      youtubeUrl: "https://youtu.be/abcDEF123_-",
      title: "Updated test video",
      description: "Updated description"
    })
  });
  assert.equal(update.status, 200);
  const channelUpdate = await api("/api/admin/settings", {
    method: "PUT",
    headers: originHeaders({ Cookie: adminCookie, "Content-Type": "application/json" }),
    body: JSON.stringify({ channel_name: "Configured Test Channel" })
  });
  assert.equal(channelUpdate.status, 200);
  assert.equal((await (await api("/api/public/config")).json()).channel.name, "Configured Test Channel");
  const remove = await api("/api/admin/videos/" + videos[0].id, {
    method: "DELETE", headers: originHeaders({ Cookie: adminCookie })
  });
  assert.equal(remove.status, 200);
  assert.deepEqual(await (await api("/api/public/videos")).json(), []);
});

test("Hot & Popular ranks recorded clicks and respects admin visibility and feature controls", async () => {
  const login = await api("/api/auth/login", {
    method: "POST",
    headers: originHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ username: "test-admin", password: "correct-horse-battery-staple" })
  });
  adminCookie = login.headers.get("set-cookie").split(";")[0];

  const createLink = async (index) => {
    const body = new FormData();
    body.append("title", "Popular link " + index);
    body.append("description", "Useful resource number " + index);
    body.append("destination", "https://downloads.example.org/popular-" + index);
    const response = await api("/api/admin/links", {
      method: "POST", headers: originHeaders({ Cookie: adminCookie }), body
    });
    assert.equal(response.status, 201);
    return response.json();
  };
  const links = [];
  for (let index = 0; index < 6; index += 1) {
    links.push(await createLink(index));
    for (let click = 0; click < index; click += 1) {
      assert.equal((await api("/api/l/" + links[index].slug)).status, 200);
    }
  }
  const hiddenLink = await createLink(6);
  for (let click = 0; click < 8; click += 1) await api("/api/l/" + hiddenLink.slug);
  const hideLink = await api("/api/admin/links/" + hiddenLink.id + "/status", {
    method: "PATCH",
    headers: originHeaders({ Cookie: adminCookie, "Content-Type": "application/json" }),
    body: JSON.stringify({ active: false })
  });
  assert.equal(hideLink.status, 200);

  let popular = await (await api("/api/public/popular")).json();
  assert.deepEqual(popular.links.map((link) => link.slug), links.slice(1).reverse().map((link) => link.slug));
  assert.equal(popular.links[0].clicks, 5);
  assert.equal(popular.links.some((link) => "destination_url" in link), false);

  const unfeatureLink = await api("/api/admin/links/" + links[5].id + "/popular", {
    method: "PATCH",
    headers: originHeaders({ Cookie: adminCookie, "Content-Type": "application/json" }),
    body: JSON.stringify({ popular: false })
  });
  assert.equal(unfeatureLink.status, 200);
  popular = await (await api("/api/public/popular")).json();
  assert.deepEqual(popular.links.map((link) => link.slug), links.slice(0, 5).reverse().map((link) => link.slug));

  const youtubeIds = ["abcDEF123_-", "AbcDEF123_-", "ABCdef123_-", "123abcDEF_-", "aBcDeF123_-", "ZyxWvu98765"];
  const videos = [];
  for (let index = 0; index < youtubeIds.length; index += 1) {
    const response = await api("/api/admin/videos", {
      method: "POST",
      headers: originHeaders({ Cookie: adminCookie, "Content-Type": "application/json" }),
      body: JSON.stringify({
        youtubeUrl: youtubeIds[index],
        title: "Popular video " + index,
        description: "Video description " + index
      })
    });
    assert.equal(response.status, 201);
    videos.push(await response.json());
    for (let click = 0; click < index; click += 1) {
      const trackedClick = await api("/watch/" + videos[index].id, { redirect: "manual" });
      assert.equal(trackedClick.status, 302);
      assert.equal(trackedClick.headers.get("location"), "https://www.youtube.com/watch?v=" + youtubeIds[index]);
    }
  }

  popular = await (await api("/api/public/popular")).json();
  assert.deepEqual(popular.videos.map((video) => video.id), videos.slice(1).reverse().map((video) => video.id));
  assert.equal(popular.videos[0].clicks, 5);

  const videoEdit = new FormData();
  videoEdit.append("youtubeUrl", youtubeIds[5]);
  videoEdit.append("title", "Updated popular video");
  videoEdit.append("description", "Updated video description");
  videoEdit.append("thumbnail", new Blob([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], {
    type: "image/png"
  }), "custom.png");
  const updateVideo = await api("/api/admin/videos/" + videos[5].id, {
    method: "PUT", headers: originHeaders({ Cookie: adminCookie }), body: videoEdit
  });
  assert.equal(updateVideo.status, 200);
  popular = await (await api("/api/public/popular")).json();
  assert.equal(popular.videos[0].title, "Updated popular video");
  assert.match(popular.videos[0].thumbnail, /^\/uploads\//);

  const unfeatureVideo = await api("/api/admin/videos/" + videos[5].id + "/popular", {
    method: "PATCH",
    headers: originHeaders({ Cookie: adminCookie, "Content-Type": "application/json" }),
    body: JSON.stringify({ popular: false })
  });
  assert.equal(unfeatureVideo.status, 200);
  popular = await (await api("/api/public/popular")).json();
  assert.equal(popular.videos.some((video) => video.id === videos[5].id), false);

  const hideVideo = await api("/api/admin/videos/" + videos[4].id + "/status", {
    method: "PATCH",
    headers: originHeaders({ Cookie: adminCookie, "Content-Type": "application/json" }),
    body: JSON.stringify({ active: false })
  });
  assert.equal(hideVideo.status, 200);
  assert.equal((await api("/watch/" + videos[4].id, { redirect: "manual" })).status, 404);
  popular = await (await api("/api/public/popular")).json();
  assert.equal(popular.videos.some((video) => video.id === videos[4].id), false);

  for (const link of [...links, hiddenLink]) {
    assert.equal((await api("/api/admin/links/" + link.id, {
      method: "DELETE", headers: { Cookie: adminCookie }
    })).status, 200);
  }
  for (const video of videos) {
    assert.equal((await api("/api/admin/videos/" + video.id, {
      method: "DELETE", headers: { Cookie: adminCookie }
    })).status, 200);
  }
});
