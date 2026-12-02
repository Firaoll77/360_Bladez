import { NextRequest, NextResponse } from "next/server";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { v2 as cloudinary } from "cloudinary";

export const runtime = "nodejs";

const MAX_BYTES = 5 * 1024 * 1024; // 5 MB
const ALLOWED = ["image/jpeg", "image/png", "image/webp"];

/**
 * Payment-proof upload.
 * If Cloudinary credentials are configured (CLOUDINARY_CLOUD_NAME,
 * CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET) the image is stored in the cloud.
 * Otherwise it falls back to local disk under public/uploads (dev only).
 */
export async function POST(req: NextRequest) {
  try {
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Please select an image file to upload." }, { status: 400 });
    }
    if (!ALLOWED.includes(file.type)) {
      return NextResponse.json({ error: "Only JPG, PNG, or WebP images are allowed." }, { status: 400 });
    }
    if (file.size > MAX_BYTES) {
      return NextResponse.json({ error: "Image is too large. Please choose a file under 5 MB." }, { status: 400 });
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
    const rawBarberId = form.get("barberId");
    const safeBarberId =
      typeof rawBarberId === "string" ? rawBarberId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64) : "";
    const folder = safeBarberId ? `360-bladez/payments/${safeBarberId}` : "360-bladez/payments";

    const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
    const apiKey = process.env.CLOUDINARY_API_KEY;
    const apiSecret = process.env.CLOUDINARY_API_SECRET;

    if (cloudName && apiKey && apiSecret) {
      cloudinary.config({ cloud_name: cloudName, api_key: apiKey, api_secret: apiSecret });
      const result = await new Promise<{ secure_url: string }>((resolve, reject) => {
        cloudinary.uploader
          .upload_stream({ folder, resource_type: "image" }, (err, res) => {
            if (err || !res) reject(err ?? new Error("Upload failed"));
            else resolve(res);
          })
          .end(buffer);
      });
      return NextResponse.json({ url: result.secure_url });
    }

    // Local fallback (development)
    const dir = path.join(process.cwd(), "public", "uploads");
    await mkdir(dir, { recursive: true });
    const name = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
    await writeFile(path.join(dir, name), buffer);
    return NextResponse.json({ url: `/uploads/${name}` });
  } catch (err) {
    console.error("Upload failed:", err);
    return NextResponse.json(
      { error: "Unable to upload the image right now. Please check your connection and try again." },
      { status: 500 }
    );
  }
}
