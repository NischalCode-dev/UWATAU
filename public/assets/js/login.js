(function () {
  "use strict";
  const form = document.getElementById("login-form");
  const message = document.getElementById("login-message");
  fetch("/api/auth/me").then((response) => response.json()).then((data) => {
    if (data.authenticated) window.location.replace("/admin/dashboard.html");
  }).catch(() => {});
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    message.hidden = true;
    const button = form.querySelector("button");
    button.disabled = true;
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: form.username.value, password: form.password.value })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Unable to sign in.");
      window.location.assign("/admin/dashboard.html");
    } catch (error) {
      message.textContent = error.message;
      message.hidden = false;
      button.disabled = false;
    }
  });
})();
