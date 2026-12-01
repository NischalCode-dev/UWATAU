(function () {
  "use strict";

  if (!window.gsap || !window.ScrollTrigger || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    document.documentElement.classList.add("animations-ready");
    return;
  }

  gsap.registerPlugin(ScrollTrigger);
  const revealItems = gsap.utils.toArray(".reveal");
  gsap.set(revealItems, { autoAlpha: 0, y: 22 });

  const intro = gsap.timeline({ defaults: { ease: "power3.out" } });
  intro.from(".page-shell", { autoAlpha: 0, duration: 0.32 })
    .from(".site-header", { y: -18, autoAlpha: 0, duration: 0.65 }, "-=0.1");

  function animateFeaturedEntrance() {
    const panel = document.querySelector(".featured-thumbnails");
    const copy = document.querySelector(".featured-copy");
    if (panel && !panel.hidden && !panel.dataset.animated) {
      panel.dataset.animated = "true";
      gsap.fromTo(panel.children, { x: 22, autoAlpha: 0 }, {
        x: 0, autoAlpha: 1, duration: 0.55, stagger: 0.08, ease: "power2.out"
      });
    }
    if (copy && !copy.hidden) {
      const items = Array.from(copy.querySelectorAll(".featured-title, .featured-description, .featured-link"))
        .filter((element) => !element.hidden);
      gsap.fromTo(items, { y: 18, autoAlpha: 0 }, {
        y: 0, autoAlpha: 1, duration: 0.62, stagger: 0.1, ease: "power3.out"
      });
    }
  }
  window.addEventListener("orbit:featured-ready", animateFeaturedEntrance);
  animateFeaturedEntrance();

  window.addEventListener("orbit:featured-change", (event) => {
    const { outgoing, incoming, copy, activeThumbnail } = event.detail;
    const incomingImage = incoming.querySelector("img");
    gsap.killTweensOf([outgoing, incoming, incomingImage, copy, activeThumbnail]);
    gsap.fromTo(outgoing, { autoAlpha: 1 }, {
      autoAlpha: 0, duration: 0.78, ease: "power2.inOut"
    });
    gsap.fromTo(incoming, { autoAlpha: 0 }, {
      autoAlpha: 1, duration: 1.25, ease: "power3.out"
    });
    gsap.fromTo(incomingImage, { scale: 1.08 }, {
      scale: 1, duration: 1.25, ease: "power3.out"
    });
    const copyItems = Array.from(copy.querySelectorAll(".featured-title, .featured-description, .featured-link"))
      .filter((element) => !element.hidden);
    gsap.fromTo(copyItems, { y: 18, autoAlpha: 0 }, {
      y: 0, autoAlpha: 1, duration: 0.58, stagger: 0.08, ease: "power3.out"
    });
    gsap.fromTo(activeThumbnail, { borderColor: "rgba(0,240,255,0.2)", boxShadow: "0 0 0 rgba(0,240,255,0)" }, {
      borderColor: "rgba(0,240,255,1)", boxShadow: "0 0 22px rgba(0,240,255,0.3)", duration: 0.42, ease: "power2.out"
    });
  });

  revealItems.forEach((element) => {
    gsap.to(element, {
      autoAlpha: 1,
      y: 0,
      duration: 0.62,
      ease: "power2.out",
      scrollTrigger: { trigger: element, start: "top 88%", once: true }
    });

    function animateDynamicContent() {
      [".video-grid", ".resource-list"].forEach((selector) => {
        const container = document.querySelector(selector);
        if (!container) return;
        const items = gsap.utils.toArray(".video-card.reveal, .resource-card.reveal", container)
          .filter((element) => !element.dataset.animated);
        if (!items.length) return;
        items.forEach((element) => { element.dataset.animated = "true"; });
        gsap.fromTo(items, { autoAlpha: 0, y: 18 }, {
          autoAlpha: 1,
          y: 0,
          duration: 0.55,
          stagger: 0.1,
          ease: "power2.out",
          scrollTrigger: { trigger: container, start: "top 88%", once: true }
        });
      });
    }
    window.addEventListener("orbit:content-ready", animateDynamicContent);
    animateDynamicContent();
  });

  document.querySelectorAll(".video-thumb").forEach((thumbnail) => {
    const image = thumbnail.querySelector("img");
    thumbnail.addEventListener("mouseenter", () => gsap.to(image, { scale: 1.055, duration: 0.35, ease: "power2.out" }));
    thumbnail.addEventListener("mouseleave", () => gsap.to(image, { scale: 1, duration: 0.35, ease: "power2.out" }));
  });

  document.querySelectorAll(".button").forEach((button) => {
    button.addEventListener("mouseenter", () => gsap.to(button, { y: -2, duration: 0.18, ease: "power1.out" }));
    button.addEventListener("mouseleave", () => gsap.to(button, { y: 0, duration: 0.18, ease: "power1.out" }));
  });

  document.querySelectorAll(".featured-arrow").forEach((button) => {
    button.addEventListener("mouseenter", () => gsap.to(button, { scale: 1.08, duration: 0.2, ease: "power2.out" }));
    button.addEventListener("mouseleave", () => gsap.to(button, { scale: 1, duration: 0.2, ease: "power2.out" }));
  });

  window.addEventListener("orbit:popular-ready", () => {
    const section = document.querySelector(".popular-section");
    const items = gsap.utils.toArray(".popular-item", section)
      .filter((element) => !element.dataset.animated);
    if (!items.length) return;
    items.forEach((element) => { element.dataset.animated = "true"; });

    gsap.fromTo(items, { autoAlpha: 0, y: 18 }, {
      autoAlpha: 1,
      y: 0,
      duration: 0.55,
      stagger: 0.1,
      ease: "power2.out",
      scrollTrigger: { trigger: section, start: "top 88%", once: true }
    });
    gsap.fromTo(items.map((item) => item.querySelector(".popular-rank")).filter(Boolean), {
      scale: 0.7,
      autoAlpha: 0
    }, {
      scale: 1,
      autoAlpha: 1,
      duration: 0.42,
      stagger: 0.1,
      ease: "back.out(1.7)",
      scrollTrigger: { trigger: section, start: "top 88%", once: true }
    });
    items.forEach((item) => {
      const thumbnail = item.querySelector(".popular-thumbnail");
      const image = thumbnail && thumbnail.querySelector("img");
      if (image) {
        thumbnail.addEventListener("mouseenter", () => gsap.to(image, { scale: 1.07, duration: 0.35, ease: "power2.out" }));
        thumbnail.addEventListener("mouseleave", () => gsap.to(image, { scale: 1, duration: 0.35, ease: "power2.out" }));
      }
      item.querySelectorAll(".popular-action").forEach((button) => {
        button.addEventListener("mouseenter", () => gsap.to(button, { y: -2, duration: 0.18, ease: "power1.out" }));
        button.addEventListener("mouseleave", () => gsap.to(button, { y: 0, duration: 0.18, ease: "power1.out" }));
      });
    });
  });

  document.querySelectorAll(".faq-item").forEach((item) => {
    const summary = item.querySelector("summary");
    const answer = item.querySelector("p");
    summary.addEventListener("click", (event) => {
      if (!item.open) return;
      event.preventDefault();
      gsap.to(answer, {
        height: 0,
        autoAlpha: 0,
        duration: 0.22,
        ease: "power1.in",
        onComplete: () => { item.open = false; gsap.set(answer, { clearProps: "all" }); }
      });
    });
    item.addEventListener("toggle", () => {
      if (!item.open) return;
      gsap.fromTo(answer, { height: 0, autoAlpha: 0 }, {
        height: "auto",
        autoAlpha: 1,
        duration: 0.28,
        ease: "power2.out",
        clearProps: "height"
      });
    });
  });

  gsap.from(".ad-card", {
    autoAlpha: 0,
    y: 16,
    duration: 0.55,
    ease: "power2.out",
    stagger: 0.16,
    scrollTrigger: { trigger: ".ad-section", start: "top 92%", once: true }
  });

  gsap.from(".footer-main", {
    autoAlpha: 0,
    y: 18,
    duration: 0.6,
    ease: "power2.out",
    scrollTrigger: { trigger: ".site-footer", start: "top 95%", once: true }
  });
})();
