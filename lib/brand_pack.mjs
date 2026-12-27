/* Synthetic Precision Brand Pack packaging and verification (docs/brand-pack-spec.md).
   Node builtins only; schema validation uses pre-compiled standalone validators. */

import { createHash, randomUUID } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  validateBrandPackCurrent as validateCurrent,
  validateBrandPackManifest as validateManifest,
} from "./brand_pack_validators.gen.mjs";

const PKG_ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

export { validateCurrent, validateManifest };

export const LIMITS = { metadata: 1024 * 1024, file: 25 * 1024 * 1024, total: 100 * 1024 * 1024 };
export const MEDIA_TYPES = {
  ".json": "application/json",
  ".css": "text/css",
  ".md": "text/markdown",
  ".txt": "text/plain",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
};
const DIRECTORY_TYPES = {
  tokens: ["application/json"],
  css: ["text/css"],
  guidelines: ["text/markdown", "text/plain", "application/json"],
  assets: [
    "image/svg+xml",
    "image/png",
    "image/jpeg",
    "image/webp",
    "image/x-icon",
    "font/woff2",
    "font/woff",
    "font/ttf",
    "font/otf",
  ],
  licenses: ["text/plain", "text/markdown"],
};

export class BrandPackError extends Error {
  constructor(code, message) {
    super(code + ": " + message);
    this.name = "BrandPackError";
    this.code = code;
  }
}

const fail = (code, message) => { throw new BrandPackError(code, message); };
const assert = (ok, code, message) => { if (!ok) fail(code, message); };
export const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
export const serialize = (value) => Buffer.from(JSON.stringify(value, null, 2) + "\n", "utf8");

function formatErrors(errors) {
  if (!Array.isArray(errors) || errors.length === 0) return "schema validation failed";
  return errors.map((e) => (e.instancePath || "/") + " " + (e.message || "invalid")).join(", ");
}

const SEMVER = /^(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})$/;
const BRAND = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
const SHA256_HEX = /^[0-9a-f]{64}$/;

export function checkVersion(v) {
  assert(typeof v === "string" && SEMVER.test(v) && !/\s/.test(v), "invalid_version", "invalid version " + JSON.stringify(v));
  return v;
}
export function checkBrand(b) {
  assert(typeof b === "string" && b.length <= 63 && BRAND.test(b) && !/\s/.test(b), "invalid_brand", "invalid brand id " + JSON.stringify(b));
  return b;
}
export function compareVersions(a, b) {
  const x = checkVersion(a).split(".").map(Number);
  const y = checkVersion(b).split(".").map(Number);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  return 0;
}
export function checkPath(p) {
  const ok = typeof p === "string" && p.length <= 240 &&
    /^(tokens|css|guidelines|assets|licenses)(\/[A-Za-z0-9_](?:[A-Za-z0-9_.-]*[A-Za-z0-9_])?)+$/.test(p) && !/\s/.test(p);
  assert(ok, "invalid_path", "unsafe or unsupported path " + JSON.stringify(p));
  for (const s of p.split("/")) {
    assert(s.length <= 100, "invalid_path", "path segment too long: " + p);
    assert(!/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(s), "invalid_path", "reserved path segment: " + p);
  }
  return p;
}

/* JSON.parse accepts duplicate keys. Scan the already parsed text to reject them. */
function rejectDuplicateKeys(text) {
  const tokens = text.match(/"(?:[^"\\]|\\[\s\S])*"|[{}\[\],:]|[^\s{}\[\],:"]+/g) ?? [];
  let i = 0;
  const walk = (depth) => {
    assert(depth <= 64, "invalid_json", "JSON nesting is too deep");
    const t = tokens[i++];
    if (t === "{") {
      const seen = new Set();
      if (tokens[i] === "}") { i++; return; }
      while (i < tokens.length) {
        const key = JSON.parse(tokens[i++]);
        assert(!seen.has(key), "invalid_json", "duplicate JSON key " + JSON.stringify(key));
        seen.add(key);
        i++; // colon
        walk(depth + 1);
        if (tokens[i++] !== ",") break;
      }
    } else if (t === "[") {
      if (tokens[i] === "]") { i++; return; }
      while (i < tokens.length) {
        walk(depth + 1);
        if (tokens[i++] !== ",") break;
      }
    }
  };
  walk(0);
}

