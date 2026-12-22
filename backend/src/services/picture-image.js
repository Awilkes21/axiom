import sharp from "sharp";

// Reject unsupported formats before handing input to any decoder, including SVG.
function rasterFormat(bytes) {
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "jpeg";
  if (bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))) return "png";
  if (bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WEBP")
    return "webp";
}

export async function normalizePicture(bytes, mime, preview = false) {
  const format = rasterFormat(bytes);
  if (!format || mime !== "image/" + format) throw Error("Unsupported image");
  const input = sharp(bytes, { limitInputPixels: 16000000, failOn: "warning" });
  const info = await input.metadata();
  if (info.format !== format || info.pages > 1 || Math.min(info.width, info.height) < 32)
    throw Error("Invalid image");
  const image = input.autoOrient().timeout({ seconds: 6 });
  // Sharp strips EXIF and other metadata by default.
  if (preview)
    return image
      .resize(1024, 1024, { fit: "inside", withoutEnlargement: true })
      .webp({ quality: 90 })
      .toBuffer();
  const portrait = await image
    .resize(320, 320, { fit: "cover" })
    .webp({ quality: 85 })
    .toBuffer();
  const thumbnail = await sharp(portrait).resize(72, 72).webp({ quality: 82 }).toBuffer();
  return { thumbnail, portrait };
}

export function googlePicture(value) {
  return typeof value === "string" &&
    value.length <= 1024 &&
    /^https:\/\/lh[3-6]\.googleusercontent\.com\/[a-zA-Z0-9_./=~-]+$/.test(value)
    ? value
    : null;
}

export function discordPicture(subject, hash) {
  return /^\d{15,22}$/.test(subject) && /^(a_)?[a-f0-9]{32}$/.test(hash)
    ? "https://cdn.discordapp.com/avatars/" + subject + "/" + hash + ".png?size=512"
    : null;
}

export async function previewPicture({ provider, subject, picture_source: source }) {
  // Only previously verified provider claims are accepted. No URL parameter from the client.
  const url =
    provider === "google"
      ? googlePicture(source)
      : provider === "discord"
        ? discordPicture(subject, source)
        : null;
  if (!url) throw Error("No provider photo");
  const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(6500) });
  const limit = 4 * 1024 * 1024;
  if (!response.ok || !response.body || Number(response.headers.get("content-length")) > limit) {
    await response.body?.cancel();
    throw Error("Image unavailable");
  }
  const chunks = [];
  let length = 0;
  for await (const chunk of response.body) {
    length += chunk.length;
    if (length > limit) throw Error("Image too large");
    chunks.push(chunk);
  }
  return normalizePicture(
    Buffer.concat(chunks),
    response.headers.get("content-type")?.split(";")[0],
    true,
  );
}
