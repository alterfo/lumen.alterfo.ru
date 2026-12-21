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
  const paramControls = new Map();
  document.querySelectorAll("#demo-params input[data-cc]").forEach((input) => {
    const cc = Number(input.dataset.cc);
    if (!Number.isFinite(cc) || cc < 70 || cc > 77) return;
    paramControls.set(cc - 70, {
      input,
      output: document.getElementById(input.id + "-out"),
    });
  });

  const statusElement = document.getElementById("midi-status");
  const chipElement = document.getElementById("midi-chip");
  const connectButton = document.getElementById("midi-connect");
  const audioButton = document.getElementById("audio-toggle");
  const noteReadout = document.getElementById("note-readout");
  const velocityReadout = document.getElementById("velocity-readout");
  const beamReadout = document.getElementById("beam-readout");
  const noteButtons = Array.from(document.querySelectorAll(".note-key"));
  const activeBeams = new Map();

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const bands = new Float32Array(8);
  const state = { motion: 0 };
  let running = false;
  let raf = 0;
  let lastFrame = 0;
  let inView = true;

  function setParameter(index, rawValue) {
    const value = Math.max(0, Math.min(127, Math.round(Number(rawValue) || 0)));
    const control = paramControls.get(index);
    paramValues[index] = value / 127;
    if (!control) return;
    control.input.value = String(value);
    if (control.output) control.output.textContent = String(value);
    control.input.style.setProperty("--param-pct", `${((value / 127) * 100).toFixed(2)}%`);
  }

  for (const [index, control] of paramControls) {
    setParameter(index, Number(control.input.value));
    control.input.addEventListener("input", () => {
      setParameter(index, Number(control.input.value));
      if (!running) render(state.motion);
    });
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

  function render(time) {
    const energy = updateBands(time);
    const phase = time * 0.65;
    const localTime = time * 0.55;
    const brightness = paramValues[0];
    const warp = 0.45 + paramValues[1] * 1.35;
    const radialFrequency = 11 + paramValues[2] * 14;
    const detailFrequency = 20 + paramValues[3] * 30;
    const detailWeight = 0.08 + paramValues[3] * 0.13;
    const hueShift = (paramValues[4] - 0.5) * 0.55;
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
    state.motion += elapsed * (paramValues[6] * 1.8);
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

  function noteName(note) {
    const names = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
    return names[((note % 12) + 12) % 12] + (Math.floor(note / 12) - 1);
  }

  function updateBeamReadout() {
    if (!beamReadout) return;
    let count = 0;
    for (const beam of activeBeams.values()) if (beam.target === 1) count += 1;
    beamReadout.textContent = String(count);
  }

  function updateNoteReadout(note, velocity) {
    if (noteReadout) noteReadout.textContent = noteName(note);
    if (velocityReadout) velocityReadout.textContent = String(velocity);
  }

  function setNoteButtonState(note, active) {
    for (const button of noteButtons) {
      if (Number(button.dataset.note) === note) button.classList.toggle("is-active", active);
    }
  }

  function handleNoteOn(note, velocity) {
    if (!Number.isFinite(note) || note < 0 || note > 127) return;
    const boundedVelocity = Math.max(1, Math.min(127, Math.round(Number(velocity) || 1)));
    let beam = activeBeams.get(note);
    if (!beam) {
      beam = { level: 0, target: 1, velocity: boundedVelocity / 127 };
      activeBeams.set(note, beam);
    } else {
      beam.target = 1;
      beam.velocity = boundedVelocity / 127;
    }
    if (reducedMotion) beam.level = 1;
    setNoteButtonState(note, true);
    updateNoteReadout(note, boundedVelocity);
    updateBeamReadout();
    startVoice(note, boundedVelocity / 127);
    if (!running) render(state.motion);
  }

  function handleNoteOff(note) {
    if (!Number.isFinite(note)) return;
    const beam = activeBeams.get(note);
    if (beam) {
      if (reducedMotion) activeBeams.delete(note);
      else beam.target = 0;
    }
    setNoteButtonState(note, false);
    stopVoice(note);
    updateBeamReadout();
    if (!running) render(state.motion);
  }

  function releaseAllNotes() {
    for (const note of Array.from(activeBeams.keys())) {
      if (reducedMotion) activeBeams.delete(note);
      else activeBeams.get(note).target = 0;
    }
    for (const note of Array.from(audio.voices.keys())) stopVoice(note);
    for (const button of noteButtons) button.classList.remove("is-active");
    updateBeamReadout();
    if (!running) render(state.motion);
  }

  const audio = {
    context: null,
    master: null,
    on: false,
    voices: new Map(),
  };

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
    audio.context = audioContext;
    audio.master = master;
    return audioContext;
  }

  function startVoice(note, velocity) {
    if (!audio.on || !audio.context || !audio.master) return;
    if (audio.context.state === "suspended") void audio.context.resume();
    stopVoice(note);
    if (audio.voices.size >= 8) {
      const oldest = audio.voices.keys().next().value;
      stopVoice(oldest);
    }
    const now = audio.context.currentTime;
    const frequency = 440 * Math.pow(2, (note - 69) / 12);
    const level = 0.08 + velocity * 0.24;
    const filter = audio.context.createBiquadFilter();
    filter.type = "lowpass";
    filter.Q.value = 2.5;
    filter.frequency.setValueAtTime(420 + velocity * 900, now);
    filter.frequency.exponentialRampToValueAtTime(1300 + velocity * 2400, now + 0.025);
    filter.frequency.exponentialRampToValueAtTime(900 + velocity * 900, now + 0.55);
    const gain = audio.context.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(level, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(level * 0.6, now + 0.28);
    const oscillators = [];
    const mainOscillator = audio.context.createOscillator();
    mainOscillator.type = "sawtooth";
    mainOscillator.frequency.value = frequency;
    mainOscillator.detune.value = -5;
    mainOscillator.connect(filter);
    oscillators.push(mainOscillator);
    const secondOscillator = audio.context.createOscillator();
    secondOscillator.type = "sawtooth";
    secondOscillator.frequency.value = frequency;
    secondOscillator.detune.value = 7;
    secondOscillator.connect(filter);
    oscillators.push(secondOscillator);
    const subOscillator = audio.context.createOscillator();
    subOscillator.type = "square";
    subOscillator.frequency.value = frequency / 2;
    const subGain = audio.context.createGain();
    subGain.gain.value = 0.18;
    subOscillator.connect(subGain);
    subGain.connect(filter);
    oscillators.push(subOscillator);
    filter.connect(gain);
    gain.connect(audio.master);
    for (const oscillator of oscillators) oscillator.start(now);
    audio.voices.set(note, { gain, filter, oscillators, subGain });
  }

  function stopVoice(note) {
    const voice = audio.voices.get(note);
    if (!voice || !audio.context) return;
    audio.voices.delete(note);
    const now = audio.context.currentTime;
    voice.gain.gain.cancelScheduledValues(now);
    voice.gain.gain.setTargetAtTime(0, now, 0.06);
    for (const oscillator of voice.oscillators) {
      try {
        oscillator.stop(now + 0.45);
      } catch (error) {
        void error;
      }
    }
    window.setTimeout(() => {
      try {
        voice.gain.disconnect();
        voice.filter.disconnect();
        voice.subGain.disconnect();
      } catch (error) {
        void error;
      }
    }, 700);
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
      if (audioContext.state === "suspended") void audioContext.resume();
      audioButton.setAttribute("aria-pressed", "true");
      audioButton.textContent = "Выключить звук";
      return;
    }
    audio.on = false;
    for (const note of Array.from(audio.voices.keys())) stopVoice(note);
    if (audio.context && audio.context.state === "running") void audio.context.suspend();
    audioButton.setAttribute("aria-pressed", "false");
    audioButton.textContent = "Включить звук";
  }

  if (audioButton) {
    if (!(window.AudioContext || window.webkitAudioContext)) {
      audioButton.disabled = true;
      audioButton.textContent = "Звук недоступен";
    } else {
      audioButton.addEventListener("click", () => setAudioEnabled(!audio.on));
    }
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

  function onMidiMessage(event) {
    const data = event.data;
    if (!data || data.length < 2) return;
    const kind = data[0] & 0xf0;
    if (kind === 0x90 && data.length >= 3) {
      if (data[2] > 0) handleNoteOn(data[1], data[2]);
      else handleNoteOff(data[1]);
      return;
    }
    if (kind === 0x80) {
      handleNoteOff(data[1]);
      return;
    }
    if (kind === 0xb0 && data.length >= 3) {
      if (data[1] >= 70 && data[1] <= 77) {
        setParameter(data[1] - 70, data[2]);
        if (!running) render(state.motion);
      }
      if (data[1] === 120 || data[1] === 123) releaseAllNotes();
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
    releaseAllNotes();
    if (!inputs.length) {
      setMidiState(
        "empty",
        "Доступ к MIDI есть. Устройства не найдены. Подключи MPK mini по USB и нажми «Проверить снова»."
      );
      if (connectButton) connectButton.textContent = "Проверить снова";
      return;
    }
    const names = inputs.map((input) => input.name || "MIDI-устройство").join(", ");
    setMidiState("connected", "Подключено: " + names + ". Играй на клавишах и крути K1–K8.");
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
      handleNoteOn(note, 90);
    });
    const release = () => handleNoteOff(note);
    button.addEventListener("pointerup", release);
    button.addEventListener("pointercancel", release);
    button.addEventListener("lostpointercapture", release);
    button.addEventListener("click", (event) => {
      if (event.detail !== 0) return;
      handleNoteOn(note, 90);
      window.setTimeout(release, 220);
    });
  }

  window.addEventListener("pagehide", releaseAllNotes);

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

  render(0);
  if (!reducedMotion && !document.hidden) start();
})();
