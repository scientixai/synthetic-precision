#!/usr/bin/env node
/* Reference Brand Pack packaging and verification (docs/brand-pack-spec.md).
   Usage:
     node scripts/brand_pack.mjs pack <source-dir> --brand-id <id> --version <semver> --out <dir> [--published-by <actor>] [--previous-version <semver>] [--release-notes <text>]
     node scripts/brand_pack.mjs verify <brand-dir> [--brand-id <id>] [--version <semver>] [--manifest-sha256 <hex>]
     node scripts/brand_pack.mjs build <version-dir> <brand-id> <version> <sp-version>
     node scripts/brand_pack.mjs pointer <brand-dir> <version> <published-by> <published-at>
   The pointer command prints JSON; it does not write or publish CURRENT.json. */

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  BrandPackError,
  LIMITS,
  MEDIA_TYPES,
  buildManifest,
  checkBrand,
  checkManifest,
  checkPath,
  checkVersion,
  compareVersions,
  consume,
  defaultSpVersion,
  filesystemAdapter,
  loadVersion,
  makePointer,
  packBrandPack,
  parseMetadata,
  readRegular,
  safeStat,
  serialize,
  sha256,
  validateCurrent,
  validateManifest,
  verifyBrandPack,
  walkFiles,
} from "../lib/brand_pack.mjs";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

export const schemas = {
  current: JSON.parse(readFileSync(join(ROOT, "schemas/brand-pack-current.schema.json"), "utf8")),
  manifest: JSON.parse(readFileSync(join(ROOT, "schemas/brand-pack-manifest.schema.json"), "utf8")),
};

export {
  BrandPackError,
  LIMITS,
  MEDIA_TYPES,
  buildManifest,
  checkBrand,
  checkManifest,
  checkPath,
  checkVersion,
  compareVersions,
  consume,
  defaultSpVersion,
  filesystemAdapter,
  loadVersion,
  makePointer,
  packBrandPack,
  parseMetadata,
  serialize,
  sha256,
  validateCurrent,
  validateManifest,
  verifyBrandPack,
  walkFiles,
};

function parseFlags(argv) {
  const flags = {};
  const pos = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith("--")) {
      const k = argv[i].slice(2);
      if (k === "json" || k === "help") flags[k] = true;
      else flags[k] = argv[++i];
    } else pos.push(argv[i]);
  }
  return { flags, pos };
}

async function main(argv) {
  const [cmd, ...rest] = argv;
  const { flags, pos } = parseFlags(rest);
  if (cmd === "pack" && pos[0]) {
    const out = await packBrandPack({
      sourceDir: pos[0],
      brandId: flags["brand-id"],
      version: flags.version,
      outDir: flags.out,
      spVersion: flags["sp-version"] ?? defaultSpVersion(),
      publishedBy: flags["published-by"] ?? "brand-owner",
      publishedAt: flags["published-at"],
      previousVersion: flags["previous-version"],
      releaseNotes: flags["release-notes"],
    });
    console.log(JSON.stringify(out, null, 2));
  } else if (cmd === "build" && pos.length === 4) {
    const [dir, brandId, version, spVersion] = pos;
    const target = join(resolve(dir), "manifest.json");
    if (existsSync(target) || safeStat(target)) {
      throw new BrandPackError("version_exists", "manifest.json already exists; remove it only from an unpublished local draft");
    }
    const m = buildManifest(resolve(dir), { brand_id: brandId, version, sp_version: spVersion });
    writeFileSync(target, serialize(m), { flag: "wx" });
    console.log(sha256(readFileSync(target)) + "  " + target);
  } else if (cmd === "pointer" && pos.length === 4) {
    const [dir, version, publishedBy, publishedAt] = pos;
    const a = filesystemAdapter(dir);
    const mb = readRegular(resolve(dir), ["v" + checkVersion(version), "manifest.json"], LIMITS.metadata);
    const before = await a.readPointer();
    const previous = before ? parseMetadata(before.bytes, "current").version : undefined;
    process.stdout.write(makePointer(mb, { published_by: publishedBy, published_at: publishedAt, previous_version: previous }));
  } else if (cmd === "verify" && pos[0] && pos.length <= 2) {
    const hasFlags = Boolean(flags["brand-id"] || flags.version || flags["manifest-sha256"]);
    if (!hasFlags && pos.length <= 2 && !flags.json) {
      const result = await consume(filesystemAdapter(pos[0]), { brandId: pos[1] ?? basename(resolve(pos[0])) });
      console.log(JSON.stringify({ ...result.pin, files: result.files.size, status: "verified" }));
    } else {
      const result = await verifyBrandPack({
        brandDir: pos[0],
        brandId: flags["brand-id"] ?? pos[1],
        version: flags.version,
        manifestSha256: flags["manifest-sha256"],
      });
      console.log(JSON.stringify(result, null, 2));
    }
  } else {
    console.error("usage: brand_pack.mjs pack <source-dir> --brand-id <id> --version <semver> --out <dir> | verify <brand-dir> [--brand-id <id>] [--version <semver>] | build <version-dir> <brand-id> <version> <sp-version> | pointer <brand-dir> <version> <published-by> <published-at>");
    process.exitCode = 2;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
}
