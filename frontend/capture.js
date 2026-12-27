export function capture(
  socket,
  source,
  language,
  canvas,
  onWords,
  status,
  error,
  voice = () => {},
) {
  let stream,
    ctx,
    frame,
    rec,
    closed = false,
    ready = false,
    retries = 0,
    lastError = "",
    timer,
    watchdog;
  const browser = source === "Browser mic";
  function stop() {
    if (closed) return;
    closed = true;
    clearTimeout(watchdog);
    if (rec) {
      rec.onend =
        rec.onresult =
        rec.onerror =
        rec.onstart =
        rec.onspeechstart =
        rec.onspeechend =
          null;
    }
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    try {
      rec?.abort();
    } catch {}
    stream?.getTracks().forEach((t) => t.stop());
    ctx?.close();
    for (const [k, f] of Object.entries(events)) socket.off(k, f);
    if (!browser && socket.connected) socket.emit("stop");
  }
  function fail(message) {
    if (!closed) {
      stop();
      error(message);
    }
  }
  function begin() {
    if (closed) return;
    if (browser) {
      try {
        clearTimeout(watchdog);
        watchdog = setTimeout(
          () => fail("Speech engine did not start. Try Chrome or Whisper."),
          10000,
        );
        rec.start();
      } catch {
        clearTimeout(watchdog);
        retry();
      }
    } else if (socket.connected)
      socket.emit(
        "listen",
        language,
        source.startsWith("Whisper") ? "whisper" : "deepgram",
      );
    else retry();
  }
  function retry() {
    if (closed) return;
    ready = false;
    clearTimeout(timer);
    if (++retries > 5)
      return fail(
        "Speech disconnected. Check provider, language and network or try Browser mic.",
      );
    status(lastError ? "Reconnecting · " + lastError : "Reconnecting");
    timer = setTimeout(begin, 400 * 2 ** retries);
  }
  const events = {
    ready: () => {
      ready = true;
      status("Listening");
    },
    words: (m) => {
      retries = 0;
      onWords(m);
    },
    retry,
    disconnect: retry,
    speechError: fail,
  };
  async function start() {
    status("Requesting audio permission");
    const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (browser && !Speech)
      return fail(
        "Browser speech recognition unavailable. Use Chrome or local Whisper.",
      );
    if (!navigator.mediaDevices)
      return fail("Audio requires localhost or HTTPS.");
    stream = source.includes("Tab")
      ? await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: true,
        })
      : await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true },
        });
    if (closed) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    if (
      !stream
        .getAudioTracks()
        .some((track) => track.readyState === "live" && track.enabled)
    )
      return fail(
        "No audio shared. Choose a tab with Share audio checked or use a microphone.",
      );
    stream
      .getTracks()
      .forEach((t) => (t.onended = () => fail("Audio sharing ended.")));
    status("Connecting");
    ctx = new AudioContext(browser ? {} : { sampleRate: 16000 });
    await ctx.resume();
    if (closed) return;
    const input = ctx.createMediaStreamSource(stream),
      meter = ctx.createAnalyser(),
      pen = canvas.getContext("2d");
    input.connect(meter);
    meter.fftSize = 256;
    const values = new Uint8Array(128);
    let lastPulse = 0,
      noise = 0.008;
    const samples = new Float32Array(meter.fftSize);
    function draw() {
      if (closed) return;
      const now = performance.now();
      if (now - lastPulse >= 80) {
        lastPulse = now;
        meter.getFloatTimeDomainData(samples);
        const level = Math.sqrt(
          samples.reduce((sum, n) => sum + n * n, 0) / samples.length,
        );
        if (level > Math.max(0.025, noise * 3)) voice(true);
        noise = 0.96 * noise + 0.04 * level;
      }
      meter.getByteFrequencyData(values);
      pen.clearRect(0, 0, 240, 44);
      pen.fillStyle = "#5975ff";
      for (let i = 0; i < 60; i++) {
        const h = 2 + values[i] / 7;
        pen.fillRect(i * 4, 22 - h / 2, 2, h);
      }
      frame = requestAnimationFrame(draw);
    }
    draw();
    if (browser) {
      rec = new Speech();
      rec.lang = language + "-IN";
      rec.interimResults = true;
      rec.continuous = true;
      rec.onstart = () => {
        if (closed) return;
        clearTimeout(watchdog);
        status("Listening");
      };
      rec.onspeechstart = () => {
        if (closed) return;
        voice(true);
        status("Speech detected");
        clearTimeout(watchdog);
        watchdog = setTimeout(() => {
          if (!closed)
            status("No words recognized · check microphone or speech service");
        }, 7000);
      };
      rec.onspeechend = () => {
        if (!closed) voice();
      };
      rec.onresult = (e) => {
        if (closed) return;
        clearTimeout(watchdog);
        lastError = "";
        retries = 0;
        let partial = "";
        for (let i = 0; i < e.results.length; i++) {
          let r = e.results[i];
          if (r.isFinal && i < e.resultIndex) continue;
          if (r.isFinal) onWords({ text: r[0].transcript, final: true });
          else partial += r[0].transcript;
        }
        if (partial) onWords({ text: partial });
      };
      rec.onerror = (e) => {
        if (closed) return;
        lastError =
          e.error === "network"
            ? "Browser speech service unreachable"
            : e.error === "no-speech"
              ? "No speech recognized"
              : "";
        if (lastError) status(lastError);
        if (!["no-speech", "network", "aborted"].includes(e.error))
          fail("Speech error • " + e.error);
      };
      rec.onend = () => {
        clearTimeout(watchdog);
        retry();
      };
    } else {
      await ctx.audioWorklet.addModule("/pcm.js");
      if (closed) return;
      const processor = new AudioWorkletNode(ctx, "pcm");
      processor.port.onmessage = (e) => {
        if (ready && socket.connected && !closed)
          socket.volatile.emit("pcm", e.data.buffer);
      };
      input.connect(processor);
      processor.connect(ctx.destination);
      for (const [k, f] of Object.entries(events)) socket.on(k, f);
    }
    begin();
  }
  Promise.resolve()
    .then(() => {
      if (!closed) return start();
    })
    .catch((e) =>
      fail(
        e.name === "NotAllowedError"
          ? "Permission denied. Allow audio access to listen."
          : "Capture unavailable. Use HTTPS and try a supported microphone or browser tab.",
      ),
    );
  return stop;
}
