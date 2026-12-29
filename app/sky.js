// Minimal ambient Stone × Acid-Lime backdrop for Setup Wizard.
class Sky {
  constructor(canvas) {
    this.canvas = canvas;
    this.height = this.target = 0;
    this.still = matchMedia("(prefers-reduced-motion: reduce)");
    document.addEventListener("visibilitychange", () => this.run());
  }
  climb(to) {
    this.from = this.height;
    this.target = to;
    this.began = performance.now();
    this.run();
  }
  run() {
    if (this.frame || document.hidden) return;
    const step = (time) => {
      this.frame = null;
      if (document.hidden) return;
      const t = this.still.matches
        ? 1
        : Math.min(1, (time - (this.began ?? 0)) / 900);
      const ease = 1 - (1 - t) ** 3;
      this.height = (this.from ?? 0) + (this.target - (this.from ?? 0)) * ease;
      this.draw(this.height);
      if (t < 1 && !this.still.matches)
        this.frame = requestAnimationFrame(step);
    };
    this.frame = requestAnimationFrame(step);
  }
  draw(up) {
    const { canvas } = this;
    const ratio = Math.min(2, devicePixelRatio) || 1;
    const width = Math.round(720 * ratio);
    if (canvas.width !== width) {
      canvas.width = width;
      canvas.height = Math.round(596 * ratio);
    }
    const c = canvas.getContext("2d");
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    // Warm stone canvas
    c.fillStyle = "#efefeb";
    c.fillRect(0, 0, 720, 596);
    // Soft organic acid-lime radial accent shifting gently with setup progress
    const cx = 610 - up * 160;
    const cy = 90 + up * 120;
    const g = c.createRadialGradient(cx, cy, 10, cx, cy, 320);
    g.addColorStop(0, "rgba(196, 255, 62, 0.28)");
    g.addColorStop(0.55, "rgba(196, 255, 62, 0.08)");
    g.addColorStop(1, "rgba(239, 239, 235, 0)");
    c.fillStyle = g;
    c.fillRect(0, 0, 720, 596);
    // Subtle architectural dot grid
    c.fillStyle = "rgba(12, 12, 12, 0.055)";
    for (let x = 24; x < 720; x += 36) {
      for (let y = 24; y < 596; y += 36) {
        c.fillRect(x, y, 1.5, 1.5);
      }
    }
  }
}
