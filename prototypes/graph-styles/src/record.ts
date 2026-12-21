// "Record 8 s" (F6): the canvas's own stream, during the same scripted orbit the bench uses, saved as .webm.
// A separate run from the bench, so recording never skews its numbers (P3).
import type { Api } from "./main";

export async function record(api: Api, status: HTMLElement) {
  const a = api.adapter();
  if (!a || typeof MediaRecorder === "undefined") return void (status.textContent = "Recording isn't available here");
  const type = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"].find((t) => MediaRecorder.isTypeSupported(t));
  const stream = a.canvas().captureStream(60);
  const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 1_800_000 });
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const done = new Promise((r) => (rec.onstop = r));
  api.stayAwake(true);
  const t0 = performance.now();
  api.onFrame((now) => a.orbit(((now - t0) / 8000) % 1));
  rec.start(500);
  status.textContent = "Recording 8 s…";
  await new Promise((r) => setTimeout(r, 8000));
  rec.stop();
  await done;
  api.onFrame(null);
  api.stayAwake(false);
  const cur = api.current();
  const link = Object.assign(document.createElement("a"), {
    href: URL.createObjectURL(new Blob(chunks, { type: "video/webm" })),
    download: `${cur.style}-${cur.size}-${cur.quality}-${cur.mode}.webm`,
  });
  link.click();
  status.textContent = `Saved ${link.download}`;
}
