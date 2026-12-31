// Lazy Website — GSAP ScrollTrigger animations, live Thinking Orbs, video controls & live release links.
document.addEventListener("DOMContentLoaded", () => {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

  // 1. Live Thinking Orbs (MIT port from app/orbs.js)
  const orbButtons = [...document.querySelectorAll("#orbs-grid .ocard")];
  const orbInstances = [];
  if (typeof ThinkingOrb === "function") {
    for (const card of orbButtons) {
      const canvas = card.querySelector("canvas");
      const state = card.dataset.state || "searching";
      const orb = new ThinkingOrb(canvas, {
        state,
        size: 56,
        dark: true,
        color: "#c4ff3e",
      });
      orb.start();
      orbInstances.push({ card, orb, state });
      card.addEventListener("click", () => {
        for (const c of orbButtons) c.classList.remove("on");
        card.classList.add("on");
      });
    }
  }

  // 2. Playable Launch Video Controls (media/lazy-demo.mp4)
  const video = document.getElementById("demo-video");
  const playOverlay = document.getElementById("video-play-overlay");
  const toggleBtn = document.getElementById("vid-toggle");
  const muteBtn = document.getElementById("vid-mute");
  const scrub = document.getElementById("vid-scrub");
  const fill = document.getElementById("vid-fill");
  const timeEl = document.getElementById("vid-time");

  const fmt = (sec) => {
    const s = Math.max(0, Math.floor(sec || 0));
    return `00:${String(s).padStart(2, "0")}`;
  };

  const syncUi = () => {
    const paused = video.paused;
    playOverlay.classList.toggle("hidden", !paused);
    toggleBtn.textContent = paused ? "Play" : "Pause";
    muteBtn.textContent = video.muted ? "Unmute" : "Mute";
    const dur = video.duration || 20;
    const pct = Math.max(0, Math.min(100, (video.currentTime / dur) * 100));
    fill.style.width = `${pct}%`;
    timeEl.textContent = `${fmt(video.currentTime)} / ${fmt(dur)}`;
  };

  const togglePlay = () => {
    if (video.paused) video.play().catch(() => {});
    else video.pause();
    syncUi();
  };

  playOverlay.addEventListener("click", togglePlay);
  toggleBtn.addEventListener("click", togglePlay);
  video.addEventListener("click", togglePlay);
  video.addEventListener("timeupdate", syncUi);
  video.addEventListener("play", syncUi);
  video.addEventListener("pause", syncUi);
  video.addEventListener("ended", syncUi);
  muteBtn.addEventListener("click", () => {
    video.muted = !video.muted;
    syncUi();
  });
  scrub.addEventListener("click", (e) => {
    const rect = scrub.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    video.currentTime = frac * (video.duration || 20);
    syncUi();
  });
  syncUi();

  // 3. Screenshot Gallery Lightbox
  const lb = document.getElementById("lightbox");
  const lbImg = document.getElementById("lb-img");
  const lbCap = document.getElementById("lb-cap");
  const closeLb = () => {
    lb.hidden = true;
    lbImg.src = "";
  };
  document.querySelectorAll(".gcard").forEach((btn) => {
    btn.addEventListener("click", () => {
      lbImg.src = btn.dataset.full;
      lbImg.alt = btn.dataset.caption || "";
      lbCap.textContent = btn.dataset.caption || "";
      lb.hidden = false;
    });
  });
  document.getElementById("lb-close").addEventListener("click", closeLb);
  lb.addEventListener("click", (e) => {
    if (e.target === lb) closeLb();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !lb.hidden) closeLb();
  });

  // 4. GSAP + ScrollTrigger Motion Choreography
  if (!reduced && typeof gsap !== "undefined") {
    if (typeof ScrollTrigger !== "undefined") gsap.registerPlugin(ScrollTrigger);

    // Hero staggered entrance
    gsap.from(".hero-stagger", {
      y: 26,
      opacity: 0,
      duration: 0.72,
      stagger: 0.08,
      ease: "power3.out",
      clearProps: "transform",
    });

    // Subtle keycap press loop
    const caps = document.querySelectorAll(".keycap");
    if (caps.length) {
      const kt = gsap.timeline({ repeat: -1, repeatDelay: 3.4 });
      kt.to(caps, {
        className: "keycap pressed",
        duration: 0.08,
        stagger: 0.09,
      }).to(caps, {
        className: "keycap",
        duration: 0.14,
        delay: 0.45,
        stagger: 0.05,
      });
    }

    // Video theater scroll-scrubbed scale reveal
    if (typeof ScrollTrigger !== "undefined") {
      gsap.fromTo(
        "#video-shell",
        { scale: 0.94, y: 24 },
        {
          scale: 1,
          y: 0,
          ease: "power2.out",
          scrollTrigger: {
            trigger: "#video-shell",
            start: "top 92%",
            end: "top 40%",
            scrub: 0.6,
          },
        },
      );

      // Section headers reveal
      gsap.utils.toArray(".reveal").forEach((el) => {
        gsap.from(el, {
          y: 28,
          opacity: 0,
          duration: 0.7,
          ease: "power3.out",
          scrollTrigger: { trigger: el, start: "top 86%", once: true },
        });
      });

      // Staggered bento & gallery cards
      gsap.utils.toArray(".bento, .gallery").forEach((group) => {
        const cards = group.querySelectorAll(".reveal-card");
        gsap.from(cards, {
          y: 34,
          opacity: 0,
          duration: 0.65,
          stagger: 0.08,
          ease: "power3.out",
          clearProps: "transform",
          scrollTrigger: { trigger: group, start: "top 84%", once: true },
        });
      });

      // Animated 188 apps counter
      const counterEl = document.getElementById("app-counter");
      if (counterEl) {
        const target = Number(counterEl.dataset.target) || 188;
        const obj = { val: 0 };
        gsap.to(obj, {
          val: target,
          duration: 1.3,
          ease: "power2.out",
          scrollTrigger: { trigger: counterEl, start: "top 88%", once: true },
          onUpdate: () => {
            counterEl.textContent = String(Math.round(obj.val));
          },
        });
      }

      // Cycle active Thinking Orb highlight as user scrolls across #orbs
      if (orbButtons.length) {
        ScrollTrigger.create({
          trigger: "#orbs",
          start: "top 70%",
          end: "bottom 30%",
          onUpdate: (self) => {
            const idx = Math.min(
              orbButtons.length - 1,
              Math.floor(self.progress * orbButtons.length),
            );
            orbButtons.forEach((b, i) => b.classList.toggle("on", i === idx));
          },
        });
      }

      // Gentle cursor glide inside ref e1 demo card
      const cur = document.querySelector(".demo-cursor");
      if (cur) {
        gsap.to(cur, {
          x: -24,
          y: -14,
          duration: 1.6,
          repeat: -1,
          yoyo: true,
          ease: "sine.inOut",
        });
      }
    }
  }

  // 5. Hydrate Latest Clean Semver Release URLs & Total Downloads Counter from GitHub API
  fetch("https://api.github.com/repos/avadhutgiri12/Lazy/releases?per_page=100")
    .then((r) => (r.ok ? r.json() : null))
    .then((releases) => {
      if (!Array.isArray(releases) || !releases.length) return;
      const valid = releases.filter((r) => r && !r.draft && Array.isArray(r.assets));

      // Sum total downloads across all Lazy Setup & Portable executables (zero telemetry)
      let totalDownloads = 0;
      for (const rel of valid) {
        for (const asset of rel.assets) {
          if (/^Lazy-(Setup|Portable)-.*\.exe$/i.test(asset?.name || "")) {
            totalDownloads += Number(asset.download_count) || 0;
          }
        }
      }
      const formatted = totalDownloads.toLocaleString();
      const totalEl = document.getElementById("total-downloads");
      if (totalEl) totalEl.textContent = formatted;
      const heroEl = document.getElementById("hero-downloads");
      if (heroEl && totalDownloads > 0) heroEl.textContent = ` · ${formatted} DOWNLOADS`;

      // Prefer latest clean semver release (vX.Y.Z); fall back to newest release
      const cleanRel = valid.find(
        (r) => !r.prerelease && /^v\d+\.\d+\.\d+$/.test(String(r.tag_name || "")),
      );
      const rel = cleanRel || valid[0];
      if (!rel) return;

      const tag = rel.tag_name || "v1.1.0";
      document.getElementById("nav-ver").textContent = tag;
      document.getElementById("release-meta").textContent = `Latest: ${tag} · Windows x64`;
      const setup = rel.assets.find((a) => /Lazy-Setup-.*\.exe$/i.test(a.name));
      const portable = rel.assets.find((a) => /Lazy-Portable-.*\.exe$/i.test(a.name));
      if (setup) {
        document.getElementById("hero-setup-btn").href = setup.browser_download_url;
        document.getElementById("dl-setup-card").href = setup.browser_download_url;
        document.getElementById("dl-setup-name").textContent = `${setup.name} ↗`;
      }
      if (portable) {
        document.getElementById("hero-portable-btn").href = portable.browser_download_url;
        document.getElementById("dl-portable-card").href = portable.browser_download_url;
        document.getElementById("dl-portable-name").textContent = `${portable.name} ↗`;
      }
    })
    .catch(() => {});
});
