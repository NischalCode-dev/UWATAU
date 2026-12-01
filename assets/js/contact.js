(function () {
  "use strict";
  document.querySelector("[data-year]").textContent = String(new Date().getFullYear());
  fetch("/api/public/config")
    .then((response) => {
      if (!response.ok) throw new Error("Could not load contact settings.");
      return response.json();
    })
    .then((config) => {
      const emailLink = document.querySelector("[data-contact-email]");
      if (config.channel.contactEmail) {
        const composeUrl = new URL("https://mail.google.com/mail/");
        composeUrl.searchParams.set("view", "cm");
        composeUrl.searchParams.set("fs", "1");
        composeUrl.searchParams.set("to", config.channel.contactEmail);
        emailLink.href = composeUrl.href;
        emailLink.target = "_blank";
        emailLink.rel = "noopener noreferrer";
        emailLink.textContent = config.channel.contactEmail;
      } else {
        emailLink.hidden = true;
        document.querySelector("[data-contact-error]").hidden = false;
      }
    })
    .catch((error) => {
      console.error(error);
      document.querySelector("[data-contact-email]").hidden = true;
      document.querySelector("[data-contact-error]").hidden = false;
    });
})();
