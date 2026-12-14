"use client";

// Pro Serv plans go straight from the browser to the upload link the server got for each file (no size problem up to
// 300 MB, and nothing passes through AMBIT's server). Then the server records them on the order.

export type UploadLink = { name: string; path: string; uploadUrl: string; method: string; headers: Record<string, string> };

function put(link: UploadLink, file: File, onBytes: (n: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open(link.method || "PUT", link.uploadUrl);
    const headers = { "Content-Type": file.type || "application/octet-stream", ...(link.headers ?? {}) };
    for (const [k, v] of Object.entries(headers)) x.setRequestHeader(k, v);
    x.upload.onprogress = (e) => onBytes(e.loaded);
    x.onload = () => (x.status >= 200 && x.status < 300 ? resolve() : reject(new Error(`${file.name} didn't upload (${x.status}).`)));
    x.onerror = () => reject(new Error(`${file.name} didn't upload. Check the connection and try again.`));
    x.send(file);
  });
}

/** Sends each file to its link (matched in order), two at a time. Says how far along it is (0 to 1). */
export async function sendFiles(links: UploadLink[], files: File[], onProgress: (share: number) => void) {
  const total = files.reduce((a, f) => a + f.size, 0) || 1;
  const sent = new Array(files.length).fill(0);
  const done: { path: string; name: string; size: number }[] = [];
  const failed: string[] = [];
  let next = 0;
  async function worker() {
    while (next < files.length) {
      const i = next++;
      const f = files[i];
      const link = links[i];
      if (!link) { failed.push(f.name); continue; }
      try {
        await put(link, f, (n) => { sent[i] = n; onProgress(sent.reduce((a, b) => a + b, 0) / total); });
        sent[i] = f.size;
        done.push({ path: link.path, name: f.name, size: f.size });
      } catch {
        failed.push(f.name);
      }
      onProgress(sent.reduce((a, b) => a + b, 0) / total);
    }
  }
  await Promise.all([worker(), worker()]);
  return { done, failed };
}

export const PLAN_TYPES = "application/pdf,image/jpeg,image/png,image/heic,image/heif,image/webp,image/tiff";
export const planOk = (f: File) => /^(application\/pdf|image\/)/i.test(f.type || "") || /\.(pdf|jpe?g|png|heic|heif|webp|tiff?)$/i.test(f.name);
