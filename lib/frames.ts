// Browser-only helpers: read frames from a video file so Claude can "see" it (Claude does not take raw video).

function toBlob(canvas: HTMLCanvasElement, quality = 0.85) {
  return new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("Could not encode frame"))), "image/jpeg", quality));
}

function draw(src: CanvasImageSource, w: number, h: number, max: number) {
  const s = Math.min(1, max / Math.max(w, h));
  const c = document.createElement("canvas");
  c.width = Math.round(w * s);
  c.height = Math.round(h * s);
  c.getContext("2d")!.drawImage(src, 0, 0, c.width, c.height);
  return c;
}

export async function videoFrames(file: File, points = [0.15, 0.5, 0.85]) {
  const url = URL.createObjectURL(file);
  const v = document.createElement("video");
  v.muted = true; v.playsInline = true; v.preload = "auto"; v.src = url;
  try {
    await new Promise<void>((res, rej) => {
      v.onloadeddata = () => res();
      v.onerror = () => rej(new Error("This browser can't decode the video (try MP4/H.264)."));
      setTimeout(() => rej(new Error("Timed out reading the video.")), 20000);
    });
    const duration = v.duration || 0, width = v.videoWidth, height = v.videoHeight;
    const frames: Blob[] = [];
    for (const p of points) {
      v.currentTime = Math.max(0.05, duration * p);
      await new Promise<void>((res) => { v.onseeked = () => res(); });
      frames.push(await toBlob(draw(v, width, height, 1024)));
    }
    v.currentTime = Math.min(duration * 0.15, 1);
    await new Promise<void>((res) => { v.onseeked = () => res(); });
    const thumb = await toBlob(draw(v, width, height, 540), 0.8);
    return { frames, thumb, duration, width, height };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function imageThumb(file: File) {
  const bmp = await createImageBitmap(file);
  const thumb = await toBlob(draw(bmp, bmp.width, bmp.height, 540), 0.8);
  return { thumb, width: bmp.width, height: bmp.height };
}

/**
 * Frames every `step` seconds (at most `max`) from a video URL, for planning edits against a timeline.
 * The URL must allow cross-origin reads (Supabase signed URLs do).
 */
export async function timelineFrames(url: string, step = 1, max = 16, size = 768) {
  const v = document.createElement("video");
  v.crossOrigin = "anonymous"; v.muted = true; v.playsInline = true; v.preload = "auto"; v.src = url;
  await new Promise<void>((res, rej) => {
    v.onloadeddata = () => res();
    v.onerror = () => rej(new Error("This browser can't read the video for its timeline."));
    setTimeout(() => rej(new Error("Timed out reading the video.")), 30000);
  });
  const duration = v.duration || 0;
  const count = Math.min(max, Math.max(2, Math.floor(duration / step) + 1));
  const times = Array.from({ length: count }, (_, i) => Math.min(duration - 0.05, (i * (duration - 0.1)) / (count - 1) + 0.05));
  const out: { t: number; blob: Blob }[] = [];
  for (const t of times) {
    v.currentTime = t;
    await new Promise<void>((res) => { v.onseeked = () => res(); });
    out.push({ t: +t.toFixed(2), blob: await toBlob(draw(v, v.videoWidth, v.videoHeight, size), 0.82) });
  }
  return { duration, frames: out };
}