function asBytes(value, label) {
  assert(value !== null && value !== undefined, "missing_file", "missing " + label);
  assert(value instanceof Uint8Array, "invalid_bytes", label + " was not returned as raw bytes");
  return Buffer.from(value);
}

export function parseMetadata(value, kind) {
  const bytes = asBytes(value, kind);
  assert(bytes.length <= LIMITS.metadata, "limit_exceeded", kind + " metadata is too large");
  let data;
  try {
    const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    assert(!text.startsWith("\uFEFF"), "invalid_json", kind + " starts with a byte order mark");
    data = JSON.parse(text);
    rejectDuplicateKeys(text);
  } catch (e) {
    if (e instanceof BrandPackError) throw e;
    fail("invalid_json", kind + ": " + e.message);
  }
  const validate = kind === "current" ? validateCurrent : validateManifest;
  assert(validate(data), "invalid_schema", kind + ": " + formatErrors(validate.errors));
  return data;
}

export function checkManifest(m, { brandId, version } = {}) {
  assert(validateManifest(m), "invalid_schema", "manifest: " + formatErrors(validateManifest.errors));
  if (brandId !== undefined) assert(m.brand_id === brandId, "identity_mismatch", "manifest brand " + m.brand_id + " does not match " + brandId);
  if (version !== undefined) assert(m.version === version, "identity_mismatch", "manifest version " + m.version + " does not match " + version);
  const files = new Set();
  const dirs = new Map();
  let total = 0;
  for (const f of m.files) {
    checkPath(f.path);
    const key = f.path.toLowerCase();
    assert(!files.has(key), "invalid_path", "duplicate or case-colliding path " + f.path);
    files.add(key);
    const parts = f.path.split("/");
    for (let i = 1; i < parts.length; i++) {
      const d = parts.slice(0, i).join("/");
      const dk = d.toLowerCase();
      assert(!dirs.has(dk) || dirs.get(dk) === d, "invalid_path", "case-colliding directory " + d);
      dirs.set(dk, d);
    }
    const ext = extname(f.path);
    assert(Object.hasOwn(MEDIA_TYPES, ext) && MEDIA_TYPES[ext] === f.media_type, "invalid_media_type", "media type does not match " + f.path);
    assert(DIRECTORY_TYPES[parts[0]].includes(f.media_type), "invalid_media_type", f.media_type + " is not allowed in " + parts[0] + "/");
    total += f.bytes;
  }
  for (const d of dirs.keys()) assert(!files.has(d), "invalid_path", "file and directory collide at " + d);
  assert(total <= LIMITS.total, "limit_exceeded", "pack exceeds 100 MiB");
  return m;
}

function checkInventory(actual, expected) {
  assert(Array.isArray(actual), "invalid_inventory", "adapter did not return a version inventory");
  const want = new Set(expected);
  const got = new Set();
  for (const p of actual) {
    assert(!got.has(p), "ambiguous_file", "duplicate stored path " + p);
    got.add(p);
    assert(want.has(p), "unlisted_file", "unlisted file " + p);
  }
  for (const p of want) assert(got.has(p), "missing_file", "missing " + p);
}

/* Load one complete version into memory. Nothing is returned until every check passes. */
export async function loadVersion(adapter, pin, options = {}) {
  checkBrand(pin.brand_id);
  checkVersion(pin.version);
  assert(typeof pin.manifest_sha256 === "string" && SHA256_HEX.test(pin.manifest_sha256) && pin.manifest_sha256.length === 64, "invalid_pin", "pin requires a manifest SHA-256");
  const manifestBytes = asBytes(await adapter.readManifest(pin.version), "v" + pin.version + "/manifest.json");
  assert(sha256(manifestBytes) === pin.manifest_sha256, "hash_mismatch", "manifest SHA-256 does not match");
  const manifest = checkManifest(parseMetadata(manifestBytes, "manifest"), { brandId: pin.brand_id, version: pin.version });
  if (options.supportedSpVersions) {
    assert(options.supportedSpVersions.includes(manifest.sp_version), "incompatible_sp_version", "unsupported Synthetic Precision version " + manifest.sp_version);
  }
  checkInventory(await adapter.listVersion(pin.version), ["manifest.json", ...manifest.files.map((f) => f.path)]);
  const files = new Map();
  for (const f of manifest.files) {
    const bytes = asBytes(await adapter.readFile(pin.version, f.path), f.path);
    assert(bytes.length === f.bytes, "size_mismatch", "byte length differs for " + f.path);
    assert(sha256(bytes) === f.sha256, "hash_mismatch", "SHA-256 differs for " + f.path);
    files.set(f.path, bytes);
  }
  return { pin: { brand_id: pin.brand_id, version: pin.version, manifest_sha256: pin.manifest_sha256 }, manifest, manifestBytes, files };
}

