import type { Readable } from "node:stream";
import { Storage } from "@google-cloud/storage";

export type LandingZoneSourceKind =
  | "nwr-full"
  | "nwr-update"
  | "nwr-cif"
  | "darwin-timetable"
  | "darwin-ref"
  | "unknown";

export interface LandingZoneConfig {
  bucket: string;
  prefix: string;
  keyFilename?: string;
}

export interface LandingZoneObject {
  name: string;
  basename: string;
  bucket: string;
  sizeBytes: number;
  generation: string;
  updatedAt: string | null;
  md5Hash: string | null;
  sourceKind: LandingZoneSourceKind;
}

export interface LandingZoneClient {
  config: LandingZoneConfig;
  listObjects: () => Promise<LandingZoneObject[]>;
  openReadStream: (objectName: string) => Readable;
}

function normalizePrefix(raw: string | undefined): string {
  const trimmed = (raw ?? "/rail/").trim();
  if (!trimmed) return "";
  return trimmed.endsWith("/") ? trimmed : `${trimmed}/`;
}

export function extractDarwinTimetableMeta(
  objectName: string,
): { ttid: string; version: number } | null {
  const basename = objectName.split("/").pop() ?? objectName;
  const match = /^(?:PPTimetable_)?(\d{14})_v(\d+)\.xml\.gz$/i.exec(basename);
  if (!match) return null;
  const version = Number.parseInt(match[2], 10);
  if (!Number.isFinite(version)) return null;
  return { ttid: match[1], version };
}

/**
 * Classifies a landing-zone object by path/filename pattern without reading its contents.
 */
export function classifyLandingZoneFile(
  objectName: string,
): LandingZoneSourceKind {
  const lowerPath = objectName.toLowerCase();
  const basename = objectName.split("/").pop() ?? objectName;
  const lower = basename.toLowerCase();

  if (lower.startsWith("cif_all_full_daily") && lower.endsWith(".json.gz")) {
    return "nwr-full";
  }
  if (lower.startsWith("cif_all_update_daily") && lower.endsWith(".json.gz")) {
    return "nwr-update";
  }
  if (lower.endsWith(".cif.gz")) {
    return "nwr-cif";
  }
  if (lower.includes("_ref_v") && lower.endsWith(".xml.gz")) {
    return "darwin-ref";
  }
  if (
    (lowerPath.includes("/pptimetable/") || lower.startsWith("pptimetable_")) &&
    /_v\d+\.xml\.gz$/i.test(lower)
  ) {
    return "darwin-timetable";
  }
  return "unknown";
}

/**
 * Reads optional GCS landing zone configuration from environment variables.
 * Returns null when GCS_TIMETABLE_BUCKET is unset or empty.
 */
export function resolveLandingZoneConfigFromEnv(
  env: Record<string, string | undefined> = process.env,
): LandingZoneConfig | null {
  const bucket = env.GCS_TIMETABLE_BUCKET?.trim();
  if (!bucket) return null;

  const prefix = normalizePrefix(env.GCS_TIMETABLE_PREFIX);
  const keyFilename = env.GCS_KEY_FILE?.trim() || undefined;

  return {
    bucket,
    prefix,
    ...(keyFilename ? { keyFilename } : {}),
  };
}

/**
 * Creates a read-only GCS client for listing and streaming timetable files.
 */
export function createLandingZoneClient(
  config: LandingZoneConfig,
): LandingZoneClient {
  const storage = new Storage(
    config.keyFilename ? { keyFilename: config.keyFilename } : {},
  );
  const bucket = storage.bucket(config.bucket);

  return {
    config,
    async listObjects(): Promise<LandingZoneObject[]> {
      const [files] = await bucket.getFiles(
        config.prefix ? { prefix: config.prefix } : {},
      );
      const objects: LandingZoneObject[] = [];
      for (const file of files) {
        if (file.name.endsWith("/")) continue;
        const metadata = file.metadata;
        const rawSize = metadata.size;
        const sizeBytes =
          typeof rawSize === "number"
            ? rawSize
            : typeof rawSize === "string"
              ? Number.parseInt(rawSize, 10) || 0
              : 0;
        const generation =
          metadata.generation != null ? String(metadata.generation) : "0";
        const updatedAt =
          typeof metadata.updated === "string" ? metadata.updated : null;
        const md5Hash =
          typeof metadata.md5Hash === "string" ? metadata.md5Hash : null;

        objects.push({
          name: file.name,
          basename: file.name.split("/").pop() ?? file.name,
          bucket: config.bucket,
          sizeBytes,
          generation,
          updatedAt,
          md5Hash,
          sourceKind: classifyLandingZoneFile(file.name),
        });
      }
      return objects;
    },
    openReadStream(objectName: string): Readable {
      return bucket.file(objectName).createReadStream();
    },
  };
}
