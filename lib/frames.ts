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