export async function consume(adapter, { brandId, pin, supportedSpVersions } = {}) {
  checkBrand(brandId);
  const options = { supportedSpVersions };
  if (pin) {
    assert(pin.brand_id === brandId, "identity_mismatch", "pin belongs to another brand");
    return loadVersion(adapter, pin, options);
  }
  const pointer = await adapter.readPointer();
  assert(pointer, "missing_pointer", "CURRENT.json is missing");
  const current = parseMetadata(pointer.bytes, "current");
  assert(current.brand_id === brandId, "identity_mismatch", "pointer brand does not match " + brandId);
  assert(current.previous_version !== current.version, "invalid_pointer", "previous_version equals the active version");
  return loadVersion(adapter, current, options);
}

/* Local filesystem helpers. Every component is checked without following links. */
export function safeStat(path) {
  try { return lstatSync(path); } catch (e) { if (e.code === "ENOENT") return null; throw e; }
}
function localPath(base, parts) {
  let p = base;
  const rootStat = safeStat(p);
  if (rootStat) assert(rootStat.isDirectory() && !rootStat.isSymbolicLink(), "invalid_path", "not a regular directory: " + p);
  for (let i = 0; i < parts.length; i++) {
    p = join(p, parts[i]);
    const st = safeStat(p);
    if (!st) continue;
    assert(!st.isSymbolicLink(), "invalid_path", "symbolic link is not allowed: " + p);
    if (i < parts.length - 1) assert(st.isDirectory(), "invalid_path", "not a directory: " + p);
  }
  return p;
}
export function readRegular(base, parts, limit = LIMITS.file) {
  const p = localPath(base, parts);
  const st = safeStat(p);
  assert(st, "missing_file", "missing " + parts.join("/"));
  assert(st.isFile(), "invalid_path", "not a regular file: " + parts.join("/"));
  assert(st.size <= limit, "limit_exceeded", "file too large: " + parts.join("/"));
  return readFileSync(p);
}
export function walkFiles(dir, prefix = "") {
  const st = safeStat(dir);
  assert(st, "missing_file", "missing directory " + dir);
  assert(st.isDirectory() && !st.isSymbolicLink(), "invalid_path", "not a regular directory: " + dir);
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    const rel = prefix ? prefix + "/" + name : name;
    const p = join(dir, name);
    const s = lstatSync(p);
    if (s.isDirectory() && !s.isSymbolicLink()) out.push(...walkFiles(p, rel));
    else if (s.isFile() && !s.isSymbolicLink()) out.push(rel);
    else fail("invalid_path", "symbolic link or special file: " + rel);
  }
  return out;
}

export function buildManifest(dir, { brand_id, version, sp_version }) {
  checkBrand(brand_id);
  checkVersion(version);
  checkVersion(sp_version);
  const paths = walkFiles(dir).filter((p) => p !== "manifest.json").sort();
  const files = paths.map((path) => {
    checkPath(path);
    const bytes = readRegular(dir, path.split("/"));
    const ext = extname(path);
    assert(Object.hasOwn(MEDIA_TYPES, ext), "invalid_media_type", "unsupported file type " + path);
    return { path, sha256: sha256(bytes), bytes: bytes.length, media_type: MEDIA_TYPES[ext] };
  });
  return checkManifest({ schema_version: 1, brand_id, version, sp_version, files });
}

export function makePointer(manifestBytes, { published_by, published_at, previous_version, release_notes }) {
  const m = checkManifest(parseMetadata(manifestBytes, "manifest"));
  const p = {
    schema_version: 1,
    brand_id: m.brand_id,
    version: m.version,
    manifest_sha256: sha256(manifestBytes),
    published_at,
    published_by,
  };
  if (previous_version !== undefined) p.previous_version = previous_version;
  if (release_notes !== undefined) p.release_notes = release_notes;
  const bytes = serialize(p);
  parseMetadata(bytes, "current");
  assert(p.previous_version !== p.version, "invalid_pointer", "previous_version equals the active version");
  return bytes;
}

