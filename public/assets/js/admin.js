(function () {
  "use strict";
  const message = document.getElementById("dashboard-message");
  const linksList = document.getElementById("links-list");
  const videosList = document.getElementById("videos-list");
  const linkForm = document.getElementById("link-form");
  const videoForm = document.getElementById("video-form");
  const settingsForm = document.getElementById("settings-form");
  let links = [];
  let videos = [];
  let settings = {};

  async function request(url, options) {
    const response = await fetch(url, options);
    const data = await response.json();
    if (response.status === 401) {
      window.location.replace("/admin/login.html");
      throw new Error("Your session has ended. Please sign in again.");
    }
    if (!response.ok) throw new Error(data.error || "The request could not be completed.");
    return data;
  }

  function showMessage(text, isError) {
    message.textContent = text;
    message.classList.toggle("is-error", Boolean(isError));
    message.hidden = false;
    window.clearTimeout(showMessage.timer);
    showMessage.timer = window.setTimeout(() => { message.hidden = true; }, 5000);
  }

  function addText(parent, tag, className, value) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    element.textContent = value || "";
    parent.appendChild(element);
    return element;
  }

  function makeButton(text, className, onClick) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = className;
    button.textContent = text;
    button.addEventListener("click", onClick);
    return button;
  }

  function publicLink(slug) {
    return window.location.origin + "/l/" + encodeURIComponent(slug);
  }

  function renderLinks() {
    document.getElementById("link-count").textContent = links.length + (links.length === 1 ? " link" : " links");
    linksList.replaceChildren();
    if (!links.length) {
      addText(linksList, "p", "empty-list", "No protected links yet. Create one above to get started.");
      return;
    }
    links.forEach((link) => {
      const row = document.createElement("article");
      row.className = "admin-list-item";
      if (link.thumbnail_path) {
        const image = document.createElement("img");
        image.className = "list-thumbnail";
        image.src = link.thumbnail_path;
        image.alt = "";
        row.appendChild(image);
      }
      const copy = document.createElement("div");
      copy.className = "list-item-copy";
      addText(copy, "h3", "", link.title);
      addText(copy, "p", "list-url", publicLink(link.slug));
      addText(copy, "p", "list-meta", link.clicks + (link.clicks === 1 ? " click" : " clicks") +
        " · " + (link.active ? "Visible" : "Hidden") + " · " + (link.popular ? "Popular" : "Unfeatured"));
      row.appendChild(copy);
      const actions = document.createElement("div");
      actions.className = "list-actions";
      actions.appendChild(makeButton("Copy", "admin-button admin-button-quiet", async function () {
        try {
          await navigator.clipboard.writeText(publicLink(link.slug));
          showMessage("Protected link copied.", false);
        } catch { showMessage("Clipboard access is unavailable in this browser.", true); }
      }));
      actions.appendChild(makeButton("Edit", "admin-button admin-button-quiet", () => editLink(link)));
      actions.appendChild(makeButton(link.popular ? "Unfeature" : "Feature", "admin-button admin-button-quiet", () => updateLinkPopularity(link)));
      actions.appendChild(makeButton(link.active ? "Hide" : "Show", "admin-button admin-button-quiet", () => updateLinkStatus(link)));
      actions.appendChild(makeButton("Delete", "admin-button admin-button-danger", () => deleteLink(link)));
      row.appendChild(actions);
      linksList.appendChild(row);
    });
  }

  function renderVideos() {
    document.getElementById("video-count").textContent = videos.length + (videos.length === 1 ? " video" : " videos");
    videosList.replaceChildren();
    if (!videos.length) {
      addText(videosList, "p", "empty-list", "No videos added yet.");
      return;
    }
    videos.forEach((video) => {
      const row = document.createElement("article");
      row.className = "admin-list-item";
      const image = document.createElement("img");
      image.className = "list-thumbnail";
      image.src = video.thumbnail_path || "https://img.youtube.com/vi/" + encodeURIComponent(video.youtube_id) + "/hqdefault.jpg";
      image.alt = "";
      row.appendChild(image);
      const copy = document.createElement("div");
      copy.className = "list-item-copy";
      addText(copy, "h3", "", video.title);
      addText(copy, "p", "list-meta", video.clicks + (video.clicks === 1 ? " click" : " clicks") +
        " · " + (video.active ? "Visible" : "Hidden") + " · " + (video.popular ? "Popular" : "Unfeatured"));
      row.appendChild(copy);
      const actions = document.createElement("div");
      actions.className = "list-actions";
      actions.appendChild(makeButton("Edit", "admin-button admin-button-quiet", () => editVideo(video)));
      actions.appendChild(makeButton(video.popular ? "Unfeature" : "Feature", "admin-button admin-button-quiet", () => updateVideoPopularity(video)));
      actions.appendChild(makeButton(video.active ? "Hide" : "Show", "admin-button admin-button-quiet", () => updateVideoStatus(video)));
      actions.appendChild(makeButton("Delete", "admin-button admin-button-danger", () => deleteVideo(video)));
      row.appendChild(actions);
      videosList.appendChild(row);
    });
  }

  function resetLinkForm() {
    linkForm.reset();
    linkForm.elements.id.value = "";
    document.getElementById("link-form-title").textContent = "Create a new protected link";
    document.getElementById("save-link-button").textContent = "Generate protected link";
    document.getElementById("cancel-link-edit").hidden = true;
    document.getElementById("link-preview").hidden = true;
  }

  function editLink(link) {
    linkForm.elements.id.value = link.id;
    linkForm.elements.title.value = link.title;
    linkForm.elements.destination.value = link.destination_url;
    linkForm.elements.description.value = link.description;
    document.getElementById("link-form-title").textContent = "Edit protected link";
    document.getElementById("save-link-button").textContent = "Save changes";
    document.getElementById("cancel-link-edit").hidden = false;
    if (link.thumbnail_path) {
      document.getElementById("link-preview").src = link.thumbnail_path;
      document.getElementById("link-preview").hidden = false;
    }
    linkForm.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function updateLinkStatus(link) {
    try {
      await request("/api/admin/links/" + link.id + "/status", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ active: !link.active })
      });
      await loadLinks();
      showMessage("Link status updated.", false);
    } catch (error) { showMessage(error.message, true); }
  }

  async function updateLinkPopularity(link) {
    try {
      await request("/api/admin/links/" + link.id + "/popular", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ popular: !link.popular })
      });
      await loadLinks();
      showMessage("Link Hot & Popular setting updated.", false);
    } catch (error) { showMessage(error.message, true); }
  }

  async function deleteLink(link) {
    if (!window.confirm("Delete “" + link.title + "”? This action cannot be undone.")) return;
    try {
      await request("/api/admin/links/" + link.id, { method: "DELETE" });
      await loadLinks();
      showMessage("Protected link deleted.", false);
    } catch (error) { showMessage(error.message, true); }
  }

  function resetVideoForm() {
    videoForm.reset();
    videoForm.elements.id.value = "";
    document.getElementById("video-form-title").textContent = "Add a channel video";
    document.getElementById("save-video-button").textContent = "Add video";
    document.getElementById("cancel-video-edit").hidden = true;
    document.getElementById("video-preview").hidden = true;
    document.getElementById("video-preview-help").hidden = false;
  }

  function editVideo(video) {
    videoForm.elements.id.value = video.id;
    videoForm.elements.youtubeUrl.value = video.youtube_id;
    videoForm.elements.title.value = video.title;
    videoForm.elements.description.value = video.description;
    document.getElementById("video-form-title").textContent = "Edit channel video";
    document.getElementById("save-video-button").textContent = "Save changes";
    document.getElementById("cancel-video-edit").hidden = false;
    updateVideoPreview(video.thumbnail_path);
    videoForm.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function updateVideoStatus(video) {
    try {
      await request("/api/admin/videos/" + video.id + "/status", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ active: !video.active })
      });
      await loadVideos();
      showMessage("Video visibility updated.", false);
    } catch (error) { showMessage(error.message, true); }
  }

  async function updateVideoPopularity(video) {
    try {
      await request("/api/admin/videos/" + video.id + "/popular", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ popular: !video.popular })
      });
      await loadVideos();
      showMessage("Video Hot & Popular setting updated.", false);
    } catch (error) { showMessage(error.message, true); }
  }

  async function deleteVideo(video) {
    if (!window.confirm("Delete “" + video.title + "”?")) return;
    try {
      await request("/api/admin/videos/" + video.id, { method: "DELETE" });
      await loadVideos();
      showMessage("Video deleted.", false);
    } catch (error) { showMessage(error.message, true); }
  }

  async function loadLinks() {
    links = await request("/api/admin/links");
    renderLinks();
  }
  async function loadVideos() {
    videos = await request("/api/admin/videos");
    renderVideos();
  }
  async function loadSettings() {
    settings = await request("/api/admin/settings");
    for (const [key, value] of Object.entries(settings)) {
      if (settingsForm.elements[key]) settingsForm.elements[key].value = value;
    }
    document.getElementById("profile-preview").src = settings.profile_image;
    document.getElementById("banner-preview").src = settings.channel_banner;
  }

  linkForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const id = linkForm.elements.id.value;
    const body = new FormData(linkForm);
    body.delete("id");
    try {
      const result = await request(id ? "/api/admin/links/" + id : "/api/admin/links", {
        method: id ? "PUT" : "POST", body: body
      });
      resetLinkForm();
      await loadLinks();
      if (!id) showMessage("Link generated: " + publicLink(result.slug), false);
      else showMessage("Link updated.", false);
    } catch (error) { showMessage(error.message, true); }
  });
  document.getElementById("cancel-link-edit").addEventListener("click", resetLinkForm);
  document.getElementById("link-thumbnail").addEventListener("change", (event) => {
    const file = event.target.files[0];
    if (!file) return;
    const preview = document.getElementById("link-preview");
    preview.src = URL.createObjectURL(file);
    preview.hidden = false;
  });

  videoForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const id = videoForm.elements.id.value;
    const body = new FormData(videoForm);
    body.delete("id");
    try {
      await request(id ? "/api/admin/videos/" + id : "/api/admin/videos", {
        method: id ? "PUT" : "POST", body
      });
      resetVideoForm();
      await loadVideos();
      showMessage(id ? "Video updated." : "Video added.", false);
    } catch (error) { showMessage(error.message, true); }
  });
  document.getElementById("cancel-video-edit").addEventListener("click", resetVideoForm);

  function extractYoutubeId(value) {
    const input = value.trim();
    if (/^[A-Za-z0-9_-]{11}$/.test(input)) return input;
    try {
      const url = new URL(input);
      const host = url.hostname.toLowerCase().replace(/^www\./, "");
      if (host === "youtu.be") return url.pathname.split("/").filter(Boolean)[0] || "";
      if (["youtube.com", "m.youtube.com"].includes(host)) {
        if (url.pathname === "/watch") return url.searchParams.get("v") || "";
        if (/^\/(embed|shorts)\//.test(url.pathname)) return url.pathname.split("/")[2] || "";
      }
    } catch {}
    return "";
  }
  function updateVideoPreview(customThumbnail) {
    const id = extractYoutubeId(videoForm.elements.youtubeUrl.value);
    const image = document.getElementById("video-preview");
    const help = document.getElementById("video-preview-help");
    if (!/^[A-Za-z0-9_-]{11}$/.test(id)) {
      image.hidden = true;
      help.hidden = false;
      return;
    }
    image.src = customThumbnail || "https://img.youtube.com/vi/" + encodeURIComponent(id) + "/hqdefault.jpg";
    image.hidden = false;
    help.hidden = true;
  }
  videoForm.elements.youtubeUrl.addEventListener("input", updateVideoPreview);
  document.getElementById("video-thumbnail").addEventListener("change", (event) => {
    const file = event.target.files[0];
    if (!file) return;
    const preview = document.getElementById("video-preview");
    preview.src = URL.createObjectURL(file);
    preview.hidden = false;
    document.getElementById("video-preview-help").hidden = true;
  });

  settingsForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const payload = {};
    for (const key of ["channel_name", "channel_handle", "channel_description", "channel_url", "contact_email"]) {
      payload[key] = settingsForm.elements[key].value;
    }
    try {
      await request("/api/admin/settings", {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload)
      });
      const imageUploads = [
        ["profile-upload", "profile_image", "profile-preview"],
        ["banner-upload", "channel_banner", "banner-preview"]
      ];
      for (const [inputId, key, previewId] of imageUploads) {
        const file = document.getElementById(inputId).files[0];
        if (!file) continue;
        const body = new FormData();
        body.append("image", file);
        const result = await request("/api/admin/settings/" + key + "/image", { method: "POST", body: body });
        document.getElementById(previewId).src = result.path;
        document.getElementById(inputId).value = "";
      }
      showMessage("Channel information saved.", false);
    } catch (error) { showMessage(error.message, true); }
  });

  document.getElementById("logout-button").addEventListener("click", async () => {
    try {
      await request("/api/auth/logout", { method: "POST" });
      window.location.replace("/admin/login.html");
    } catch (error) { showMessage(error.message, true); }
  });

  Promise.all([
    request("/api/auth/me").then((data) => {
      if (!data.authenticated) window.location.replace("/admin/login.html");
      else document.getElementById("admin-username").textContent = data.username;
    }),
    loadLinks(),
    loadVideos(),
    loadSettings()
  ]).catch((error) => showMessage(error.message, true));
})();
