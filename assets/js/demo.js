(() => {
  const canvas = document.getElementById("field-canvas");
  if (!canvas) return;
  const context = canvas.getContext("2d");
  if (!context) return;

  const width = 360;
  const height = 270;
  const buffer = document.createElement("canvas");
  buffer.width = width;
  buffer.height = height;
  const bufferContext = buffer.getContext("2d", { willReadFrequently: true });
  if (!bufferContext) return;

  const image = bufferContext.createImageData(width, height);
  const pixels = image.data;
  const radius = new Float32Array(width * height);
  const angle = new Float32Array(width * height);
  const xs = new Float32Array(width * height);
  const ys = new Float32Array(width * height);
  const dither = new Float32Array(width * height);

  for (let row = 0; row < height; row += 1) {
    for (let col = 0; col < width; col += 1) {
      const i = row * width + col;
      const x = ((col + 0.5) / width) * 2 - 1;
      const y = (((row + 0.5) / height) * 2 - 1) * (height / width);
      xs[i] = x;
      ys[i] = y;
      radius[i] = Math.hypot(x, y);
      angle[i] = Math.atan2(y, x);
      dither[i] = (((i * 2654435761) >>> 28) / 15 - 0.5) * 4;
    }
  }

  const paletteStops = [
    [0.0, 74, 134, 255],
    [0.12, 105, 152, 255],
    [0.2, 180, 146, 255],
    [0.28, 255, 140, 255],
    [0.39, 255, 74, 192],
    [0.51, 255, 103, 44],
    [0.64, 189, 133, 43],
    [0.76, 117, 142, 47],
    [0.86, 48, 138, 102],
    [0.95, 30, 156, 191],
    [1.0, 74, 134, 255],
  ];
  const lutSize = 1024;
  const lut = new Uint8ClampedArray(lutSize * 3);

  function paletteSample(t) {
    let left = paletteStops[0];
    let right = paletteStops[paletteStops.length - 1];
    for (let i = 0; i < paletteStops.length - 1; i += 1) {
      if (t >= paletteStops[i][0] && t <= paletteStops[i + 1][0]) {
        left = paletteStops[i];
        right = paletteStops[i + 1];
        break;
      }
    }
    const span = right[0] - left[0] || 1;
    const k = (t - left[0]) / span;
    return [
      left[1] + (right[1] - left[1]) * k,
      left[2] + (right[2] - left[2]) * k,
      left[3] + (right[3] - left[3]) * k,
    ];
  }

  for (let i = 0; i < lutSize; i += 1) {
    const color = paletteSample(i / (lutSize - 1));
    lut[i * 3] = color[0];
    lut[i * 3 + 1] = color[1];
    lut[i * 3 + 2] = color[2];
  }

  const state = {
    mode: "wave",
    paused: false,
    level: 0.62,
    time: 0,
    inView: true,
    raf: 0,
    last: 0,
  };

  const prefersReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const modeButtons = Array.from(document.querySelectorAll(".mode-btn"));
  const toggleButton = document.getElementById("field-toggle");
  const toggleLabel = toggleButton ? toggleButton.querySelector(".toggle-label") : null;
  const levelInput = document.getElementById("field-level");
  const levelOutput = document.getElementById("level-out");

  const bands = new Float32Array(8);

  function makeBands(mode, time) {
    if (mode === "pulse") {
      const beatPhase = (time * 1.82) % 1;
      const beat = Math.pow(1 - beatPhase, 3.2);
      for (let i = 0; i < 8; i += 1) {
        const slow = 0.5 + 0.5 * Math.sin(time * (0.26 + i * 0.055) + i * 1.57);
        const movement = i < 3 ? 0.35 + beat * 0.65 : 0.62 + Math.sin(beatPhase * Math.PI) * 0.3;
        bands[i] = Math.min(1, 0.12 + slow * 0.72 * movement);
      }
      return beat;
    }
    if (mode === "still") {
      for (let i = 0; i < 8; i += 1) {
        bands[i] = 0.35 + 0.06 * Math.sin(time * 0.13 + i * 1.8);
      }
      return 0.62;
    }
    let sum = 0;
    for (let i = 0; i < 8; i += 1) {
      const value = 0.5 + 0.5 * Math.sin(time * (0.38 + i * 0.035) + i * 1.16);
      bands[i] = 0.2 + value * 0.68;
      sum += bands[i];
    }
    return 0.52 + (sum / 8 - 0.5) * 0.4;
  }

  function render(time) {
    const mode = state.mode;
    const energy = makeBands(mode, time);
    const level = state.level;
    const speedShift = mode === "pulse" ? 1 : mode === "still" ? 0.2 : 0.65;
    const phase = time * speedShift;
    const localTime = time * (mode === "pulse" ? 1.1 : 0.55);
    const b0 = bands[0];
    const b1 = bands[1];
    const b2 = bands[2];
    const b3 = bands[3];
    const b4 = bands[4];
    const b5 = bands[5];
    const b6 = bands[6];
    const b7 = bands[7];
    const gain = (0.35 + 0.85 * level) * (0.62 + energy * 0.38);
    const warp = 0.55 + 0.7 * level + energy * 0.35;

    for (let i = 0; i < width * height; i += 1) {
      const r = radius[i];
      const a = angle[i];
      const x = xs[i];
      const y = ys[i];
      const lobes = Math.sin(a * 3 + r * 4.3 + phase * 0.28 + b2 * 1.7);
      const twist = a + r * (2.2 + warp * 1.3) + lobes * (0.42 + b3 * 0.35) + phase * 0.11;
      const radial = Math.sin(r * (15.5 + level * 5.5) - localTime * 1.05 + lobes * 1.35 + b0 * 2.4);
      const fine = Math.sin(r * 31 + twist * 6 - localTime * 0.62 + b5 * 2.6 + x * 2.2);
      const wide = Math.sin(x * 3.2 + y * 5.6 + localTime * 0.34 + b1 * 1.8);
      const field = 0.5 + 0.5 * (radial * 0.56 + lobes * 0.22 + fine * 0.14 + wide * 0.08);

      let light = Math.max(0, Math.min(1, (field - 0.2) / 0.68));
      light = light * light * (3 - 2 * light);
      light = Math.pow(light, 1.22);

      const edge = Math.max(0, Math.min(1, (1.25 - r) / 0.83));
      const center = Math.max(0, 1 - r * 0.7);
      const beam = Math.sin(a * 2 - localTime * 0.22 + b4 * 2.1) * 0.5 + 0.5;
      const alpha = Math.min(1, 0.12 + light * (0.58 + beam * 0.22) * (0.42 + edge * 0.58) + center * 0.08);

      let hue = (0.045 + a / (Math.PI * 2) + 0.06 * Math.sin(a * 2 + phase * 0.15) + r * 0.28 + 0.12 * lobes + 0.06 * Math.sin(localTime * 0.18 + b6 * 2)) % 1;
      if (hue < 0) hue += 1;
      const colorIndex = (Math.floor(hue * (lutSize - 1)) * 3) | 0;
      const shade = Math.pow(alpha, 1.22) * gain;
      const out = i * 4;
      const grain = dither[i];
      pixels[out] = lut[colorIndex] * shade + grain;
      pixels[out + 1] = lut[colorIndex + 1] * shade + grain;
      pixels[out + 2] = lut[colorIndex + 2] * shade + grain;
      pixels[out + 3] = 255;
    }

    bufferContext.putImageData(image, 0, 0);
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(buffer, 0, 0, canvas.width, canvas.height);

    const glow = context.createRadialGradient(
      canvas.width * 0.5,
      canvas.height * 0.47,
      0,
      canvas.width * 0.5,
      canvas.height * 0.47,
      canvas.width * 0.55
    );
    glow.addColorStop(0, "rgba(255, 175, 120, 0.14)");
    glow.addColorStop(0.45, "rgba(255, 112, 67, 0.04)");
    glow.addColorStop(1, "rgba(0, 0, 0, 0)");
    context.save();
    context.globalCompositeOperation = "screen";
    context.fillStyle = glow;
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.restore();
  }

  function frame(now) {
    if (state.paused || !state.inView) {
      state.raf = 0;
      return;
    }
    if (!state.last) state.last = now;
    const elapsed = Math.min(100, now - state.last);
    state.last = now;
    state.time += elapsed / 1000;
    render(state.time);
    state.raf = window.requestAnimationFrame(frame);
  }

  function schedule() {
    if (state.raf) {
      window.cancelAnimationFrame(state.raf);
      state.raf = 0;
    }
    if (!state.paused && state.inView) {
      state.last = 0;
      state.raf = window.requestAnimationFrame(frame);
    }
  }

  function setPaused(paused) {
    state.paused = paused;
    if (toggleButton) toggleButton.setAttribute("aria-pressed", String(paused));
    if (toggleLabel) toggleLabel.textContent = paused ? "Запустить" : "Пауза";
    if (!paused) {
      state.last = 0;
      schedule();
    } else {
      render(state.time);
    }
  }

  if (modeButtons.length) {
    modeButtons.forEach((button) => {
      const active = button.dataset.mode === state.mode;
      button.setAttribute("aria-pressed", String(active));
      button.addEventListener("click", () => {
        state.mode = button.dataset.mode || "wave";
        modeButtons.forEach((item) => item.setAttribute("aria-pressed", String(item === button)));
        if (state.paused) render(state.time);
      });
    });
  }

  if (toggleButton) {
    toggleButton.addEventListener("click", () => setPaused(!state.paused));
  }

  if (levelInput) {
    const updateLevel = () => {
      const value = Number(levelInput.value);
      state.level = Math.max(0, Math.min(1, value / 100));
      if (levelOutput) levelOutput.textContent = String(value);
      levelInput.style.setProperty("--level-pct", `${value}%`);
      if (state.paused) render(state.time);
    };
    levelInput.addEventListener("input", updateLevel);
    updateLevel();
  }

  if (prefersReduced) {
    state.paused = true;
    if (toggleButton) toggleButton.setAttribute("aria-pressed", "true");
    if (toggleLabel) toggleLabel.textContent = "Запустить";
  }

  if ("IntersectionObserver" in window) {
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        state.inView = Boolean(entry && entry.isIntersecting);
        if (state.inView) {
          schedule();
        } else if (state.raf) {
          window.cancelAnimationFrame(state.raf);
          state.raf = 0;
        }
      },
      { threshold: 0.04 }
    );
    observer.observe(canvas);
  }

  render(state.time);
  if (!state.paused) schedule();
})();