/* Filesystem adapter for one brand root. It is the executable reference for
   the four-operation contract and for tests; remote backends implement the
   same contract with their own primitives. */
export function filesystemAdapter(brandRoot, { canPublish = false, hooks = {} } = {}) {
  const base = resolve(brandRoot);
  const vdir = (v) => "v" + checkVersion(v);
  const hook = async (name, data) => { if (hooks[name]) await hooks[name](data); };
  const adapter = {
    async readPointer() {
      const p = localPath(base, ["CURRENT.json"]);
      if (!safeStat(p)) return null;
      const bytes = readRegular(base, ["CURRENT.json"], LIMITS.metadata);
      return { bytes, revision: sha256(bytes) };
    },
    async readManifest(version) {
      return readRegular(base, [vdir(version), "manifest.json"], LIMITS.metadata);
    },
    async readFile(version, path) {
      return readRegular(base, [vdir(version), ...checkPath(path).split("/")]);
    },
    async listVersion(version) {
      return walkFiles(localPath(base, [vdir(version)]));
    },
    async publishVersion({ manifestBytes, files, pointerBytes, expectedRevision, rollback = false }) {
      assert(canPublish, "forbidden", "this adapter is read-only");
      assert(expectedRevision === null || typeof expectedRevision === "string", "invalid_request", "expectedRevision is required");
      pointerBytes = asBytes(pointerBytes, "CURRENT.json");
      const pointer = parseMetadata(pointerBytes, "current");
      checkBrand(pointer.brand_id);
      assert(basename(base) === pointer.brand_id, "identity_mismatch", "brand root does not match pointer brand");
      const lock = join(base, ".publish-lock");
      mkdirSync(base, { recursive: true });
      localPath(base, []);
      try { mkdirSync(lock); } catch (e) { if (e.code === "EEXIST") fail("conflict", "another publisher holds the lock"); throw e; }
      try {
        const before = await adapter.readPointer();
        const revision = before ? before.revision : null;
        assert(revision === expectedRevision, "conflict", "CURRENT.json changed since the publisher read it");
        const previous = before ? parseMetadata(before.bytes, "current") : null;
        if (previous) assert(previous.brand_id === pointer.brand_id, "identity_mismatch", "existing pointer belongs to another brand");
        assert(pointer.previous_version === previous?.version, "invalid_pointer", "previous_version must name the previously active version");
        assert(pointer.previous_version !== pointer.version, "invalid_pointer", "previous_version equals the active version");
        const version = pointer.version;
        const target = localPath(base, [vdir(version)]);

        if (rollback) {
          await loadVersion(adapter, pointer);
        } else {
          const mb = asBytes(manifestBytes, "manifest");
          assert(sha256(mb) === pointer.manifest_sha256, "hash_mismatch", "pointer does not match the new manifest");
          const m = checkManifest(parseMetadata(mb, "manifest"), { brandId: pointer.brand_id, version });
          assert(files instanceof Map, "invalid_request", "files must be a Map of paths to bytes");
          checkInventory([...files.keys()], m.files.map((f) => f.path));
          const staged = new Map();
          for (const f of m.files) {
            const b = asBytes(files.get(f.path), f.path);
            assert(b.length === f.bytes, "size_mismatch", "byte length differs for " + f.path);
            assert(sha256(b) === f.sha256, "hash_mismatch", "SHA-256 differs for " + f.path);
            staged.set(f.path, b);
          }
          for (const name of readdirSync(base)) {
            if (name.startsWith("v") && SEMVER.test(name.slice(1))) {
              assert(compareVersions(version, name.slice(1)) > 0, "version_exists", "new version must be greater than existing " + name);
            }
          }
          mkdirSync(target); // exclusive: never reuse an existing version folder
          for (const [path, b] of staged) {
            const p = localPath(target, path.split("/"));
            mkdirSync(dirname(p), { recursive: true });
            writeFileSync(p, b, { flag: "wx" });
          }
          await hook("afterFiles", version);
          writeFileSync(join(target, "manifest.json"), mb, { flag: "wx" });
          await hook("afterUpload", version);
          await loadVersion(adapter, pointer);
        }

        await hook("beforePointer", version);
        const now = await adapter.readPointer();
        assert((now ? now.revision : null) === expectedRevision, "conflict", "CURRENT.json changed before activation");
        const tmp = join(base, ".CURRENT-" + randomUUID() + ".tmp");
        try {
          writeFileSync(tmp, Buffer.from(pointerBytes), { flag: "wx" });
          renameSync(tmp, join(base, "CURRENT.json"));
        } finally { rmSync(tmp, { force: true }); }
        const after = await adapter.readPointer();
        assert(after && Buffer.from(after.bytes).equals(Buffer.from(pointerBytes)), "conflict", "CURRENT.json readback differs");
        return { brand_id: pointer.brand_id, version, manifest_sha256: pointer.manifest_sha256 };
      } finally {
        rmSync(lock, { recursive: true, force: true });
      }
    },
  };
  return adapter;
}

