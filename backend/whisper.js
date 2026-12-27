import { loopback } from "./providers.js";

// The browser worklet sends signed mono PCM at 16 kHz.
export function wav(pcm) {
  const b = Buffer.alloc(44);
  b.write("RIFF");
  b.writeUInt32LE(36 + pcm.length, 4);
  b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(16000, 24);
  b.writeUInt32LE(32000, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write("data", 36);
  b.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([b, pcm]);
}
export function whisper(socket, language) {
  let frames = [],
    quiet = 0,
    started = false,
    busy = false;
  const stop = new AbortController();
  async function infer(pcm) {
    busy = true;
    try {
      const form = new FormData();
      form.append(
        "file",
        new Blob([wav(pcm)], { type: "audio/wav" }),
        "speech.wav",
      );
      form.append("language", language);
      form.append("response_format", "json");
      const response = await fetch(
        loopback(process.env.WHISPER_URL) + "/inference",
        {
          method: "POST",
          body: form,
          redirect: "error",
          signal: AbortSignal.any([stop.signal, AbortSignal.timeout(20000)]),
        },
      );
      if (!response.ok) throw Error();
      const { text } = await response.json();
      if (!stop.signal.aborted && text?.trim())
        socket.emit("words", { text: text.trim(), final: true });
    } catch {
      if (!stop.signal.aborted)
        socket.emit(
          "speechError",
          "Local whisper.cpp unavailable. Start whisper-server or use Browser mic.",
        );
    } finally {
      busy = false;
    }
  }
  return {
    close() {
      stop.abort();
      frames = [];
    },
    push(chunk) {
      if (stop.signal.aborted || chunk.length !== 3200) return;
      let energy = 0;
      for (let i = 0; i < chunk.length; i += 2)
        energy += chunk.readInt16LE(i) ** 2;
      const voice = energy / 1600 > 250 ** 2;
      frames.push(chunk);
      if (voice) {
        started = true;
        quiet = 0;
      } else quiet++;
      if (!started && frames.length > 3) frames.shift();
      if (started && (quiet >= 6 || frames.length >= 120) && !busy) {
        const pcm = Buffer.concat(frames);
        frames = [];
        started = false;
        quiet = 0;
        void infer(pcm);
      }
      if (frames.length > 150) {
        stop.abort();
        socket.emit(
          "speechError",
          "Local transcription is too slow. Try a smaller model.",
        );
      }
    },
  };
}
