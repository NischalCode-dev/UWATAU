(function () {
  "use strict";
  const slug = decodeURIComponent(window.location.pathname.split("/").filter(Boolean).pop() || "");
  const title = document.getElementById("resource-title");
  const description = document.getElementById("resource-description");
  const unlockButton = document.getElementById("unlock-button");
  const errorMessage = document.getElementById("unlock-error");
  const captchaMessage = document.getElementById("captcha-message");
  const resultPanel = document.getElementById("unlock-result");
  let widgetId = null;
  let destination = "";
  let unlockToken = "";

  document.getElementById("current-year").textContent = String(new Date().getFullYear());
  const themeToggle = document.getElementById("unlock-theme-toggle");
  if (localStorage.getItem("orbit-theme") === "light") document.body.classList.add("light-theme");
  function updateThemeLabel() {
    const label = document.body.classList.contains("light-theme") ? "Switch to dark mode" : "Switch to light mode";
    themeToggle.setAttribute("aria-label", label);
    themeToggle.setAttribute("title", label);
  }
  updateThemeLabel();
  themeToggle.addEventListener("click", function () {
    const light = document.body.classList.toggle("light-theme");
    localStorage.setItem("orbit-theme", light ? "light" : "dark");
    updateThemeLabel();
  });

  async function jsonRequest(url, options) {
    const response = await fetch(url, options);
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Something went wrong. Please try again.");
    return result;
  }

  function setError(message) {
    errorMessage.textContent = message;
    errorMessage.hidden = false;
  }

  async function loadResource() {
    try {
      const [resource, config] = await Promise.all([
        jsonRequest("/api/l/" + encodeURIComponent(slug)),
        jsonRequest("/api/public/config")
      ]);
      title.textContent = resource.title;
      description.textContent = resource.description;
      document.getElementById("channel-name").textContent = resource.channel.name;
      document.getElementById("channel-handle").textContent = resource.channel.handle;
      const profile = document.getElementById("channel-profile");
      profile.src = resource.channel.profileImage;
      profile.alt = resource.channel.name + " profile";
      const channelUrl = new URL(resource.channel.url);
      if (["https:", "http:"].includes(channelUrl.protocol)) document.getElementById("channel-link").href = channelUrl.href;
      if (resource.thumbnail) {
        const image = document.createElement("img");
        image.src = resource.thumbnail;
        image.alt = "";
        document.getElementById("resource-image").replaceChildren(image);
      }

      if (!config.turnstileSiteKey) {
        captchaMessage.textContent = "CAPTCHA is not configured. Please contact the site administrator.";
        captchaMessage.classList.add("is-error");
        return;
      }
      captchaMessage.textContent = "Complete the CAPTCHA below to continue.";
      window.onTurnstileReady = function () {
        widgetId = window.turnstile.render("#turnstile-widget", {
          sitekey: config.turnstileSiteKey,
          callback: function () { unlockButton.disabled = false; errorMessage.hidden = true; },
          "expired-callback": function () { unlockButton.disabled = true; },
          "error-callback": function () {
            unlockButton.disabled = true;
            setError("CAPTCHA could not load. Refresh the page to try again.");
          }
        });
      };
      const script = document.createElement("script");
      script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?onload=onTurnstileReady&render=explicit";
      script.async = true;
      script.defer = true;
      script.onerror = function () {
        captchaMessage.textContent = "CAPTCHA could not load. Check your connection and refresh.";
        captchaMessage.classList.add("is-error");
      };
      document.head.appendChild(script);
    } catch (error) {
      title.textContent = "This resource is unavailable.";
      description.textContent = error.message;
      document.getElementById("verification-panel").hidden = true;
      setError(error.message);
    }
  }

  unlockButton.addEventListener("click", async function () {
    if (!window.turnstile || widgetId === null) {
      setError("CAPTCHA is not ready yet. Please try again.");
      return;
    }
    const turnstileToken = window.turnstile.getResponse(widgetId);
    if (!turnstileToken) {
      setError("Complete the CAPTCHA challenge first.");
      return;
    }
    unlockButton.disabled = true;
    unlockButton.innerHTML = '<span>Verifying…</span><span class="button-spinner" aria-hidden="true"></span>';
    errorMessage.hidden = true;
    try {
      const verified = await jsonRequest("/api/l/" + encodeURIComponent(slug) + "/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ turnstileToken: turnstileToken })
      });
      unlockToken = verified.unlockToken;
      const unlocked = await jsonRequest("/api/l/" + encodeURIComponent(slug) + "/destination", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ unlockToken: unlockToken })
      });
      destination = unlocked.destination;
      document.getElementById("destination-url").textContent = destination;
      document.getElementById("open-destination").href = destination;
      resultPanel.hidden = false;
      unlockButton.hidden = true;
      if (window.gsap && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        window.gsap.fromTo(resultPanel, { autoAlpha: 0, y: 14 }, { autoAlpha: 1, y: 0, duration: 0.55, ease: "power2.out" });
      }
    } catch (error) {
      setError(error.message);
      unlockButton.disabled = false;
      unlockButton.innerHTML = '<svg class="button-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 3 4.5 6v5.5c0 4.4 3.2 7.7 7.5 9.5 4.3-1.8 7.5-5.1 7.5-9.5V6L12 3Zm-3 9 2 2 4-4"></path></svg><span>Verify &amp; get your link</span><span aria-hidden="true">→</span>';
      if (window.turnstile && widgetId !== null) window.turnstile.reset(widgetId);
    }
  });

  document.getElementById("copy-destination").addEventListener("click", async function (event) {
    const button = event.currentTarget;
    try {
      if (navigator.clipboard && window.isSecureContext) await navigator.clipboard.writeText(destination);
      else {
        const input = document.createElement("textarea");
        input.value = destination;
        input.style.position = "fixed";
        input.style.opacity = "0";
        document.body.appendChild(input);
        input.select();
        const success = document.execCommand("copy");
        input.remove();
        if (!success) throw new Error("Copy was not available.");
      }
      button.querySelector(".copy-label").textContent = "Copied!";
      button.classList.add("is-copied");
      if (window.gsap && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        window.gsap.fromTo(button, { scale: 0.94 }, { scale: 1, duration: 0.25, ease: "back.out(2)" });
      }
      window.setTimeout(function () { button.querySelector(".copy-label").textContent = "Copy"; button.classList.remove("is-copied"); }, 1800);
    } catch {
      setError("Could not copy automatically. Select and copy the link above.");
    }
  });

  loadResource();
})();