export function defaultSpVersion() {
  return JSON.parse(readFileSync(join(PKG_ROOT, "package.json"), "utf8")).version;
}

/* High-level deterministic pack helper:
   Reads sourceDir, computes exact SHA-256 + byte lengths + media types,
   writes immutable <outDir>/v<version>/ + manifest.json + atomic CURRENT.json,
   and verifies the entire output before returning. */
export async function packBrandPack({
  sourceDir,
  brandId,
  version,
  outDir,
  spVersion = defaultSpVersion(),
  publishedBy = "brand-owner",
  publishedAt = new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
  previousVersion,
  releaseNotes,
} = {}) {
  assert(sourceDir && typeof sourceDir === "string", "invalid_request", "source directory is required");
  assert(outDir && typeof outDir === "string", "invalid_request", "output directory (--out) is required");
  checkBrand(brandId);
  checkVersion(version);
  checkVersion(spVersion);
  if (previousVersion !== undefined) checkVersion(previousVersion);

  const src = resolve(sourceDir);
  const out = resolve(outDir);
  const manifest = buildManifest(src, { brand_id: brandId, version, sp_version: spVersion });
  const manifestBytes = serialize(manifest);

  const files = new Map();
  for (const f of manifest.files) {
    files.set(f.path, readRegular(src, f.path.split("/")));
  }

  mkdirSync(out, { recursive: true });
  const existingPointer = safeStat(join(out, "CURRENT.json"))
    ? parseMetadata(readRegular(out, ["CURRENT.json"], LIMITS.metadata), "current")
    : null;
  if (existingPointer) {
    assert(existingPointer.brand_id === brandId, "identity_mismatch", "existing CURRENT.json belongs to " + existingPointer.brand_id);
  }
  const effectivePrevious = previousVersion ?? existingPointer?.version;
  if (existingPointer && previousVersion !== undefined) {
    assert(previousVersion === existingPointer.version, "invalid_pointer", "previous_version must match existing CURRENT.json version " + existingPointer.version);
  }
  if (effectivePrevious !== undefined) {
    assert(compareVersions(version, effectivePrevious) > 0, "version_exists", "new version " + version + " must be greater than previous version " + effectivePrevious);
  }

  const pointerBytes = makePointer(manifestBytes, {
    published_by: publishedBy,
    published_at: publishedAt,
    previous_version: effectivePrevious,
    release_notes: releaseNotes,
  });

  const versionDirName = "v" + version;
  const target = localPath(out, [versionDirName]);
  assert(!safeStat(target), "version_exists", "version folder already exists: " + versionDirName);

  for (const name of readdirSync(out)) {
    if (name.startsWith("v") && SEMVER.test(name.slice(1))) {
      assert(compareVersions(version, name.slice(1)) > 0, "version_exists", "new version must be greater than existing " + name);
    }
  }

  mkdirSync(target);
  try {
    for (const [relPath, bytes] of files) {
      const dest = localPath(target, relPath.split("/"));
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, bytes, { flag: "wx" });
    }
    writeFileSync(join(target, "manifest.json"), manifestBytes, { flag: "wx" });
  } catch (err) {
    rmSync(target, { recursive: true, force: true });
    throw err;
  }

  const tmp = join(out, ".CURRENT-" + randomUUID() + ".tmp");
  try {
    writeFileSync(tmp, pointerBytes, { flag: "wx" });
    renameSync(tmp, join(out, "CURRENT.json"));
  } finally {
    rmSync(tmp, { force: true });
  }

  const verified = await verifyBrandPack({ brandDir: out, brandId });
  return {
    status: "packed",
    brand_id: verified.brand_id,
    version: verified.version,
    sp_version: verified.sp_version,
    manifest_sha256: verified.manifest_sha256,
    ...(verified.previous_version !== undefined ? { previous_version: verified.previous_version } : {}),
    files: verified.files,
    version_dir: target,
    manifest_path: join(target, "manifest.json"),
    pointer_path: join(out, "CURRENT.json"),
  };
}

