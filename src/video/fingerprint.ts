/** Same quick video fingerprint as pipeline/courtlog_video/video.py: SHA-256 of size + first and last 4 MB. */
const CHUNK = 4 << 20;

export async function videoFingerprint(file: Blob): Promise<string> {
  const size = file.size;
  const parts: BlobPart[] = [new TextEncoder().encode(String(size)), await file.slice(0, CHUNK).arrayBuffer()];
  if (size > CHUNK) {
    const start = Math.max(size - CHUNK, CHUNK);
    parts.push(await file.slice(start, start + CHUNK).arrayBuffer());
  }
  const buf = await new Blob(parts).arrayBuffer();
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', buf));
  return Array.from(hash, (b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
}
