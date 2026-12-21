(() => {
  const SOURCE_WIDTH = 640;
  const SOURCE_HEIGHT = 480;
  const SINE_SIZE = 1024;
  const PHASE_SIZE = 65536;
  const SINE = new Int16Array(SINE_SIZE);
  const COLOR_R = new Uint16Array(PHASE_SIZE);
  const COLOR_G = new Uint16Array(PHASE_SIZE);
  const COLOR_B = new Uint16Array(PHASE_SIZE);
  const QX = new Int32Array(SOURCE_WIDTH);
  const QY = new Int32Array(SOURCE_HEIGHT);
  const QX2 = new Int32Array(SOURCE_WIDTH);
  const QY2 = new Int32Array(SOURCE_HEIGHT);
  const WX = new Int32Array(SOURCE_HEIGHT);
  const WY = new Int32Array(SOURCE_WIDTH);

  for (let i = 0; i < SINE_SIZE; i += 1) {
    SINE[i] = Math.round(32767 * Math.sin((2 * Math.PI * i) / SINE_SIZE));
  }

  function clamp15(value) {
    if (value < 0) return 0;
    if (value > 32767) return 32767;
    return value;
  }

  for (let phase = 0; phase < PHASE_SIZE; phase += 1) {
    const r0 = (32768 + SINE[((phase + 16384) & 0xffff) >> 6]) >> 1;
    const g0 = (32768 + SINE[((phase + 21627 + 16384) & 0xffff) >> 6]) >> 1;
    const b0 = (32768 + SINE[((phase + 43909 + 16384) & 0xffff) >> 6]) >> 1;
    const luma = (77 * r0 + 150 * g0 + 29 * b0) >> 8;
    COLOR_R[phase] = clamp15(luma + (((r0 - luma) * 345) >> 8));
    COLOR_G[phase] = clamp15(luma + (((g0 - luma) * 345) >> 8));
    COLOR_B[phase] = clamp15(luma + (((b0 - luma) * 345) >> 8));
  }

  for (let x = 0; x < SOURCE_WIDTH; x += 1) {
    QX[x] = (x - 320) * 11;
    QX2[x] = QX[x] * QX[x];
  }
  for (let y = 0; y < SOURCE_HEIGHT; y += 1) {
    QY[y] = (y - 240) * 11;
    QY2[y] = QY[y] * QY[y];
  }

  const presets = [
    {
      name: "шёлк",
      family: 1,
      config: {
        motion: 100,
        symmetry: 80,
        deformation: 90,
        palette: 104,
        bass: 96,
        high: 170,
        attack: 0,
        hue: 0,
      },
    },
    {
      name: "кварц",
      family: 3,
      config: {
        motion: 204,
        symmetry: 153,
        deformation: 153,
        palette: 153,
        bass: 77,
        high: 77,
        attack: 128,
        hue: 0,
      },
    },
    {
      name: "сахар",
      family: 3,
      config: {
        motion: 128,
        symmetry: 121,
        deformation: 26,
        palette: 102,
        bass: 77,
        high: 77,
        attack: 128,
        hue: 0,
      },
    },
    {
      name: "ртуть",
      family: 3,
      config: {
        motion: 26,
        symmetry: 204,
        deformation: 179,
        palette: 217,
        bass: 77,
        high: 77,
        attack: 128,
        hue: 0,
      },
    },
    {
      name: "зола",
      family: 3,
      config: {
        motion: 242,
        symmetry: 172,
        deformation: 51,
        palette: 242,
        bass: 77,
        high: 77,
        attack: 128,
        hue: 0,
      },
    },
    {
      name: "водоворот",
      family: 4,
      config: {
        motion: 96,
        symmetry: 102,
        deformation: 32,
        palette: 153,
        bass: 77,
        high: 77,
        attack: 128,
        hue: 0,
      },
    },
  ];

  function renderInk(target, width, height, feat, frame, c) {
    const f5 = feat[5];
    const midN = (feat[2] + feat[3] + feat[4]) >> 2;
    const mid = (midN * ((c.bass + c.high) >> 1)) >> 8;
    const ph = Math.imul(frame >>> 0, 16 + ((c.motion * 80) >> 8)) >>> 0;
    const t = (ph | 0) >> 1;
    const wamp = 410 + ((c.deformation * 2253) >> 8) + ((mid * 1434) >> 8);
    const m = 2 + ((c.symmetry * 7) >> 8);
    let cmp = ((c.symmetry * 204) >> 8) + ((mid * 38) >> 8);
    if (cmp > 255) cmp = 255;
    let n = 2 + ((cmp * 7) >> 8);
    if (n === m) n += 1;
    const tBase =
      36045 + c.palette * 257 + (f5 - 128) * 102 + (ph & 3) + c.hue;
    const sx = SOURCE_WIDTH / width;
    const sy = SOURCE_HEIGHT / height;

    for (let y = 0; y < SOURCE_HEIGHT; y += 1) {
      WX[y] = SINE[((QY[y] * 7 + (t >> 1)) & 0xffff) >> 6];
    }
    for (let x = 0; x < SOURCE_WIDTH; x += 1) {
      WY[x] = SINE[(((QX[x] * 6 - (t >> 2)) + 16384) & 0xffff) >> 6];
    }

    const sampleX = new Int32Array(width);
    const sampleY = new Int32Array(height);
    for (let col = 0; col < width; col += 1) {
      sampleX[col] = Math.floor((col + 0.5) * sx);
    }
    for (let row = 0; row < height; row += 1) {
      sampleY[row] = Math.floor((row + 0.5) * sy);
    }

    const pixels = new Uint32Array(target.buffer, target.byteOffset, width * height);
    let out = 0;
    for (let row = 0; row < height; row += 1) {
      const y = sampleY[row];
      const qy = QY[y];
      const wx = WX[y];
      for (let col = 0; col < width; col += 1) {
        const x = sampleX[col];
        const qx = QX[x];
        const wy = WY[x];
        const qx2 = qx + ((wx * wamp) >> 15);
        const qy2 = qy + ((wy * wamp) >> 15);
        const qx3 = ((qx2 + 32768) & 0xffff) - 32768;
        const qy3 = ((qy2 + 32768) & 0xffff) - 32768;
        const a = (qx3 * n) << 3;
        const b = (qy3 * m) << 3;
        const cc = (qx3 * m) << 3;
        const d = (qy3 * n) << 3;
        const w1 = a - (cc >> 3) - (b >> 3);
        const w2 = (a >> 2) + (b >> 1);
        const w3 = a + (b >> 3) + (d >> 3);
        const w4 = (cc >> 2) + (b >> 2) + (d >> 1);
        const ca = SINE[((w1 + t + 16384) & 0xffff) >> 6];
        const cb = SINE[((w2 - (t >> 1) + 16384) & 0xffff) >> 6];
        const ccv = SINE[((w3 + (t >> 1) + 16384) & 0xffff) >> 6];
        const cd = SINE[((w4 - (t >> 2) + 16384) & 0xffff) >> 6];
        const s14 = ((ca * cb) - (ccv * cd)) >> 16;
        const absS = s14 < 0 ? -s14 : s14;
        let v = 32768 - absS;
        if (v < 0) v = 0;
        v = (v * 5) >> 3;
        const ci = (tBase + ((s14 * 4096) >> 14)) & 0xffff;
        const r = (COLOR_R[ci] * v) >> 22;
        const g = (COLOR_G[ci] * v) >> 22;
        const bl = (COLOR_B[ci] * v) >> 22;
        pixels[out] = 0xff000000 | (bl << 16) | (g << 8) | r;
        out += 1;
      }
    }
  }

  function renderCymatics(target, width, height, feat, frame, c, vortex) {
    const f5 = feat[5];
    const midN = (feat[2] + feat[3] + feat[4]) >> 2;
    const highN = (feat[5] + feat[6] + feat[7]) >> 2;
    const mid = (midN * ((c.bass + c.high) >> 1)) >> 8;
    const high = (highN * c.high) >> 8;
    const ph = (frame * (16 + ((c.motion * 80) >> 8))) & 0xffff;
    const wamp = 410 + ((c.deformation * 2253) >> 8) + ((mid * 1434) >> 8);
    const m = 2 + ((c.symmetry * 7) >> 8);
    let cmp = ((c.symmetry * 204) >> 8) + ((mid * 38) >> 8);
    if (cmp > 255) cmp = 255;
    let n = 2 + ((cmp * 7) >> 8);
    if (n === m) n += 1;
    const cnt = 24 - (high >> 5);
    const tBase = 36045 + c.palette * 257 + (f5 - 128) * 102;
    const sx = SOURCE_WIDTH / width;
    const sy = SOURCE_HEIGHT / height;

    if (!vortex) {
      for (let y = 0; y < SOURCE_HEIGHT; y += 1) {
        WX[y] = SINE[((QY[y] * 7 + (ph >> 1)) & 0xffff) >> 6];
      }
      for (let x = 0; x < SOURCE_WIDTH; x += 1) {
        WY[x] = SINE[(((QX[x] * 6 - (ph >> 2)) + 16384) & 0xffff) >> 6];
      }
    }

    const sampleX = new Int32Array(width);
    const sampleY = new Int32Array(height);
    for (let col = 0; col < width; col += 1) {
      sampleX[col] = Math.floor((col + 0.5) * sx);
    }
    for (let row = 0; row < height; row += 1) {
      sampleY[row] = Math.floor((row + 0.5) * sy);
    }

    const pixels = new Uint32Array(target.buffer, target.byteOffset, width * height);
    let out = 0;
    for (let row = 0; row < height; row += 1) {
      const y = sampleY[row];
      const qy = QY[y];
      const qy2base = QY2[y];
      for (let col = 0; col < width; col += 1) {
        const x = sampleX[col];
        const qx = QX[x];
        let qx2;
        let qy2;
        if (vortex) {
          const angle =
            (((((QX2[x] + qy2base) >> 5) * c.deformation) >> 8) + ph) & 0xffff;
          const s = SINE[angle >> 6];
          const co = SINE[((angle + 16384) & 0xffff) >> 6];
          const k1 = (qx + qy) * co;
          const k2 = qx * (s - co);
          const k3 = qy * (s + co);
          qx2 = (k1 - k3) >> 15;
          qy2 = (k1 + k2) >> 15;
        } else {
          qx2 = qx + ((WX[y] * wamp) >> 15);
          qy2 = qy + ((WY[x] * wamp) >> 15);
        }
        const ca = SINE[((qx2 * n * 8 + ph + 16384) & 0xffff) >> 6];
        const cb = SINE[(((qy2 * m * 8) + 16384) & 0xffff) >> 6];
        const cc = SINE[(((qx2 * m * 8) + 16384) & 0xffff) >> 6];
        const cd = SINE[(((qy2 * n * 8 - ph) + 16384) & 0xffff) >> 6];
        const s14 = ((ca * cb) - (cc * cd)) >> 16;
        const absS = s14 < 0 ? -s14 : s14;
        let v = 32768 - absS * cnt;
        if (v < 0) v = 0;
        if (vortex) v = ((ca + 32768) >> 5) + 1024;
        const ci = (tBase + ((s14 * 29491) >> 14)) & 0xffff;
        let r = (COLOR_R[ci] * v) >> 22;
        let g = (COLOR_G[ci] * v) >> 22;
        let bl = (COLOR_B[ci] * v) >> 22;
        if (vortex) {
          r += 48;
          g += 48;
          bl += 48;
        }
        pixels[out] = 0xff000000 | (bl << 16) | (g << 8) | r;
        out += 1;
      }
    }
  }

  function renderFrame(target, width, height, index, feat, frame) {
    const preset = presets[index];
    if (!preset || !target || width < 1 || height < 1) return false;
    if (preset.family === 1) {
      renderInk(target, width, height, feat, frame, preset.config);
    } else {
      renderCymatics(
        target,
        width,
        height,
        feat,
        frame & 0xffff,
        preset.config,
        preset.family === 4
      );
    }
    return true;
  }

  window.LumenRtlLooks = Object.freeze({
    presets,
    renderFrame,
  });
})();