/* High-level deterministic verify helper:
   Fail-closed verification of a local Brand Pack directory (active CURRENT.json
   or pinned --version / --manifest-sha256). */
export async function verifyBrandPack({
  brandDir,
  brandId,
  version,
  manifestSha256,
  supportedSpVersions,
} = {}) {
  assert(brandDir && typeof brandDir === "string", "invalid_request", "brand directory is required");
  if (brandId !== undefined) checkBrand(brandId);
  if (version !== undefined) checkVersion(version);
  if (manifestSha256 !== undefined) {
    assert(typeof manifestSha256 === "string" && SHA256_HEX.test(manifestSha256), "invalid_pin", "invalid manifest SHA-256");
  }

  const root = resolve(brandDir);
  const adapter = filesystemAdapter(root);

  if (version !== undefined) {
    if (manifestSha256 !== undefined) {
      const targetBrand = brandId ?? parseMetadata(await adapter.readManifest(version), "manifest").brand_id;
      const res = await loadVersion(adapter, { brand_id: targetBrand, version, manifest_sha256: manifestSha256 }, { supportedSpVersions });
      return {
        status: "verified",
        mode: "pinned-hash",
        brand_id: res.pin.brand_id,
        version: res.pin.version,
        sp_version: res.manifest.sp_version,
        manifest_sha256: res.pin.manifest_sha256,
        files: res.files.size,
      };
    }
    const pointer = await adapter.readPointer();
    if (pointer) {
      const current = parseMetadata(pointer.bytes, "current");
      if (current.version === version) {
        const targetBrand = brandId ?? current.brand_id;
        assert(current.brand_id === targetBrand, "identity_mismatch", "pointer brand does not match " + targetBrand);
        assert(current.previous_version !== current.version, "invalid_pointer", "previous_version equals the active version");
        const res = await loadVersion(adapter, current, { supportedSpVersions });
        return {
          status: "verified",
          mode: "pinned-current",
          brand_id: res.pin.brand_id,
          version: res.pin.version,
          sp_version: res.manifest.sp_version,
          manifest_sha256: res.pin.manifest_sha256,
          ...(current.previous_version !== undefined ? { previous_version: current.previous_version } : {}),
          files: res.files.size,
        };
      }
    }
    const mb = asBytes(await adapter.readManifest(version), "v" + version + "/manifest.json");
    const parsed = parseMetadata(mb, "manifest");
    const targetBrand = brandId ?? parsed.brand_id;
    const res = await loadVersion(adapter, { brand_id: targetBrand, version, manifest_sha256: sha256(mb) }, { supportedSpVersions });
    return {
      status: "verified",
      mode: "pinned-version",
      brand_id: res.pin.brand_id,
      version: res.pin.version,
      sp_version: res.manifest.sp_version,
      manifest_sha256: res.pin.manifest_sha256,
      files: res.files.size,
    };
  }

  const pointer = await adapter.readPointer();
  assert(pointer, "missing_pointer", "CURRENT.json is missing");
  const current = parseMetadata(pointer.bytes, "current");
  const targetBrand = brandId ?? current.brand_id;
  assert(current.brand_id === targetBrand, "identity_mismatch", "pointer brand does not match " + targetBrand);
  assert(current.previous_version !== current.version, "invalid_pointer", "previous_version equals the active version");
  const res = await loadVersion(adapter, current, { supportedSpVersions });
  return {
    status: "verified",
    mode: "current",
    brand_id: res.pin.brand_id,
    version: res.pin.version,
    sp_version: res.manifest.sp_version,
    manifest_sha256: res.pin.manifest_sha256,
    ...(current.previous_version !== undefined ? { previous_version: current.previous_version } : {}),
    files: res.files.size,
  };
}
