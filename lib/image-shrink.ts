import "server-only";

/** An iPhone / Mac photo in Apple's HEIC format (HEIF with HEVC inside): the "ftyp" box near the start says so. */
export function isHeic(input: ArrayBuffer | Buffer): boolean {
  const b = Buffer.from(input as ArrayBuffer);
  if (b.length < 12 || b.toString("latin1", 4, 8) !== "ftyp") return false;
  const brands = b.toString("latin1", 8, Math.min(b.length, 8 + 64));
  return /heic|heix|hevc|hevx|heim|heis|mif1|msf1/.test(brands);
}

/**
 * Makes a phone photo small enough for a page, a PDF or the AI to read (JPEG, longest side `max` px, turned the
 * right way up). iPhone HEIC photos work too: sharp can't open those on the server, so they're decoded first.
 * Gives back null when it isn't a picture this can read (a PDF, a damaged file).
 */
export async function shrinkImage(input: ArrayBuffer | Buffer, max: number, quality = 72): Promise<{ body: Buffer; type: string } | null> {
  const sharp = (await import("sharp")).default;
  const out = (img: import("sharp").Sharp) =>
    img
      .resize({ width: max, height: max, fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality, mozjpeg: true })
      .toBuffer();
  try {
    const body = await out(sharp(Buffer.from(input as ArrayBuffer), { failOn: "none" }).rotate());
    return { body, type: "image/jpeg" };
  } catch {
    if (!isHeic(input)) return null;
  }
  try {
    // HEIC: decode to plain pixels (the photo's own rotation is already applied by the decoder), then as above.
    const decode = (await import("heic-decode")).default as (o: { buffer: Buffer }) => Promise<{ width: number; height: number; data: Uint8ClampedArray }>;
    const px = await decode({ buffer: Buffer.from(input as ArrayBuffer) });
    const body = await out(sharp(Buffer.from(px.data.buffer, px.data.byteOffset, px.data.byteLength), { raw: { width: px.width, height: px.height, channels: 4 } }));
    return { body, type: "image/jpeg" };
  } catch (e) {
    console.error("shrinkImage: HEIC", e);
    return null;
  }
}
