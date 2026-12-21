(() => {
  const canvas = document.getElementById("midi-canvas");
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

  const paramValues = new Float32Array(8);
  const activeBeams = new Map();
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const bands = new Float32Array(8);
  const state = { motion: 0 };
  let visualLook = 0;
  let running = false;
  let raf = 0;
  let lastFrame = 0;
  let inView = true;

  function drawBeams(hueShift) {
    if (!activeBeams.size) return;
    const cx = canvas.width * 0.5;
    const cy = canvas.height * 0.47;
    const reach = Math.hypot(cx, cy) * 1.15;
    const hue = ((24 + hueShift * 360) % 360 + 360) % 360;
    context.save();
    context.globalCompositeOperation = "screen";
    for (const [note, beam] of activeBeams) {
      if (beam.level < 0.01) continue;
      const beamAngle = -Math.PI / 2 + ((note - 60) / 24) * Math.PI;
      const spread = 0.022 + beam.velocity * (0.026 + paramValues[7] * 0.075);
      const alpha = beam.level * (0.35 + 0.45 * beam.velocity);
      context.save();
      context.translate(cx, cy);
      context.rotate(beamAngle);
      const gradient = context.createLinearGradient(0, 0, reach, 0);
      gradient.addColorStop(0, `hsla(${hue}, 96%, 72%, ${(alpha * 0.5).toFixed(3)})`);
      gradient.addColorStop(0.45, `hsla(${hue}, 96%, 64%, ${(alpha * 0.15).toFixed(3)})`);
      gradient.addColorStop(1, `hsla(${hue}, 96%, 60%, 0)`);
      context.fillStyle = gradient;
      context.beginPath();
      context.moveTo(0, 0);
      context.lineTo(reach, -Math.tan(spread) * reach);
      context.lineTo(reach, Math.tan(spread) * reach);
      context.closePath();
      context.fill();
      context.strokeStyle = `hsla(${hue}, 100%, 82%, ${(alpha * 0.35).toFixed(3)})`;
      context.lineWidth = Math.max(1, beam.velocity * 2.5);
      context.beginPath();
      context.moveTo(0, 0);
      context.lineTo(reach, 0);
      context.stroke();
      context.restore();
    }
    context.restore();
  }

  function updateBands(time) {
    let sum = 0;
    for (let i = 0; i < 8; i += 1) {
      const value = 0.5 + 0.5 * Math.sin(time * (0.38 + i * 0.035) + i * 1.16);
      bands[i] = 0.2 + value * 0.68;
      sum += bands[i];
    }
    return 0.52 + (sum / 8 - 0.5) * 0.4;
  }

  function render(time) {
    const energy = updateBands(time);
    const phase = time * 0.65;
    const localTime = time * 0.55;
    const look = visualLook;
    const brightness = paramValues[0];
    const warp = 0.45 + paramValues[1] * 1.35 + 0.08 * Math.sin(look * 0.71);
    const radialFrequency = 11 + paramValues[2] * 14;
    const detailFrequency = 20 + paramValues[3] * 30;
    const detailWeight = 0.08 + paramValues[3] * 0.13;
    const hueShift = (paramValues[4] - 0.5) * 0.55 + (look - 8) * 0.012;
    const gamma = 0.72 + (1 - paramValues[5]) * 1.2;
    const b0 = bands[0];
    const b1 = bands[1];
    const b2 = bands[2];
    const b3 = bands[3];
    const b4 = bands[4];
    const b5 = bands[5];
    const b6 = bands[6];
    let beamPower = 0;
    for (const beam of activeBeams.values()) beamPower += beam.level * beam.velocity;
    const gain = (0.1 + brightness * 0.74) * (1 + Math.min(0.45, beamPower * 0.22));

    for (let i = 0; i < width * height; i += 1) {
      const r = radius[i];
      const a = angle[i];
      const x = xs[i];
      const y = ys[i];
      const lobes = Math.sin(a * 3 + r * 4.3 + phase * 0.28 + b2 * 1.7);
      const twist = a + r * (2.2 + warp * 1.3) + lobes * (0.42 + b3 * 0.35) + phase * 0.11;
      const radial = Math.sin(
        r * radialFrequency - localTime * 1.05 + lobes * 1.35 + b0 * 2.4
      );
      const fine = Math.sin(
        r * detailFrequency + twist * 6 - localTime * 0.62 + b5 * 2.6 + x * 2.2
      );
      const wide = Math.sin(x * 3.2 + y * 5.6 + localTime * 0.34 + b1 * 1.8);
      const field =
        0.5 + 0.5 * (radial * 0.56 + lobes * 0.22 + fine * detailWeight + wide * 0.08);

      let light = Math.max(0, Math.min(1, (field - 0.2) / 0.68));
      light = light * light * (3 - 2 * light);
      light = Math.pow(light, gamma);

      const edge = Math.max(0, Math.min(1, (1.25 - r) / 0.83));
      const center = Math.max(0, 1 - r * 0.7);
      const beam = Math.sin(a * 2 - localTime * 0.22 + b4 * 2.1) * 0.5 + 0.5;
      const alpha = Math.min(
        1,
        0.12 + light * (0.58 + beam * 0.22) * (0.42 + edge * 0.58) + center * 0.08
      );

      let hue =
        (0.045 +
          a / (Math.PI * 2) +
          0.06 * Math.sin(a * 2 + phase * 0.15) +
          r * 0.28 +
          0.12 * lobes +
          0.06 * Math.sin(localTime * 0.18 + b6 * 2) +
          hueShift) %
        1;
      if (hue < 0) hue += 1;
      const colorIndex = (Math.floor(hue * (lutSize - 1)) * 3) | 0;
      const shade = Math.pow(alpha, 1.22) * gain * (0.92 + energy * 0.08);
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

    drawBeams(hueShift);
  }

  function updateBeams(delta) {
    const ease = Math.min(1, delta * 11);
    for (const [note, beam] of activeBeams) {
      beam.level += (beam.target - beam.level) * ease;
      if (beam.target === 0 && beam.level < 0.01) activeBeams.delete(note);
    }
  }

  function frame(now) {
    if (!running) return;
    if (!lastFrame) lastFrame = now;
    const elapsed = Math.max(0, Math.min(0.05, (now - lastFrame) / 1000));
    lastFrame = now;
    state.motion += elapsed * (0.35 + paramValues[6] * 1.8);
    updateBeams(elapsed);
    render(state.motion);
    raf = window.requestAnimationFrame(frame);
  }

  function start() {
    if (running || reducedMotion) return;
    running = true;
    lastFrame = 0;
    raf = window.requestAnimationFrame(frame);
  }

  function stop() {
    running = false;
    if (raf) window.cancelAnimationFrame(raf);
    raf = 0;
  }

  const data = window.LUMEN_MIDI_DATA || { scenes: [], presets: {} };
  const TRACK_NAMES = ["драм", "бас", "лид", "пэд"];
  const PERF_PARAMS = [24, 23, 22, 25, 26, 27, 28, 40];
  const PERF_NAMES = ["срез", "характер", "органика", "тело", "удар", "хвост", "пульс", "кран"];
  const INITIAL_LENGTHS = [16, 12, 5, 16];
  const INITIAL_PRESETS = ["", "modern-bass", "modern-lead", "juno-pad"];
  const DEFAULT_P = [
    0.775, 0, 0.45, 0.3, 0.85, 0.15, 0.06, 0.6,
    0, 0.55, 0.25, 0, 0, 0, 0, 0.167,
    0.45, 0.3, 0.5, 0, 0.5, 0.5, 0.35, 0.35,
    0.5, 0.4, 0.35, 0.35, 0.5, 0.4, 0.5, 0.5,
    0.6, 0.6, 0.5, 0.5, 0.6, 0.5, 0.5, 0.5,
    0, 0, 0, 0, 1, 0, 0, 0,
  ];
  const PRESET_NAMES = Object.keys(data.presets);
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const clamp01 = (value) => clamp(value, 0, 1);

  function makeStep() {
    return { notes: [] };
  }

  const tracks = TRACK_NAMES.map((name, index) => {
    const found = data.presets[INITIAL_PRESETS[index]];
    return {
      index,
      name,
      presetName: index === 0 ? "драм-кит" : INITIAL_PRESETS[index],
      p: Float32Array.from(found ? found.p : DEFAULT_P),
      voicing: found ? found.v : 0,
      length: INITIAL_LENGTHS[index],
      muted: false,
      steps: Array.from({ length: 64 }, makeStep),
      held: new Map(),
      voices: new Set(),
      lastRecordAt: 0,
      lastRecordStep: -1,
      bend: 0,
      nodes: null,
    };
  });

  let activeTrackIndex = 1;
  let lastSynthTrack = 1;
  let sceneIndex = -1;
  let seqOn = false;
  let recAuto = false;
  let bpm = 88;
  let presetIndex = 0;
  let heldPad = -1;
  const padTapAt = [0, 0, 0, 0];
  const knobLast = new Array(8).fill(-1);
  const knobAt = new Array(8).fill(0);
  const manualTokens = new Map();

  const clock = {
    active: false,
    timer: 0,
    nextAt: 0,
    stepStartedAt: 0,
    gstep: 0,
    bar: 0,
    pos: [...INITIAL_LENGTHS].map((length) => length - 1),
  };

  const statusElement = document.getElementById("midi-status");
  const chipElement = document.getElementById("midi-chip");
  const connectButton = document.getElementById("midi-connect");
  const audioButton = document.getElementById("audio-toggle");
  const noteReadout = document.getElementById("note-readout");
  const velocityReadout = document.getElementById("velocity-readout");
  const beamReadout = document.getElementById("beam-readout");
  const trackReadout = document.getElementById("demo-track-readout");
  const messageElement = document.getElementById("demo-message");
  const seqStatus = document.getElementById("demo-seq-status");
  const sceneReadout = document.getElementById("demo-scene-readout");
  const presetReadout = document.getElementById("demo-preset-readout");
  const trackButtons = Array.from(document.querySelectorAll(".demo-track[data-track]"));
  const sceneButtons = Array.from(document.querySelectorAll(".demo-scene[data-scene]"));
  const recordButton = document.getElementById("demo-record");
  const clearButton = document.getElementById("demo-clear");
  const playButton = document.getElementById("demo-play");
  const nextPresetButton = document.getElementById("demo-next-preset");
  const bpmInput = document.getElementById("demo-bpm");
  const noteButtons = Array.from(document.querySelectorAll(".note-key"));
  const stepStrip = document.getElementById("demo-steps");
  const stepDots = [];
  if (stepStrip) {
    for (let i = 0; i < 16; i += 1) {
      const dot = document.createElement("span");
      dot.className = i % 4 === 0 ? "is-beat" : "";
      stepStrip.appendChild(dot);
      stepDots.push(dot);
    }
  }
  const paramControls = Array.from(document.querySelectorAll("#demo-params input[data-perf]")).map((input) => ({
    slot: Number(input.dataset.perf),
    input,
    output: document.getElementById(input.id + "-out"),
  }));

  function noteName(note) {
    const names = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
    return names[((note % 12) + 12) % 12] + (Math.floor(note / 12) - 1);
  }

  function noteCount(track) {
    let count = 0;
    for (const step of track.steps) count += step.notes.length;
    return count;
  }

  function announce(text) {
    if (messageElement) messageElement.textContent = text;
  }

  function updateNoteReadout(note, velocity) {
    if (noteReadout) noteReadout.textContent = noteName(note);
    if (velocityReadout) velocityReadout.textContent = String(velocity);
  }

  function updateBeamReadout() {
    if (!beamReadout) return;
    let count = 0;
    for (const beam of activeBeams.values()) {
      if (beam.target === 1) count += 1;
    }
    beamReadout.textContent = String(count);
  }

  function updateNoteButtonStates() {
    for (const button of noteButtons) {
      const note = Number(button.dataset.note);
      const beam = activeBeams.get(note);
      button.classList.toggle("is-active", Boolean(beam && beam.target === 1));
    }
  }

  function addBeam(note, velocity, token) {
    let beam = activeBeams.get(note);
    if (!beam) {
      beam = {
        level: reducedMotion ? 1 : 0,
        target: 1,
        velocity: 0.5,
        tokens: new Set(),
      };
      activeBeams.set(note, beam);
    }
    beam.tokens.add(token);
    beam.target = 1;
    beam.velocity = clamp(velocity / 127, 0.02, 1);
    if (reducedMotion) beam.level = 1;
    updateBeamReadout();
    updateNoteButtonStates();
  }

  function removeBeam(note, token) {
    const beam = activeBeams.get(note);
    if (!beam || !beam.tokens.has(token)) return;
    beam.tokens.delete(token);
    if (beam.tokens.size === 0) {
      if (reducedMotion) activeBeams.delete(note);
      else beam.target = 0;
    }
    updateBeamReadout();
    updateNoteButtonStates();
    if (!running) render(state.motion);
  }

  function clearBeams() {
    for (const [note, beam] of activeBeams) {
      beam.tokens.clear();
      if (reducedMotion) activeBeams.delete(note);
      else beam.target = 0;
    }
    updateBeamReadout();
    updateNoteButtonStates();
    if (!running) render(state.motion);
  }

  function effectiveParams(track) {
    const p = track.p;
    const k = (index) => (p[22 + index] - 0.5) * 2;
    return {
      cut: clamp01(p[0] + 0.45 * k(2)),
      res: clamp01(p[1] + 0.15 * k(1) - 0.1 * k(2)),
      detune: clamp01(p[2] + 0.3 * k(0)),
      attack: clamp01(p[3] - 0.25 * k(4)),
      release: clamp01(p[4] + 0.3 * k(5)),
      warp: clamp01(p[5]),
      sub: clamp01(p[8] + 0.6 * k(3)),
      envAmt: clamp(p[9] * 2 - 1 + 0.5 * k(4), -1, 1),
      lfoRate: clamp01(p[10]),
      lfoCut: clamp01(p[12] + 0.5 * k(6)),
      drive: clamp01(p[17] + 0.5 * k(1)),
      trem: clamp01(p[19] + 0.4 * k(6)),
      tone: clamp01(p[21] + 0.3 * k(2)),
      noise: clamp01(p[30] + 0.3 * k(0)),
      decay: clamp01(p[44]),
      crush: clamp01(p[40]),
      level: clamp01(p[7]),
      space: clamp01(p[6]),
    };
  }

  let noiseBuffer = null;

  function makeShaperCurve(drive, crush) {
    const curve = new Float32Array(1024);
    const amount = 1 + drive * 5;
    const normal = Math.tanh(amount);
    const levels = Math.pow(2, Math.round(10 - crush * 8));
    for (let i = 0; i < curve.length; i += 1) {
      const x = (i / (curve.length - 1)) * 2 - 1;
      const shaped = Math.tanh(x * amount) / normal;
      curve[i] = Math.round(shaped * levels) / levels;
    }
    return curve;
  }

  function startSynthVoice(track, note, velocity, options = {}) {
    const audioContext = audio.context;
    if (!audioContext || !audio.on || !track.nodes) return null;
    const when = options.when === undefined ? audioContext.currentTime : options.when;
    const eff = effectiveParams(track);
    const frequency = 440 * Math.pow(2, (note - 69) / 12);
    const bendCents = track.bend * track.p[15] * 1200;
    const spread = 1 + eff.detune * 28;
    const attack = 0.004 + Math.pow(eff.attack, 2) * 0.9;
    const decay = 0.08 + eff.decay * 1.1;
    const release = 0.05 + Math.pow(eff.release, 2) * 2.1;
    const level = Math.min(0.5, (0.05 + (velocity / 127) * 0.16) * (0.55 + eff.level * 0.45));

    const filter = audioContext.createBiquadFilter();
    filter.type = "lowpass";
    filter.Q.value = 0.5 + eff.res * 16;
    const baseCut = clamp(70 * Math.pow(2, eff.cut * 7.2), 40, 15000);
    const peakCut = clamp(baseCut * Math.pow(2, eff.envAmt * 1.8), 30, 18000);
    filter.frequency.setValueAtTime(clamp(baseCut * 0.35, 30, 18000), when);
    filter.frequency.exponentialRampToValueAtTime(
      peakCut,
      when + Math.max(0.008, Math.min(attack, 0.6))
    );
    filter.frequency.exponentialRampToValueAtTime(
      clamp(baseCut * 0.65, 30, 18000),
      when + attack + decay
    );

    const gain = audioContext.createGain();
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.linearRampToValueAtTime(level, when + attack);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, level * 0.65), when + attack + decay);

    const voice = {
      note,
      track,
      gain,
      filter,
      sources: [],
      oscillators: [],
      subGain: null,
      releaseSec: release,
      manual: Boolean(options.manual),
      sequenced: Boolean(options.sequenced),
      beamToken: options.beamToken || null,
      stopped: false,
      timer: 0,
    };

    const presetName = track.presetName.toLowerCase();
    const wave = /pad|strings|drone/.test(presetName) ? "triangle" : "sawtooth";
    const main = audioContext.createOscillator();
    main.type = wave;
    main.frequency.value = frequency;
    main.detune.value = -spread + bendCents;
    main.baseDetune = -spread;
    main.connect(filter);
    voice.sources.push(main);
    voice.oscillators.push(main);

    const second = audioContext.createOscillator();
    second.type = "sawtooth";
    second.frequency.value = frequency;
    second.detune.value = spread + bendCents;
    second.baseDetune = spread;
    second.connect(filter);
    voice.sources.push(second);
    voice.oscillators.push(second);

    if (eff.sub > 0.015) {
      const sub = audioContext.createOscillator();
      sub.type = "square";
      sub.frequency.value = frequency / 2;
      sub.detune.value = bendCents;
      sub.baseDetune = 0;
      const subGain = audioContext.createGain();
      subGain.gain.value = eff.sub * 0.28;
      sub.connect(subGain);
      subGain.connect(filter);
      voice.subGain = subGain;
      voice.sources.push(sub);
      voice.oscillators.push(sub);
    }

    if (eff.noise > 0.04 && noiseBuffer) {
      const noise = audioContext.createBufferSource();
      noise.buffer = noiseBuffer;
      noise.loop = true;
      const noiseGain = audioContext.createGain();
      noiseGain.gain.value = eff.noise * 0.035;
      noise.connect(noiseGain);
      noiseGain.connect(filter);
      voice.noiseGain = noiseGain;
      voice.sources.push(noise);
      voice.sources.push(noiseGain);
    }

    filter.connect(gain);
    gain.connect(options.sequenced ? track.nodes.seq : track.nodes.input);
    for (const source of voice.sources) {
      if (typeof source.start === "function" && !(source instanceof GainNode)) {
        if (source instanceof AudioBufferSourceNode || source instanceof OscillatorNode) {
          source.start(when);
        }
      }
    }

    track.voices.add(voice);
    while (track.voices.size > 24) {
      const oldest = track.voices.values().next().value;
      if (!oldest || oldest === voice) break;
      stopVoice(oldest);
    }
    if (options.duration && options.duration > 0) {
      voice.timer = window.setTimeout(
        () => stopVoice(voice),
        Math.max(24, options.duration * 1000)
      );
    }
    return voice;
  }

  function stopVoice(voice, when, fast = false) {
    if (!voice || voice.stopped) return;
    voice.stopped = true;
    if (voice.timer) window.clearTimeout(voice.timer);
    voice.timer = 0;
    const audioContext = audio.context;
    const current = audioContext ? audioContext.currentTime : 0;
    const at = Math.max(typeof when === "number" ? when : current, current);
    const release = fast ? 0.045 : Math.max(0.03, voice.releaseSec);
    try {
      const gain = voice.gain.gain;
      if (typeof gain.cancelAndHoldAtTime === "function") gain.cancelAndHoldAtTime(at);
      else {
        gain.cancelScheduledValues(at);
        gain.setValueAtTime(gain.value, at);
      }
      gain.exponentialRampToValueAtTime(0.0001, at + release);
      gain.setValueAtTime(0.0001, at + release + 0.02);
    } catch (error) {
      void error;
    }
    for (const source of voice.sources) {
      if (source instanceof GainNode) continue;
      try {
        source.stop(at + release + 0.04);
      } catch (error) {
        void error;
      }
    }
    const track = voice.track;
    track.voices.delete(voice);
    if (voice.manual && track.held.get(voice.note) === voice) track.held.delete(voice.note);
    if (voice.beamToken) removeBeam(voice.note, voice.beamToken);
    if (voice.manual && voice.beamToken && manualTokens.get(voice.note) === voice.beamToken) {
      manualTokens.delete(voice.note);
    }
    const cleanup = () => {
      try {
        voice.gain.disconnect();
        voice.filter.disconnect();
        if (voice.subGain) voice.subGain.disconnect();
        if (voice.noiseGain) voice.noiseGain.disconnect();
        for (const source of voice.sources) source.disconnect();
      } catch (error) {
        void error;
      }
    };
    window.setTimeout(cleanup, (release + 0.15) * 1000);
  }

  function releaseManualVoices() {
    for (const track of tracks) {
      for (const voice of Array.from(track.held.values())) stopVoice(voice);
    }
    for (const [note, token] of Array.from(manualTokens)) {
      removeBeam(note, token);
      manualTokens.delete(note);
    }
  }

  function releaseSequencedVoices() {
    for (const track of tracks) {
      for (const voice of Array.from(track.voices)) {
        if (voice.sequenced) stopVoice(voice, undefined, true);
      }
    }
  }

  function releaseAllVoices() {
    for (const track of tracks) {
      for (const voice of Array.from(track.voices)) stopVoice(voice, undefined, true);
    }
    manualTokens.clear();
    clearBeams();
  }

  function triggerDrum(track, note, velocity, when, destination) {
    const audioContext = audio.context;
    if (!audioContext || !audio.on || !track.nodes) return;
    const now = when === undefined ? audioContext.currentTime : when;
    const p = track.p;
    const gain = audioContext.createGain();
    const level = 0.08 + (velocity / 127) * 0.42;
    if (note < 48) {
      const oscillator = audioContext.createOscillator();
      oscillator.type = "sine";
      const start = 70 + p[23] * 120;
      oscillator.frequency.setValueAtTime(start, now);
      oscillator.frequency.exponentialRampToValueAtTime(42, now + 0.11);
      const decay = 0.06 + p[24] * 0.8;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(level, now + 0.003);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + decay);
      oscillator.connect(gain);
      gain.connect(destination || track.nodes.input);
      oscillator.start(now);
      oscillator.stop(now + decay + 0.08);
    } else if (noiseBuffer) {
      const source = audioContext.createBufferSource();
      source.buffer = noiseBuffer;
      const filter = audioContext.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = 1200 + p[23] * 1800;
      filter.Q.value = 0.5 + p[25] * 4;
      const decay = 0.02 + p[22] * 0.3;
      gain.gain.setValueAtTime(level * 0.6, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + decay + 0.02);
      source.connect(filter);
      filter.connect(gain);
      gain.connect(destination || track.nodes.input);
      source.start(now);
      source.stop(now + decay + 0.08);
    }
  }

  function audioTrackNodes(audioContext, track) {
    const input = audioContext.createGain();
    const seq = audioContext.createGain();
    const trem = audioContext.createGain();
    const shaper = audioContext.createWaveShaper();
    const output = audioContext.createGain();
    const send = audioContext.createGain();
    const lfo = audioContext.createOscillator();
    const lfoDepth = audioContext.createGain();
    shaper.oversample = "2x";
    lfo.type = "sine";
    lfo.frequency.value = 1;
    input.connect(trem);
    trem.connect(shaper);
    shaper.connect(output);
    output.connect(audio.master);
    output.connect(send);
    send.connect(audio.delay);
    seq.connect(input);
    lfo.connect(lfoDepth);
    lfoDepth.connect(trem.gain);
    lfo.start();
    track.nodes = { input, seq, trem, shaper, output, send, lfo, lfoDepth };
  }

  function applyTrackAudio(track) {
    if (!audio.context || !track.nodes) return;
    const audioContext = audio.context;
    const now = audioContext.currentTime;
    const eff = effectiveParams(track);
    const nodes = track.nodes;
    nodes.shaper.curve = makeShaperCurve(eff.drive, eff.crush);
    nodes.trem.gain.setTargetAtTime(1 - eff.trem * 0.45, now, 0.025);
    nodes.lfoDepth.gain.setTargetAtTime(eff.trem * 0.45, now, 0.025);
    nodes.lfo.frequency.setTargetAtTime(0.3 + eff.lfoRate * 7.5, now, 0.025);
    nodes.send.gain.setTargetAtTime(eff.space * 0.24, now, 0.025);
    nodes.output.gain.setTargetAtTime(0.82, now, 0.025);
    nodes.seq.gain.setTargetAtTime(track.muted ? 0 : 1, now, 0.01);
    const bendCents = track.bend * track.p[15] * 1200;
    for (const voice of track.voices) {
      const filter = voice.filter;
      filter.Q.setTargetAtTime(0.5 + eff.res * 16, now, 0.025);
      filter.frequency.cancelScheduledValues(now);
      filter.frequency.setTargetAtTime(70 * Math.pow(2, eff.cut * 7.2), now, 0.035);
      if (voice.subGain) voice.subGain.gain.setTargetAtTime(eff.sub * 0.28, now, 0.025);
      for (const oscillator of voice.oscillators) {
        oscillator.detune.setTargetAtTime(oscillator.baseDetune + bendCents, now, 0.025);
      }
    }
  }

  function getAudioContext() {
    if (audio.context) return audio.context;
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return null;
    const audioContext = new AudioContextClass();
    const compressor = audioContext.createDynamicsCompressor();
    compressor.threshold.value = -20;
    compressor.knee.value = 18;
    compressor.ratio.value = 5;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.22;
    const master = audioContext.createGain();
    master.gain.value = 0.5;
    master.connect(compressor);
    compressor.connect(audioContext.destination);
    const delay = audioContext.createDelay(1.2);
    delay.delayTime.value = 0.34;
    const feedback = audioContext.createGain();
    feedback.gain.value = 0.24;
    const wet = audioContext.createGain();
    wet.gain.value = 0.2;
    delay.connect(feedback);
    feedback.connect(delay);
    delay.connect(wet);
    wet.connect(master);
    noiseBuffer = audioContext.createBuffer(1, audioContext.sampleRate, audioContext.sampleRate);
    const noise = noiseBuffer.getChannelData(0);
    for (let i = 0; i < noise.length; i += 1) noise[i] = Math.random() * 2 - 1;
    audio.context = audioContext;
    audio.master = master;
    audio.delay = delay;
    for (const track of tracks) {
      audioTrackNodes(audioContext, track);
      applyTrackAudio(track);
    }
    return audioContext;
  }

  const audio = {
    context: null,
    master: null,
    delay: null,
    on: false,
  };

  function syncParamUI() {
    const track = tracks[activeTrackIndex];
    for (const control of paramControls) {
      const value = clamp01(track.p[PERF_PARAMS[control.slot]]);
      const raw = Math.round(value * 127);
      control.input.value = String(raw);
      if (control.output) control.output.textContent = String(raw);
      control.input.style.setProperty("--param-pct", `${(value * 100).toFixed(2)}%`);
      paramValues[control.slot] = value;
    }
  }

  function updateTrackControls() {
    for (const button of trackButtons) {
      const index = Number(button.dataset.track);
      const track = tracks[index];
      button.setAttribute("aria-pressed", String(index === activeTrackIndex));
      button.classList.toggle("is-selected", index === activeTrackIndex);
      button.classList.toggle("is-muted", track.muted);
      const notes = button.querySelector("[data-track-notes]");
      const length = button.querySelector("[data-track-len]");
      if (notes) notes.textContent = String(noteCount(track));
      if (length) length.textContent = String(track.length);
      const stateLabel = [
        track.name,
        noteCount(track) + " нот",
        track.length + " шагов",
      ];
      if (index === activeTrackIndex) stateLabel.push("выбрана");
      if (track.muted) stateLabel.push("мьют");
      button.setAttribute("aria-label", stateLabel.join(", "));
    }
    if (trackReadout) trackReadout.textContent = tracks[activeTrackIndex].name;
    if (presetReadout) presetReadout.textContent = "пресет " + tracks[activeTrackIndex].presetName;
  }

  function updateSceneControls() {
    for (const button of sceneButtons) {
      const index = Number(button.dataset.scene);
      button.setAttribute("aria-pressed", String(index === sceneIndex));
      button.classList.toggle("is-active", index === sceneIndex);
    }
    if (sceneReadout) {
      const scene = data.scenes[sceneIndex];
      sceneReadout.textContent = scene ? scene.name : "вручную";
    }
  }

  function allMuted() {
    return tracks.every((track) => track.muted);
  }

  function updateSequenceControls() {
    if (recordButton) {
      recordButton.setAttribute("aria-pressed", String(recAuto));
      recordButton.classList.toggle("is-on", recAuto);
    }
    if (playButton) {
      playButton.setAttribute("aria-pressed", String(seqOn));
      playButton.textContent = seqOn ? "Стоп" : "Старт";
      playButton.classList.toggle("is-on", seqOn);
    }
    if (bpmInput && document.activeElement !== bpmInput) bpmInput.value = String(Math.round(bpm));
    stepDots.forEach((dot, index) => {
      dot.classList.toggle("is-active", clock.active && index === clock.gstep);
    });
    if (!seqStatus) return;
    if (recAuto) {
      seqStatus.textContent =
        "запись · " +
        tracks[activeTrackIndex].name +
        " · " +
        (clock.pos[activeTrackIndex] + 1) +
        "/" +
        tracks[activeTrackIndex].length;
    } else if (!seqOn) {
      seqStatus.textContent = "секвенсор ждёт";
    } else if (!audio.on) {
      seqStatus.textContent = "секвенсор включён · звук выкл";
    } else if (allMuted()) {
      seqStatus.textContent = "все мьюты";
    } else {
      seqStatus.textContent = "такт " + (clock.bar + 1);
    }
  }

  function updateAllControls() {
    syncParamUI();
    updateTrackControls();
    updateSceneControls();
    updateSequenceControls();
  }

  function setPerfValue(slot, normalized, quiet = false) {
    if (!Number.isFinite(normalized)) return;
    const track = tracks[activeTrackIndex];
    track.p[PERF_PARAMS[slot]] = clamp01(normalized);
    syncParamUI();
    applyTrackAudio(track);
    if (!quiet) announce("K" + (slot + 1) + " · " + PERF_NAMES[slot]);
    if (!running) render(state.motion);
  }

  function applyPerfCC(slot, rawValue) {
    if (slot < 0 || slot > 7) return;
    const raw = clamp(Math.round(Number(rawValue) || 0), 0, 127);
    const now = performance.now();
    const previous = knobLast[slot];
    const gap = now - knobAt[slot];
    knobLast[slot] = raw;
    knobAt[slot] = now;
    if (previous < 0 || gap > 1200) return;
    if (slot === 0 && heldPad >= 0) {
      setTrackLength(heldPad, tracks[heldPad].length + raw - previous, true);
      return;
    }
    const delta = clamp((raw - previous) * 0.025, -0.2, 0.2);
    if (!delta) return;
    const track = tracks[activeTrackIndex];
    setPerfValue(slot, track.p[PERF_PARAMS[slot]] + delta);
  }

  function noteCountFor(track) {
    return noteCount(track);
  }

  function setTrackLength(index, length, quiet = false) {
    if (index < 0 || index > 3) return;
    const track = tracks[index];
    const next = clamp(Math.round(Number(length) || 1), 1, 64);
    track.length = next;
    if (clock.pos[index] >= next) clock.pos[index] = next - 1;
    updateTrackControls();
    updateSequenceControls();
    if (!quiet) announce("длина " + next + " шагов");
  }

  function cycleTrackLength(index) {
    const current = tracks[index].length;
    const next = ((Math.floor(current / 16) + 1) * 16) > 64
      ? 16
      : (Math.floor(current / 16) + 1) * 16;
    setTrackLength(index, next);
  }

  function selectTrack(index, quiet = false) {
    if (index < 0 || index > 3) return;
    if (index !== activeTrackIndex) {
      releaseManualVoices();
      activeTrackIndex = index;
      if (index > 0) lastSynthTrack = index;
      syncParamUI();
      applyTrackAudio(tracks[index]);
      if (!running) render(state.motion);
    }
    updateTrackControls();
    if (!quiet) announce("дорожка " + tracks[index].name);
  }

  function selectAllMuteOff() {
    for (const track of tracks) track.muted = false;
    for (const track of tracks) applyTrackAudio(track);
    updateTrackControls();
    updateSequenceControls();
  }

  function toggleTrackMute(index) {
    const track = tracks[index];
    track.muted = !track.muted;
    applyTrackAudio(track);
    updateTrackControls();
    updateSequenceControls();
    announce(track.muted ? "мьют " + track.name : track.name + " звучит");
  }

  function handleTrackPad(index, down, now = performance.now()) {
    if (down) {
      heldPad = index;
      if (!seqOn && !recAuto && now - padTapAt[index] < 350) {
        padTapAt[index] = 0;
        cycleTrackLength(index);
        return;
      }
      padTapAt[index] = now;
      selectTrack(index, true);
      if (!recAuto && seqOn) toggleTrackMute(index);
      else announce("дорожка " + tracks[index].name);
      return;
    }
    heldPad = -1;
  }

  function recordNote(track, note, velocity) {
    if (!recAuto) return;
    let step = clock.pos[track.index];
    const audioContext = audio.context;
    if (clock.active && audioContext) {
      const stepMs = (60 / bpm / 4) * 1000;
      if ((audioContext.currentTime - clock.stepStartedAt) * 1000 > stepMs / 2) {
        step = (step + 1) % track.length;
      }
    }
    const now = performance.now();
    if (now - track.lastRecordAt < 90 && track.lastRecordStep >= 0) {
      step = track.lastRecordStep;
    }
    const cell = track.steps[step];
    let found = false;
    for (const entry of cell.notes) {
      if (entry.note === note) {
        entry.velocity = velocity;
        found = true;
        break;
      }
    }
    if (!found && cell.notes.length < 4) cell.notes.push({ note, velocity });
    track.lastRecordAt = now;
    track.lastRecordStep = step;
    updateTrackControls();
    updateSequenceControls();
  }

  function startManualNote(note, velocity) {
    const bounded = clamp(Math.round(Number(velocity) || 1), 1, 127);
    if (recAuto) recordNote(tracks[activeTrackIndex], note, bounded);
    if (allMuted()) selectAllMuteOff();
    let token = manualTokens.get(note);
    if (!token) {
      token = { note };
      manualTokens.set(note, token);
    }
    addBeam(note, bounded, token);
    updateNoteReadout(note, bounded);
    const track = tracks[activeTrackIndex];
    if (track.index === 0) {
      triggerDrum(track, note, bounded, undefined, track.nodes ? track.nodes.input : undefined);
      return;
    }
    const previous = track.held.get(note);
    if (previous) stopVoice(previous);
    if (track.voicing !== 0) {
      for (const voice of Array.from(track.held.values())) {
        if (voice.note !== note) stopVoice(voice);
      }
    }
    const voice = startSynthVoice(track, note, bounded, {
      manual: true,
      beamToken: token,
    });
    if (voice) track.held.set(note, voice);
  }

  function stopManualNote(note) {
    for (const track of tracks) {
      const voice = track.held.get(note);
      if (voice) stopVoice(voice);
    }
    const token = manualTokens.get(note);
    if (token) removeBeam(note, token);
    manualTokens.delete(note);
  }

  function triggerStepNote(track, entry, when, stepSeconds) {
    if (track.muted) return;
    if (track.index === 0) {
      triggerDrum(track, entry.note, entry.velocity, when, track.nodes.seq);
      return;
    }
    const token = { note: entry.note };
    addBeam(entry.note, entry.velocity, token);
    updateNoteReadout(entry.note, entry.velocity);
    const voice = startSynthVoice(track, entry.note, entry.velocity, {
      when,
      duration: stepSeconds * 0.95,
      sequenced: true,
      beamToken: token,
    });
    if (!voice) removeBeam(entry.note, token);
  }

  function advanceClock(when, stepSeconds) {
    clock.gstep = (clock.gstep + 1) % 16;
    if (clock.gstep === 0) clock.bar += 1;
    for (const track of tracks) {
      clock.pos[track.index] = (clock.pos[track.index] + 1) % track.length;
      if (track.muted) continue;
      const cell = track.steps[clock.pos[track.index]];
      for (const entry of cell.notes) triggerStepNote(track, entry, when, stepSeconds);
    }
    updateSequenceControls();
  }

  function scheduleClock() {
    if (!clock.active || !audio.context) return;
    const stepSeconds = 60 / bpm / 4;
    const now = audio.context.currentTime;
    if (clock.nextAt < now) clock.nextAt = now;
    const when = clock.nextAt;
    advanceClock(when, stepSeconds);
    clock.stepStartedAt = when;
    clock.nextAt = when + stepSeconds;
    const wait = Math.max(5, (clock.nextAt - audio.context.currentTime) * 1000 - 2);
    clock.timer = window.setTimeout(scheduleClock, wait);
  }

  function startClock() {
    if (clock.active || !seqOn || !audio.on || !audio.context) return;
    clock.active = true;
    clock.gstep = 0;
    clock.bar = 0;
    clock.pos = tracks.map((track) => track.length - 1);
    clock.stepStartedAt = audio.context.currentTime - 1000000;
    clock.nextAt = audio.context.currentTime + 0.045;
    scheduleClock();
  }

  function stopClock(runNow = true) {
    if (clock.timer) window.clearTimeout(clock.timer);
    clock.timer = 0;
    clock.active = false;
    releaseSequencedVoices();
    if (runNow) {
      clock.gstep = 0;
      clock.bar = 0;
      clock.pos = tracks.map((track) => track.length - 1);
      updateSequenceControls();
    }
  }

  function setBpm(value) {
    const next = clamp(Math.round(Number(value) || 88), 20, 400);
    bpm = next;
    if (bpmInput && document.activeElement !== bpmInput) bpmInput.value = String(next);
    updateSequenceControls();
  }

  function loadPreset(trackIndex, name) {
    const found = data.presets[name];
    const track = tracks[trackIndex];
    if (!found || !track) return false;
    releaseTrackVoices(track);
    track.p = Float32Array.from(found.p);
    track.voicing = found.v;
    track.presetName = name;
    applyTrackAudio(track);
    if (trackIndex === activeTrackIndex) {
      syncParamUI();
      if (!running) render(state.motion);
    }
    updateAllControls();
    return true;
  }

  function releaseTrackVoices(track) {
    for (const voice of Array.from(track.voices)) stopVoice(voice);
    for (const [note, token] of Array.from(manualTokens)) {
      if (tracks[activeTrackIndex] === track && token === manualTokens.get(note)) {
        removeBeam(note, token);
        manualTokens.delete(note);
      }
    }
  }

  function applyScene(index) {
    const scene = data.scenes[index];
    if (!scene) return;
    const wasOn = seqOn;
    seqOn = true;
    const target = activeTrackIndex === 0 ? lastSynthTrack : activeTrackIndex;
    loadPreset(target, scene.preset);
    bpm = clamp(Number(scene.bpm) || 88, 20, 400);
    for (const track of tracks) {
      track.muted = Boolean(Number(scene.mute) & (1 << track.index));
      applyTrackAudio(track);
    }
    sceneIndex = index;
    visualLook = Number(scene.look) || 0;
    updateAllControls();
    if (!wasOn) startClock();
    if (!running) render(state.motion);
    announce("сцена " + scene.name);
  }

  function startRecord() {
    recAuto = true;
    seqOn = true;
    updateSequenceControls();
    startClock();
    announce("запись");
  }

  function stopRecord() {
    recAuto = false;
    updateSequenceControls();
    announce("запись остановлена");
  }

  function toggleRecord() {
    if (recAuto) stopRecord();
    else startRecord();
  }

  function togglePlay() {
    if (seqOn) {
      seqOn = false;
      stopClock();
      updateSequenceControls();
      announce("стоп");
      return;
    }
    seqOn = true;
    startClock();
    updateSequenceControls();
    announce("старт");
  }

  function clearActiveTrack() {
    const track = tracks[activeTrackIndex];
    for (const step of track.steps) step.notes.length = 0;
    updateTrackControls();
    updateSequenceControls();
    announce("очистка · " + track.name);
  }

  function nextPreset() {
    if (!PRESET_NAMES.length) return;
    presetIndex = (presetIndex + 1) % PRESET_NAMES.length;
    const name = PRESET_NAMES[presetIndex];
    const target = activeTrackIndex === 0 ? lastSynthTrack : activeTrackIndex;
    if (loadPreset(target, name)) announce("пресет " + name);
  }

  function handleActionPad(action, down) {
    if (!down) return;
    if (action === 0) toggleRecord();
    else if (action === 1) clearActiveTrack();
    else if (action === 2) togglePlay();
    else if (action === 3) nextPreset();
  }

  function setAudioEnabled(enabled) {
    if (!audioButton) return;
    if (enabled) {
      const audioContext = getAudioContext();
      if (!audioContext) {
        audioButton.disabled = true;
        audioButton.textContent = "Звук недоступен";
        return;
      }
      audio.on = true;
      for (const track of tracks) applyTrackAudio(track);
      if (audioContext.state === "suspended") void audioContext.resume();
      audioButton.setAttribute("aria-pressed", "true");
      audioButton.textContent = "Выключить звук";
      if (seqOn) startClock();
      updateSequenceControls();
      return;
    }
    audio.on = false;
    stopClock(false);
    releaseAllVoices();
    if (audio.context && audio.context.state === "running") void audio.context.suspend();
    audioButton.setAttribute("aria-pressed", "false");
    audioButton.textContent = "Включить звук";
    updateSequenceControls();
  }

  if (audioButton) {
    if (!(window.AudioContext || window.webkitAudioContext)) {
      audioButton.disabled = true;
      audioButton.textContent = "Звук недоступен";
    } else {
      audioButton.addEventListener("click", () => setAudioEnabled(!audio.on));
    }
  }

  for (const control of paramControls) {
    control.input.addEventListener("input", () => {
      setPerfValue(control.slot, Number(control.input.value) / 127);
    });
  }

  for (const button of trackButtons) {
    const index = Number(button.dataset.track);
    button.addEventListener("pointerdown", (event) => {
      if (event.button !== undefined && event.button !== 0) return;
      event.preventDefault();
      try {
        button.setPointerCapture(event.pointerId);
      } catch (error) {
        void error;
      }
      handleTrackPad(index, true);
    });
    const release = () => handleTrackPad(index, false);
    button.addEventListener("pointerup", release);
    button.addEventListener("pointercancel", release);
    button.addEventListener("lostpointercapture", release);
    button.addEventListener("click", (event) => {
      if (event.detail !== 0) return;
      handleTrackPad(index, true);
      window.setTimeout(() => handleTrackPad(index, false), 140);
    });
  }

  for (const button of sceneButtons) {
    button.addEventListener("click", () => applyScene(Number(button.dataset.scene)));
  }

  if (recordButton) recordButton.addEventListener("click", () => toggleRecord());
  if (clearButton) clearButton.addEventListener("click", clearActiveTrack);
  if (playButton) playButton.addEventListener("click", togglePlay);
  if (nextPresetButton) nextPresetButton.addEventListener("click", nextPreset);
  if (bpmInput) {
    bpmInput.addEventListener("input", () => setBpm(bpmInput.value));
    bpmInput.addEventListener("change", () => setBpm(bpmInput.value));
  }

  for (const button of noteButtons) {
    const note = Number(button.dataset.note);
    if (!Number.isFinite(note)) continue;
    button.addEventListener("pointerdown", (event) => {
      if (event.button !== undefined && event.button !== 0) return;
      event.preventDefault();
      try {
        button.setPointerCapture(event.pointerId);
      } catch (error) {
        void error;
      }
      startManualNote(note, 90);
    });
    const release = () => stopManualNote(note);
    button.addEventListener("pointerup", release);
    button.addEventListener("pointercancel", release);
    button.addEventListener("lostpointercapture", release);
    button.addEventListener("click", (event) => {
      if (event.detail !== 0) return;
      startManualNote(note, 90);
      window.setTimeout(() => stopManualNote(note), 220);
    });
  }

  let midiAccess = null;
  let attachedInputs = [];
  const chipLabels = {
    idle: "MIDI · выкл",
    requesting: "MIDI · запрос",
    connected: "MIDI · вкл",
    empty: "MIDI · пусто",
    error: "MIDI · ошибка",
    unsupported: "MIDI · нет API",
  };

  function setMidiState(stateName, message) {
    if (statusElement) {
      statusElement.dataset.state = stateName;
      statusElement.textContent = message;
    }
    if (chipElement) {
      chipElement.dataset.state = stateName;
      chipElement.textContent = chipLabels[stateName] || chipLabels.idle;
    }
  }

  function handleControlChange(cc, value) {
    if (cc === 120 || cc === 123) {
      releaseAllVoices();
      return;
    }
    if (cc >= 16 && cc <= 23) {
      applyScene(cc - 16);
      return;
    }
    if (cc >= 1 && cc <= 8) {
      applyPerfCC(cc - 1, value);
      return;
    }
    if (cc >= 70 && cc <= 77) {
      applyPerfCC(cc - 70, value);
    }
  }

  function onMidiMessage(event) {
    const message = event.data;
    if (!message || message.length < 2) return;
    const kind = message[0] & 0xf0;
    const channel = (message[0] & 0x0f) + 1;
    if (kind === 0x90 && message.length >= 3) {
      const velocity = message[2];
      if (velocity === 0) {
        if (channel === 10 && message[1] >= 36 && message[1] <= 39) {
          heldPad = -1;
          return;
        }
        stopManualNote(message[1]);
        return;
      }
      if (channel === 10 && message[1] >= 36 && message[1] <= 39) {
        handleTrackPad(message[1] - 36, true);
        return;
      }
      if (channel === 10 && message[1] >= 40 && message[1] <= 43) {
        handleActionPad(message[1] - 40, true);
        return;
      }
      startManualNote(message[1], velocity);
      return;
    }
    if (kind === 0x80) {
      if (channel === 10 && message[1] >= 36 && message[1] <= 39) {
        heldPad = -1;
        return;
      }
      stopManualNote(message[1]);
      return;
    }
    if (kind === 0xb0 && message.length >= 3) {
      handleControlChange(message[1], message[2]);
      return;
    }
    if (kind === 0xc0) {
      if (message[1] < data.scenes.length) applyScene(message[1]);
      return;
    }
    if (kind === 0xe0 && message.length >= 3) {
      const raw = message[1] | (message[2] << 7);
      const track = tracks[activeTrackIndex];
      track.bend = clamp((raw - 8192) / 8192, -1, 1);
      applyTrackAudio(track);
    }
  }

  function attachInputs() {
    for (const input of attachedInputs) input.removeEventListener("midimessage", onMidiMessage);
    attachedInputs = [];
    if (!midiAccess) return;
    const inputs = Array.from(midiAccess.inputs.values()).filter(
      (input) => input.state !== "disconnected"
    );
    for (const input of inputs) {
      input.addEventListener("midimessage", onMidiMessage);
      attachedInputs.push(input);
    }
    releaseAllVoices();
    if (!inputs.length) {
      setMidiState(
        "empty",
        "Доступ к MIDI есть. Устройства не найдены. Подключи MPK mini по USB и нажми «Проверить снова»."
      );
      if (connectButton) connectButton.textContent = "Проверить снова";
      return;
    }
    const names = inputs.map((input) => input.name || "MIDI-устройство").join(", ");
    setMidiState(
      "connected",
      "Подключено: " + names + ". Пэды 1–4 выбирают дорожки, 5–8 ведут запись. K1–K8 меняют звук."
    );
    if (connectButton) connectButton.textContent = "Обновить MIDI";
  }

  async function connectMidi() {
    if (typeof navigator.requestMIDIAccess !== "function" || !window.isSecureContext) {
      setMidiState(
        "unsupported",
        "Web MIDI недоступен. Открой страницу в Chrome или Edge по HTTPS и попробуй снова."
      );
      return;
    }
    if (midiAccess) {
      attachInputs();
      return;
    }
    setMidiState("requesting", "Запрашиваю MIDI-доступ…");
    if (connectButton) connectButton.disabled = true;
    try {
      midiAccess = await navigator.requestMIDIAccess({ sysex: false });
      midiAccess.onstatechange = attachInputs;
      attachInputs();
    } catch (error) {
      midiAccess = null;
      const denied =
        error && (error.name === "NotAllowedError" || error.name === "SecurityError");
      setMidiState(
        "error",
        denied
          ? "Доступ к MIDI не выдан. Разреши MIDI для сайта и нажми кнопку ещё раз."
          : "Web MIDI не запустился. Открой страницу в Chrome или Edge и попробуй ещё раз."
      );
      if (connectButton) connectButton.textContent = "Подключить MPK mini";
    } finally {
      if (connectButton) connectButton.disabled = false;
    }
  }

  if (connectButton) connectButton.addEventListener("click", connectMidi);

  if (typeof navigator.requestMIDIAccess !== "function" || !window.isSecureContext) {
    setMidiState(
      "unsupported",
      "Web MIDI недоступен. Открой страницу в Chrome или Edge по HTTPS и попробуй снова."
    );
  }

  window.addEventListener("pagehide", releaseAllVoices);

  if ("IntersectionObserver" in window) {
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        inView = Boolean(entry && entry.isIntersecting);
        if (inView && !document.hidden) start();
        else stop();
      },
      { threshold: 0.04 }
    );
    observer.observe(canvas);
  }

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stop();
    else if (inView) start();
  });

  window.lumenMidiDemo = Object.freeze({
    snapshot() {
      return {
        activeTrack: activeTrackIndex,
        scene: sceneIndex,
        bpm,
        seqOn,
        recAuto,
        audioOn: audio.on,
        contextState: audio.context ? audio.context.state : "none",
        step: clock.gstep,
        bar: clock.bar,
        voiceCount: tracks.reduce((sum, track) => sum + track.voices.size, 0),
        tracks: tracks.map((track) => ({
          name: track.name,
          preset: track.presetName,
          length: track.length,
          notes: noteCountFor(track),
          muted: track.muted,
          perf: PERF_PARAMS.map((param) => Math.round(track.p[param] * 127)),
          held: track.held.size,
        })),
      };
    },
  });

  updateAllControls();
  render(0);
  if (!reducedMotion && !document.hidden) start();
})();
