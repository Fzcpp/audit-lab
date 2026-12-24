import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export function sha256Hex(data) {
  return createHash("sha256").update(data).digest("hex");
}

export function normalizeTextToLf(input) {
  const text = typeof input === "string" ? input : Buffer.from(input).toString("utf8");
  return text.replace(/\r\n?/g, "\n");
}

export function isMainModule(metaUrl) {
  if (!process.argv[1]) return false;
  const self = fileURLToPath(metaUrl);
  try {
    return realpathSync(path.resolve(process.argv[1])) === realpathSync(self);
  } catch {
    return path.resolve(process.argv[1]) === self;
  }
}
