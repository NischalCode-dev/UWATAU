(function () {
  "use strict";

  const one = (selector, root) => (root || document).querySelector(selector);
  const all = (selector, root) => Array.from((root || document).querySelectorAll(selector));
  const resourceList = one("#resource-list");
  const videoGrid = one("#video-grid");
  const navSearch = one("#nav-search");
  const siteSearchToggle = one("#site-search-toggle");
  const siteSearchPanel = one("#site-search-panel");
  const siteSearchInput = one("#site-search-input");
  const siteSearchResults = one("#site-search-results");
  const popularLinksList = one("#popular-links");
  const popularVideosList = one("#popular-videos");
  const featuredSlider = one("[data-featured-slider]");
  const featuredBackdrops = one("#featured-backdrops");
  const featuredCopy = one("#featured-copy");
  const featuredTitle = one("#featured-title");
  const featuredDescription = one("#featured-description");
  const featuredLink = one("#featured-link");
  const featuredThumbnails = one("#featured-thumbnails");
  const featuredIndicators = one("#featured-indicators");
  const featuredEmpty = one("#featured-empty");
  const featuredPrevious = one("#featured-previous");
  const featuredNext = one("#featured-next");
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let searchableVideos = [];
  let searchableLinks = [];
  let searchableVideosLoaded = false;
  let searchableLinksLoaded = false;
  let featuredSlides = [];
  let featuredIndex = 0;
  let autoplayTimer;
  let pointerInsideFeatured = false;
  let focusInsideFeatured = false;

  async function getJson(url) {
    const response = await fetch(url, { headers: { Accept: "application/json" } });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Could not load the website content.");
    return data;
  }

  function safeHttpUrl(value) {
    try {
      const url = new URL(value);
      return ["https:", "http:"].includes(url.protocol) ? url.href : null;
    } catch {
      return null;
    }
  }

  function safeImageUrl(value) {
    if (typeof value !== "string" || !value) return null;
    try {
      const url = new URL(value, window.location.origin);
      return url.origin === window.location.origin ? url.href : null;
    } catch {
      return null;
    }
  }

  function showSiteSearchMessage(message) {
    if (!siteSearchResults) return;
    const element = document.createElement("p");
    element.className = "site-search-message";
    element.textContent = message;
    siteSearchResults.replaceChildren(element);
    if (siteSearchInput) siteSearchInput.setAttribute("aria-expanded", "false");
  }

  function renderSiteSearch(query) {
    if (!siteSearchResults || !siteSearchInput) return;
    const normalizedQuery = query.trim().toLocaleLowerCase();
    if (!normalizedQuery) {
      showSiteSearchMessage(searchableVideosLoaded && searchableLinksLoaded
        ? "Start typing a title or topic to find videos and links."
        : "Loading videos and links…");
      return;
    }
    if (!searchableVideosLoaded || !searchableLinksLoaded) {
      showSiteSearchMessage("Loading videos and links…");
      return;
    }

    const matchesQuery = (item) =>
      ((item.title || "") + " " + (item.description || "")).toLocaleLowerCase().includes(normalizedQuery);
    const videoMatches = searchableVideos.filter(matchesQuery);
    const linkMatches = searchableLinks.filter(matchesQuery);
    siteSearchResults.replaceChildren();
    siteSearchInput.setAttribute("aria-expanded", String(videoMatches.length + linkMatches.length > 0));
    if (!videoMatches.length && !linkMatches.length) {
      showSiteSearchMessage("No videos or links match that search.");
      return;
    }

    const appendResults = (headingText, type, items) => {
      if (!items.length) return;
      const group = document.createElement("section");
      group.className = "site-search-group";
      const heading = document.createElement("h3");
      heading.className = "site-search-group-title";
      heading.textContent = headingText;
      group.appendChild(heading);

      items.slice(0, 5).forEach((item) => {
        const isVideo = type === "Video";
        const result = document.createElement("a");
        result.className = "site-search-result";
        result.href = isVideo ? "/watch/" + encodeURIComponent(item.id) : "/l/" + encodeURIComponent(item.slug);
        result.setAttribute("aria-label", (isVideo ? "Watch video: " : "Open resource link: ") + item.title);
        if (isVideo) {
          result.target = "_blank";
          result.rel = "noopener noreferrer";
        }

        const thumbnailUrl = safeImageUrl(item.thumbnail) ||
          (isVideo ? "https://img.youtube.com/vi/" + encodeURIComponent(item.youtubeId) + "/hqdefault.jpg" : null);
        if (thumbnailUrl) {
          const image = document.createElement("img");
          image.src = thumbnailUrl;
          image.alt = "";
          image.loading = "lazy";
          image.decoding = "async";
          result.appendChild(image);
        } else {
          const placeholder = document.createElement("span");
          placeholder.className = "site-search-result-placeholder";
          placeholder.setAttribute("aria-hidden", "true");
          placeholder.textContent = "↗";
          result.appendChild(placeholder);
        }

        const copy = document.createElement("span");
        copy.className = "site-search-result-copy";
        const resultType = document.createElement("span");
        resultType.className = "site-search-result-type";
        resultType.textContent = type;
        const title = document.createElement("strong");
        title.textContent = item.title;
        const description = document.createElement("span");
        description.textContent = item.description || (isVideo ? "Watch this video" : "Open this resource");
        copy.append(resultType, title, description);
        result.appendChild(copy);
        group.appendChild(result);
      });
      siteSearchResults.appendChild(group);
    };

    appendResults("Videos", "Video", videoMatches);
    appendResults("Links", "Resource link", linkMatches);
  }

  function setSiteSearchOpen(open, returnFocus) {
    if (!siteSearchToggle || !siteSearchPanel || !siteSearchInput) return;
    siteSearchPanel.hidden = !open;
    siteSearchToggle.setAttribute("aria-expanded", String(open));
    if (open) {
      renderSiteSearch(siteSearchInput.value);
      siteSearchInput.focus();
    } else {
      siteSearchInput.setAttribute("aria-expanded", "false");
      if (returnFocus) siteSearchToggle.focus();
    }
  }

  function scheduleFeaturedAutoplay() {
    window.clearTimeout(autoplayTimer);
    if (reducedMotion || document.hidden || pointerInsideFeatured || focusInsideFeatured || featuredSlides.length < 2) return;
    autoplayTimer = window.setTimeout(() => {
      setFeaturedSlide(featuredIndex + 1, false);
      scheduleFeaturedAutoplay();
    }, 5000);
  }

  function setFeaturedSlide(index, manual) {
    if (!featuredSlides.length) return;
    const nextIndex = (index + featuredSlides.length) % featuredSlides.length;
    if (nextIndex === featuredIndex) {
      if (manual) scheduleFeaturedAutoplay();
      return;
    }

    const previousIndex = featuredIndex;
    const outgoing = featuredBackdrops.children[previousIndex];
    featuredIndex = nextIndex;
    const incoming = featuredBackdrops.children[featuredIndex];
    const slide = featuredSlides[featuredIndex];

    outgoing.classList.remove("is-active");
    incoming.classList.add("is-active");
    featuredTitle.textContent = slide.title;
    featuredDescription.textContent = slide.description || "";
    featuredDescription.hidden = !slide.description;
    featuredLink.href = "/l/" + encodeURIComponent(slide.slug);
    featuredThumbnails.querySelectorAll(".featured-thumbnail").forEach((button, buttonIndex) => {
      button.classList.toggle("is-active", buttonIndex === featuredIndex);
      if (buttonIndex === featuredIndex) button.setAttribute("aria-current", "true");
      else button.removeAttribute("aria-current");
    });
    featuredIndicators.querySelectorAll("button").forEach((button, buttonIndex) => {
      button.classList.toggle("is-active", buttonIndex === featuredIndex);
      if (buttonIndex === featuredIndex) button.setAttribute("aria-current", "true");
      else button.removeAttribute("aria-current");
    });

    window.dispatchEvent(new CustomEvent("orbit:featured-change", {
      detail: {
        outgoing,
        incoming,
        copy: featuredCopy,
        activeThumbnail: featuredThumbnails.children[featuredIndex]
      }
    }));
    if (manual) scheduleFeaturedAutoplay();
  }

  function renderFeatured(slides) {
    if (!Array.isArray(slides)) throw new Error("Featured resources returned an invalid response.");
    featuredSlides = slides.slice(0, 5).map((slide) => {
      const imageUrl = slide && typeof slide.thumbnail === "string" ? safeImageUrl(slide.thumbnail) : null;
      if (!slide || typeof slide.slug !== "string" || typeof slide.title !== "string" || !imageUrl) {
        throw new Error("A featured resource contains invalid image or link data.");
      }
      return {
        slug: slide.slug,
        title: slide.title,
        description: typeof slide.description === "string" ? slide.description : "",
        imageUrl
      };
    });

    featuredBackdrops.replaceChildren();
    featuredThumbnails.replaceChildren();
    featuredIndicators.replaceChildren();
    if (!featuredSlides.length) {
      featuredEmpty.textContent = "No active resources with featured images are available yet.";
      return;
    }

    featuredSlides.forEach((slide, index) => {
      const backdrop = document.createElement("div");
      backdrop.className = "featured-backdrop" + (index === 0 ? " is-active" : "");
      const image = document.createElement("img");
      image.src = slide.imageUrl;
      image.alt = "";
      image.decoding = "async";
      image.fetchPriority = index === 0 ? "high" : "auto";
      backdrop.appendChild(image);
      featuredBackdrops.appendChild(backdrop);

      const thumbnail = document.createElement("button");
      thumbnail.className = "featured-thumbnail" + (index === 0 ? " is-active" : "");
      thumbnail.type = "button";
      thumbnail.setAttribute("aria-label", "Show featured resource: " + slide.title);
      if (index === 0) thumbnail.setAttribute("aria-current", "true");
      const thumbImage = document.createElement("img");
      thumbImage.src = slide.imageUrl;
      thumbImage.alt = "";
      thumbImage.loading = "lazy";
      thumbImage.decoding = "async";
      const thumbnailTitle = document.createElement("span");
      thumbnailTitle.className = "featured-thumbnail-title";
      thumbnailTitle.textContent = slide.title;
      thumbnail.append(thumbImage, thumbnailTitle);
      thumbnail.addEventListener("click", () => setFeaturedSlide(index, true));
      featuredThumbnails.appendChild(thumbnail);

      const indicator = document.createElement("button");
      indicator.className = "featured-indicator" + (index === 0 ? " is-active" : "");
      indicator.type = "button";
      indicator.setAttribute("aria-label", "Show featured resource " + (index + 1) + ": " + slide.title);
      if (index === 0) indicator.setAttribute("aria-current", "true");
      indicator.addEventListener("click", () => setFeaturedSlide(index, true));
      featuredIndicators.appendChild(indicator);

      const preload = new Image();
      preload.src = slide.imageUrl;
    });

    featuredIndex = 0;
    featuredTitle.textContent = featuredSlides[0].title;
    featuredDescription.textContent = featuredSlides[0].description;
    featuredDescription.hidden = !featuredSlides[0].description;
    featuredLink.href = "/l/" + encodeURIComponent(featuredSlides[0].slug);
    featuredCopy.hidden = false;
    featuredThumbnails.hidden = false;
    featuredIndicators.hidden = featuredSlides.length < 2;
    featuredPrevious.hidden = featuredSlides.length < 2;
    featuredNext.hidden = featuredSlides.length < 2;
    featuredEmpty.hidden = true;
    scheduleFeaturedAutoplay();
    window.dispatchEvent(new CustomEvent("orbit:featured-ready"));
  }

  function showFeaturedError(error) {
    console.error("Could not load featured resources.", error);
    featuredEmpty.textContent = "Featured resources could not be loaded. Please try again later.";
  }

  if (featuredSlider) {
    featuredPrevious.addEventListener("click", () => setFeaturedSlide(featuredIndex - 1, true));
    featuredNext.addEventListener("click", () => setFeaturedSlide(featuredIndex + 1, true));
    featuredSlider.addEventListener("pointerenter", () => {
      pointerInsideFeatured = true;
      window.clearTimeout(autoplayTimer);
    });
    featuredSlider.addEventListener("pointerleave", () => {
      pointerInsideFeatured = false;
      scheduleFeaturedAutoplay();
    });
    featuredSlider.addEventListener("focusin", () => {
      focusInsideFeatured = true;
      window.clearTimeout(autoplayTimer);
    });
    featuredSlider.addEventListener("focusout", (event) => {
      focusInsideFeatured = Boolean(event.relatedTarget && featuredSlider.contains(event.relatedTarget));
      scheduleFeaturedAutoplay();
    });
    document.addEventListener("visibilitychange", scheduleFeaturedAutoplay);
  }

  function showMessage(parent, message, className) {
    const element = document.createElement("p");
    element.className = className || "content-message";
    element.textContent = message;
    parent.replaceChildren(element);
  }

  function renderResources(resources) {
    searchableLinks = resources;
    searchableLinksLoaded = true;
    if (siteSearchPanel && !siteSearchPanel.hidden) renderSiteSearch(siteSearchInput.value);
    if (!resources.length) {
      showMessage(resourceList, "New resources are on the way. Check back soon.", "empty-content");
      return;
    }
    resourceList.replaceChildren();
    resources.forEach((resource, index) => {
      const card = document.createElement("article");
      card.className = "resource-card reveal";
      const header = document.createElement("div");
      header.className = "resource-card-top";
      header.innerHTML = '<span class="resource-category"><span aria-hidden="true">✦</span> CREATOR RESOURCE</span>';
      const number = document.createElement("span");
      number.className = "resource-number";
      number.textContent = String(index + 1).padStart(2, "0");
      header.appendChild(number);
      const visual = document.createElement("div");
      visual.className = "resource-visual";
      if (resource.thumbnail) {
        const image = document.createElement("img");
        image.src = resource.thumbnail;
        image.alt = "";
        image.loading = "lazy";
        visual.appendChild(image);
      } else {
        visual.innerHTML = '<div class="resource-orb" aria-hidden="true"></div><span class="resource-visual-icon" aria-hidden="true">↗</span><span class="resource-visual-caption">A GOOD FIND</span><span class="resource-visual-star" aria-hidden="true">✳</span>';
      }
      const copy = document.createElement("div");
      copy.className = "resource-copy";
      const title = document.createElement("h3");
      title.textContent = resource.title;
      const description = document.createElement("p");
      description.textContent = resource.description;
      const link = document.createElement("a");
      link.className = "button button-primary resource-get";
      link.href = "/l/" + encodeURIComponent(resource.slug);
      link.innerHTML = '<svg class="button-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M10 13.5 13.5 10M8.2 15.8l-1.1 1.1a4 4 0 0 1-5.7-5.7l4-4a4 4 0 0 1 5.7 0m1.7 1.1 1.1-1.1a4 4 0 0 1 5.7 5.7l-4 4a4 4 0 0 1-5.7 0"></path></svg><span>Get your link</span><span aria-hidden="true">→</span>';
      const footnote = document.createElement("p");
      footnote.className = "resource-footnote";
      footnote.innerHTML = '<span aria-hidden="true">♧</span> You do not need to subscribe or create an account.';
      copy.append(title, description, link, footnote);
      card.append(header, visual, copy);
      resourceList.appendChild(card);
    });
    window.dispatchEvent(new CustomEvent("orbit:content-ready"));
  }

  function renderVideos(videos) {
    searchableVideos = videos;
    searchableVideosLoaded = true;
    if (siteSearchPanel && !siteSearchPanel.hidden) renderSiteSearch(siteSearchInput.value);
    if (!videos.length) {
      showMessage(videoGrid, "Videos will appear here when the channel owner adds them.", "empty-content");
      return;
    }
    videoGrid.replaceChildren();
    videos.forEach((video) => {
      const watchUrl = "/watch/" + encodeURIComponent(video.id);
      const card = document.createElement("article");
      card.className = "video-card reveal";
      const thumbnail = document.createElement("a");
      thumbnail.className = "video-thumb";
      thumbnail.href = watchUrl;
      thumbnail.target = "_blank";
      thumbnail.rel = "noopener noreferrer";
      thumbnail.setAttribute("aria-label", "Watch " + video.title);
      const image = document.createElement("img");
      image.src = safeImageUrl(video.thumbnail) || "https://img.youtube.com/vi/" + encodeURIComponent(video.youtubeId) + "/hqdefault.jpg";
      image.alt = "";
      image.loading = "lazy";
      image.width = 480;
      image.height = 360;
      const play = document.createElement("span");
      play.className = "video-play";
      play.setAttribute("aria-hidden", "true");
      play.textContent = "▶";
      const watch = document.createElement("span");
      watch.className = "video-duration";
      watch.textContent = "WATCH";
      thumbnail.append(image, play, watch);
      const copy = document.createElement("div");
      copy.className = "video-copy";
      copy.innerHTML = '<span class="video-label"><span></span> ON THE CHANNEL</span>';
      const title = document.createElement("h4");
      title.textContent = video.title;
      const description = document.createElement("p");
      description.textContent = video.description;
      const watchLink = document.createElement("a");
      watchLink.className = "text-link";
      watchLink.href = watchUrl;
      watchLink.target = "_blank";
      watchLink.rel = "noopener noreferrer";
      watchLink.textContent = "Watch video ↗";
      copy.append(title, description, watchLink);
      card.append(thumbnail, copy);
      videoGrid.appendChild(card);
    });
    window.dispatchEvent(new CustomEvent("orbit:content-ready"));
  }

  function createPopularLink(link, index) {
    if (!link || typeof link.slug !== "string" || typeof link.title !== "string" ||
        typeof link.description !== "string" || !Number.isSafeInteger(link.clicks) || link.clicks < 0) {
      throw new Error("A popular link contains invalid data.");
    }

    const article = document.createElement("article");
    article.className = "popular-item popular-link-item";
    const copy = document.createElement("div");
    copy.className = "popular-copy";
    const rank = document.createElement("span");
    rank.className = "popular-rank";
    rank.textContent = String(index + 1).padStart(2, "0");
    const title = document.createElement("h4");
    title.textContent = link.title;
    const description = document.createElement("p");
    description.textContent = link.description || "No description provided.";
    const details = document.createElement("div");
    details.className = "popular-details";
    const count = document.createElement("span");
    count.className = "popular-count";
    count.textContent = link.clicks.toLocaleString() + (link.clicks === 1 ? " click" : " clicks");
    const action = document.createElement("a");
    action.className = "button button-primary popular-action";
    action.href = "/l/" + encodeURIComponent(link.slug);
    action.innerHTML = '<svg class="button-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M10 13.5 13.5 10M8.2 15.8l-1.1 1.1a4 4 0 0 1-5.7-5.7l4-4a4 4 0 0 1 5.7 0m1.7 1.1 1.1-1.1a4 4 0 0 1 5.7 5.7l-4 4a4 4 0 0 1-5.7 0"></path></svg><span>Get Link</span>';
    details.append(count, action);
    copy.append(rank, title, description, details);

    const thumbnailUrl = safeImageUrl(link.thumbnail);
    let thumbnail;
    if (thumbnailUrl) {
      thumbnail = document.createElement("a");
      thumbnail.className = "popular-thumbnail";
      thumbnail.href = action.href;
      thumbnail.setAttribute("aria-label", "Get link for " + link.title);
      const image = document.createElement("img");
      image.src = thumbnailUrl;
      image.alt = "";
      image.loading = "lazy";
      image.decoding = "async";
      thumbnail.appendChild(image);
    } else {
      thumbnail = document.createElement("div");
      thumbnail.className = "popular-thumbnail popular-thumbnail-placeholder";
      thumbnail.setAttribute("aria-hidden", "true");
      thumbnail.textContent = "LINK";
    }

    article.append(copy, thumbnail);
    return article;
  }

  function createPopularVideo(video) {
    if (!video || !Number.isSafeInteger(video.id) || typeof video.youtubeId !== "string" ||
        !/^[A-Za-z0-9_-]{11}$/.test(video.youtubeId) || typeof video.title !== "string" ||
        typeof video.description !== "string" || !Number.isSafeInteger(video.clicks) || video.clicks < 0) {
      throw new Error("A popular video contains invalid data.");
    }

    const article = document.createElement("article");
    article.className = "popular-item popular-video-item";
    const copy = document.createElement("div");
    copy.className = "popular-copy";
    const title = document.createElement("h4");
    title.textContent = video.title;
    const description = document.createElement("p");
    description.textContent = video.description || "No description provided.";
    const details = document.createElement("div");
    details.className = "popular-details";
    const count = document.createElement("span");
    count.className = "popular-count";
    count.textContent = video.clicks.toLocaleString() + (video.clicks === 1 ? " click" : " clicks");
    const action = document.createElement("a");
    action.className = "button button-primary popular-action";
    action.href = "/watch/" + encodeURIComponent(video.id);
    action.target = "_blank";
    action.rel = "noopener noreferrer";
    action.innerHTML = '<svg class="button-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m8 5 12 7-12 7z"></path></svg><span>View Video</span>';
    details.append(count, action);
    copy.append(title, description, details);

    const thumbnail = document.createElement("a");
    thumbnail.className = "popular-thumbnail popular-video-thumbnail";
    thumbnail.href = action.href;
    thumbnail.target = "_blank";
    thumbnail.rel = "noopener noreferrer";
    thumbnail.setAttribute("aria-label", "View " + video.title);
    const image = document.createElement("img");
    image.src = safeImageUrl(video.thumbnail) ||
      "https://img.youtube.com/vi/" + encodeURIComponent(video.youtubeId) + "/hqdefault.jpg";
    image.alt = "";
    image.loading = "lazy";
    image.decoding = "async";
    const play = document.createElement("span");
    play.className = "popular-play";
    play.setAttribute("aria-hidden", "true");
    play.textContent = "▶";
    thumbnail.append(image, play);

    article.append(copy, thumbnail);
    return article;
  }

  function renderPopular(content) {
    if (!content || !Array.isArray(content.links) || !Array.isArray(content.videos)) {
      throw new Error("Popular content returned an invalid response.");
    }
    popularLinksList.replaceChildren();
    popularVideosList.replaceChildren();
    if (!content.links.length) showMessage(popularLinksList, "No popular links are available yet.", "empty-content");
    else content.links.forEach((link, index) => popularLinksList.appendChild(createPopularLink(link, index)));
    if (!content.videos.length) showMessage(popularVideosList, "No popular videos are available yet.", "empty-content");
    else content.videos.forEach((video) => popularVideosList.appendChild(createPopularVideo(video)));
    window.dispatchEvent(new CustomEvent("orbit:popular-ready"));
  }

  function showPopularError(error) {
    console.error("Could not load Hot & Popular content.", error);
    showMessage(popularLinksList, "Popular links could not be loaded. Please try again later.", "content-error");
    showMessage(popularVideosList, "Popular videos could not be loaded. Please try again later.", "content-error");
  }

  async function loadPageContent() {
    getJson("/api/public/featured").then(renderFeatured).catch(showFeaturedError);
    getJson("/api/public/popular").then(renderPopular).catch(showPopularError);
    const [config, videos, resources] = await Promise.all([
      getJson("/api/public/config"),
      getJson("/api/public/videos"),
      getJson("/api/public/resources")
    ]);
    all("[data-channel-name]").forEach((element) => { element.textContent = config.channel.name; });
    all("[data-channel-handle]").forEach((element) => { element.textContent = config.channel.handle + " · Creator"; });
    all("[data-channel-description]").forEach((element) => { element.textContent = config.channel.description; });
    const channelUrl = safeHttpUrl(config.channel.url);
    const subscribeUrl = safeHttpUrl(config.channel.subscribeUrl);
    all("[data-channel-url]").forEach((element) => { if (channelUrl) element.href = channelUrl; });
    all("[data-subscribe-url]").forEach((element) => { if (subscribeUrl) element.href = subscribeUrl; });
    all("[data-contact-email]").forEach((element) => {
      element.href = config.channel.contactEmail ? "mailto:" + config.channel.contactEmail : "#contact";
    });
    const profile = one("[data-channel-profile]");
    const banner = one("[data-channel-banner]");
    if (profile) profile.src = config.channel.profileImage;
    if (banner) banner.src = config.channel.banner;
    one("[data-year]").textContent = String(new Date().getFullYear());
    renderVideos(videos);
    renderResources(resources);
  }

  const menuToggle = one(".menu-toggle");
  const navLinks = one(".nav-links");
  const setMenuOpen = (open) => {
    if (!menuToggle || !navLinks) return;
    menuToggle.setAttribute("aria-expanded", String(open));
    menuToggle.setAttribute("aria-label", open ? "Close navigation menu" : "Open navigation menu");
    if (window.gsap && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      window.gsap.killTweensOf(navLinks);
      if (open) {
        navLinks.classList.add("is-open");
        window.gsap.fromTo(navLinks, { height: 0, autoAlpha: 0, y: -8 }, {
          height: "auto", autoAlpha: 1, y: 0, duration: 0.3, ease: "power2.out", clearProps: "height"
        });
      } else if (navLinks.classList.contains("is-open")) {
        window.gsap.to(navLinks, {
          height: 0, autoAlpha: 0, y: -6, duration: 0.2, ease: "power1.in",
          onComplete: () => { navLinks.classList.remove("is-open"); window.gsap.set(navLinks, { clearProps: "all" }); }
        });
      }
    } else {
      navLinks.classList.toggle("is-open", open);
    }
  };
  if (menuToggle && navLinks) {
    menuToggle.addEventListener("click", () => {
      const isOpen = menuToggle.getAttribute("aria-expanded") === "true";
      setMenuOpen(!isOpen);
    });
    all(".nav-link", navLinks).forEach((link) => link.addEventListener("click", () => setMenuOpen(false)));
    document.addEventListener("keydown", (event) => { if (event.key === "Escape") setMenuOpen(false); });
  }

  if (navSearch && siteSearchToggle && siteSearchPanel && siteSearchInput && siteSearchResults) {
    siteSearchToggle.addEventListener("click", () => {
      setSiteSearchOpen(siteSearchPanel.hidden, siteSearchPanel.hidden);
    });
    siteSearchInput.addEventListener("input", () => renderSiteSearch(siteSearchInput.value));
    siteSearchInput.addEventListener("keydown", (event) => {
      const firstResult = one(".site-search-result", siteSearchResults);
      if (event.key === "ArrowDown" && firstResult) {
        event.preventDefault();
        firstResult.focus();
      } else if (event.key === "Enter" && firstResult) {
        event.preventDefault();
        firstResult.click();
      }
    });
    siteSearchResults.addEventListener("click", (event) => {
      if (event.target.closest(".site-search-result")) setSiteSearchOpen(false, false);
    });
    document.addEventListener("pointerdown", (event) => {
      if (!navSearch.contains(event.target) && !siteSearchPanel.hidden) setSiteSearchOpen(false, false);
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !siteSearchPanel.hidden) {
        event.stopPropagation();
        setSiteSearchOpen(false, true);
      }
    });
  }

  const themeToggle = one(".theme-toggle");
  if (themeToggle) {
    const savedTheme = localStorage.getItem("orbit-theme");
    if (savedTheme === "light") document.body.classList.add("light-theme");
    const updateLabel = () => {
      const label = document.body.classList.contains("light-theme") ? "Switch to dark mode" : "Switch to light mode";
      themeToggle.setAttribute("aria-label", label);
      themeToggle.setAttribute("title", label);
    };
    updateLabel();
    themeToggle.addEventListener("click", () => {
      const isLight = document.body.classList.toggle("light-theme");
      localStorage.setItem("orbit-theme", isLight ? "light" : "dark");
      updateLabel();
    });
  }

  all(".faq-item").forEach((item) => {
    item.addEventListener("toggle", () => {
      if (!item.open) return;
      all(".faq-item").filter((other) => other !== item && other.open).forEach((other) => {
        const answer = one("p", other);
        if (window.gsap && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
          window.gsap.to(answer, {
            height: 0,
            autoAlpha: 0,
            duration: 0.22,
            ease: "power1.in",
            onComplete: () => { other.open = false; window.gsap.set(answer, { clearProps: "all" }); }
          });
        } else {
          other.open = false;
        }
      });
    });
  });

  if (resourceList) {
    const subscribeNudge = one("#subscribe-nudge");
    const continueButton = one("#continue-to-resource");
    const closeButton = one("#close-subscribe-nudge");
    let pendingResourceUrl = "";
    let continueIsAvailable = false;
    let releaseTimer;

    resourceList.addEventListener("click", (event) => {
      const link = event.target.closest("a.resource-get");
      if (!link || !subscribeNudge || typeof subscribeNudge.showModal !== "function") return;
      event.preventDefault();
      pendingResourceUrl = link.href;
      continueIsAvailable = false;
      continueButton.hidden = true;
      closeButton.hidden = true;
      subscribeNudge.showModal();
      const releaseAt = Date.now() + 45000;
      releaseTimer = window.setTimeout(() => {
        continueIsAvailable = true;
        continueButton.hidden = false;
        closeButton.hidden = false;
      }, Math.max(0, releaseAt - Date.now()));
    });

    subscribeNudge.addEventListener("cancel", (event) => {
      if (!continueIsAvailable) event.preventDefault();
    });
    const continueToResource = () => {
      if (continueIsAvailable) subscribeNudge.close();
    };
    continueButton.addEventListener("click", continueToResource);
    closeButton.addEventListener("click", continueToResource);
    subscribeNudge.addEventListener("close", () => {
      if (!continueIsAvailable) {
        subscribeNudge.showModal();
        return;
      }
      window.clearTimeout(releaseTimer);
      if (!pendingResourceUrl) return;
      const destination = pendingResourceUrl;
      pendingResourceUrl = "";
      window.location.assign(destination);
    });
  }

  if (resourceList && videoGrid) {
    loadPageContent().catch((error) => {
      console.error(error);
      showMessage(resourceList, "Resources could not be loaded. Please refresh the page.", "content-error");
      showMessage(videoGrid, "Videos could not be loaded. Please refresh the page.", "content-error");
    });
  }
})();
