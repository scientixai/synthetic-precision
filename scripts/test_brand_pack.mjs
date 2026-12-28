#!/usr/bin/env node
/* Brand Pack schema, integrity, and publication tests. Internal only.
   Run: npm run test:brand-pack */
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, symlinkSync, unlinkSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import {
  schemas, validateCurrent, validateManifest, parseMetadata, checkManifest,
  consume, filesystemAdapter, buildManifest, makePointer, serialize, sha256, walkFiles,
} from "./brand_pack.mjs";
import { getSkill, RECEIPT_RULE } from "../lib/brand_runtime.mjs";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const FIX = join(ROOT, "brand-pack-tests");
const BRAND = "example-biotech";
const json = (p) => JSON.parse(readFileSync(p, "utf8"));
const current = json(join(FIX, BRAND, "CURRENT.json"));
const manifest = json(join(FIX, BRAND, "v1.0.0/manifest.json"));
let passed = 0, failed = 0;
async function test(label, fn) {
  try { await fn(); passed++; console.log("PASS  " + label); }
  catch (e) { failed++; console.log("FAIL  " + label + "  " + (e.stack ?? e)); }
}
const valid = (validate, value) => assert.equal(validate(value), true, JSON.stringify(validate.errors));
const scratch = mkdtempSync(join(tmpdir(), "sp-brand-pack-"));
let counter = 0;
function fixture() {
  const dir = join(scratch, String(++counter), BRAND);
  cpSync(join(FIX, BRAND), dir, { recursive: true });
  return dir;
}
const rejects = (p, code) => assert.rejects(p, (e) => {
  assert.equal(e.code, code, e.message);
  return true;
});
const withFile = (patch) => {
  const v = structuredClone(manifest);
  Object.assign(v.files[0], patch);
  return v;
};

try {
  await test("schemas compile and use the Synthetic Precision identifiers", () => {
    assert.equal(schemas.current.$id, "https://syntheticprecision.design/schemas/brand-pack-current.schema.json");
    assert.equal(schemas.manifest.$id, "https://syntheticprecision.design/schemas/brand-pack-manifest.schema.json");
  });
  await test("valid CURRENT.json and manifest.json fixtures", () => {
    valid(validateCurrent, current);
    valid(validateManifest, manifest);
    checkManifest(manifest, { brandId: BRAND, version: "1.0.0" });
    valid(validateCurrent, { ...current, version: "1.1.0", previous_version: "1.0.0", release_notes: "Add a brand asset." });
  });

  const invalid = readdirSync(join(FIX, "invalid")).sort();
  await test("invalid fixture corpus is present", () => assert.ok(invalid.length >= 6));
  for (const name of invalid) {
    await test("invalid fixture: " + name, () => {
      const validate = name.endsWith(".current.json") ? validateCurrent : validateManifest;
      assert.equal(validate(json(join(FIX, "invalid", name))), false, "schema accepted invalid fixture");
    });
  }
  for (const [kind, value, validate] of [["current", current, validateCurrent], ["manifest", manifest, validateManifest]]) {
    for (const field of schemas[kind].required) {
      await test(kind + ": missing required field " + field, () => {
        const v = structuredClone(value); delete v[field];
        assert.equal(validate(v), false);
      });
    }
    await test(kind + ": unknown field and schema version rejected", () => {
      assert.equal(validate({ ...value, extra: true }), false);
      assert.equal(validate({ ...value, schema_version: 2 }), false);
    });
  }
  for (const field of ["path", "sha256", "bytes", "media_type"]) {
    await test("manifest file: missing " + field, () => {
      const v = structuredClone(manifest); delete v.files[0][field];
      assert.equal(validateManifest(v), false);
    });
  }
  for (const p of ["../secret.json", "tokens/../../secret.json", "/etc/passwd", "C:/secret.json", "tokens\\theme.json", "tokens/%2e%2e/secret.json", "https://example.com/a.json", "tokens//theme.json", "tokens/./theme.json", "assets/.hidden.png", "assets/file.png/", "css/theme.css\n"]) {
    await test("manifest rejects unsafe path " + JSON.stringify(p), () => {
      assert.equal(validateManifest(withFile({ path: p })), false);
    });
  }
  for (const h of ["", "a".repeat(63), "a".repeat(65), "A".repeat(64), "g".repeat(64), "sha256:" + "a".repeat(64), "a".repeat(64) + "\n"]) {
    await test("invalid SHA-256 rejected " + JSON.stringify(h), () => {
      assert.equal(validateCurrent({ ...current, manifest_sha256: h }), false);
      assert.equal(validateManifest(withFile({ sha256: h })), false);
    });
  }
  await test("invalid versions, dates, publishers, and file metadata rejected", () => {
    for (const version of ["v1.0.0", "1.0", "01.0.0", "1.0.0-beta.1", "../1.0.0", "1.0.0\n"]) {
      assert.equal(validateCurrent({ ...current, version }), false, version);
      assert.equal(validateManifest({ ...manifest, version }), false, version);
    }
    for (const published_at of ["2026-12-26", "2026-02-30T00:00:00Z", "2026-12-26T25:00:00Z", "yesterday"]) {
      assert.equal(validateCurrent({ ...current, published_at }), false, published_at);
    }
    for (const published_by of ["", " ", " owner", "owner\n"]) {
      assert.equal(validateCurrent({ ...current, published_by }), false, JSON.stringify(published_by));
    }
    for (const patch of [{ bytes: -1 }, { bytes: 1.5 }, { bytes: 26214401 }, { media_type: "application/javascript" }]) {
      assert.equal(validateManifest(withFile(patch)), false);
    }
    const missing = structuredClone(manifest);
    missing.files = missing.files.filter((f) => f.path !== "tokens/theme.json");
    assert.equal(validateManifest(missing), false);
  });
  await test("semantic manifest checks reject collisions, reserved names, media types, and size", () => {
    const cases = [
      (v) => v.files.push({ ...v.files[0] }),
      (v) => v.files.push({ ...v.files[0], path: v.files[0].path.replace("emblem", "EMBLEM") }),
      (v) => v.files.push({ ...v.files[0], path: v.files[0].path + "/child.svg" }),
      (v) => v.files.push({ ...v.files[0], path: "assets/CON.svg" }),
      (v) => { v.files[0].media_type = "text/css"; },
      (v) => {
        for (const f of v.files) f.bytes = 26214400;
        v.files.push({ ...v.files[0], path: "assets/extra.svg", bytes: 26214400 });
      },
    ];
    for (const change of cases) {
      const v = structuredClone(manifest); change(v);
      assert.throws(() => checkManifest(v));
    }
  });
  await test("metadata rejects duplicate keys, invalid UTF-8, and byte order marks", () => {
    const text = JSON.stringify(current);
    for (const key of ['"version"', '"vers\\u0069on"']) {
      const duplicate = text.replace('"version":"1.0.0"', '"version":"1.0.0",' + key + ':"1.0.0"');
      assert.throws(() => parseMetadata(Buffer.from(duplicate), "current"), { code: "invalid_json" });
    }
    assert.throws(() => parseMetadata(Buffer.from([0xff, 0xfe]), "current"), { code: "invalid_json" });
    assert.throws(() => parseMetadata(Buffer.from("\uFEFF" + text), "current"), { code: "invalid_json" });
  });
  await test("fixture pack verifies and its manifest rebuilds to identical bytes", async () => {
    const dir = fixture();
    const result = await consume(filesystemAdapter(dir), { brandId: BRAND, supportedSpVersions: ["1.1.1"] });
    assert.equal(result.files.size, manifest.files.length);
    const rebuilt = buildManifest(join(dir, "v1.0.0"), { brand_id: BRAND, version: "1.0.0", sp_version: "1.1.1" });
    assert.deepEqual(serialize(rebuilt), readFileSync(join(dir, "v1.0.0/manifest.json")));
  });

  const corruptions = [
    ["changed file content", (d) => { const p = join(d, "v1.0.0/css/theme.css"); const b = readFileSync(p); b[0] ^= 1; writeFileSync(p, b); }, "hash_mismatch"],
    ["changed file length", (d) => writeFileSync(join(d, "v1.0.0/css/theme.css"), "changed"), "size_mismatch"],
    ["changed manifest", (d) => { const p = join(d, "v1.0.0/manifest.json"); writeFileSync(p, Buffer.concat([readFileSync(p), Buffer.from(" ")])); }, "hash_mismatch"],
    ["missing file", (d) => unlinkSync(join(d, "v1.0.0/tokens/theme.json")), "missing_file"],
    ["missing manifest", (d) => unlinkSync(join(d, "v1.0.0/manifest.json")), "missing_file"],
    ["missing pointer", (d) => unlinkSync(join(d, "CURRENT.json")), "missing_pointer"],
    ["unlisted file", (d) => writeFileSync(join(d, "v1.0.0/assets/extra.txt"), "extra"), "unlisted_file"],
    ["symbolic link", (d) => { const p = join(d, "v1.0.0/css/theme.css"); unlinkSync(p); symlinkSync(join(d, "v1.0.0/tokens/theme.json"), p); }, "invalid_path"],
    ["wrong brand", (d) => writeFileSync(join(d, "CURRENT.json"), serialize({ ...current, brand_id: "another-brand" })), "identity_mismatch"],
  ];
  for (const [label, change, code] of corruptions) {
    await test("consumer fails closed: " + label, async () => {
      const dir = fixture(); change(dir);
      await rejects(consume(filesystemAdapter(dir), { brandId: BRAND }), code);
    });
  }
  await test("consumer rejects a manifest whose identity differs from its location", async () => {
    const dir = fixture();
    const mb = serialize({ ...manifest, version: "2.0.0" });
    writeFileSync(join(dir, "v1.0.0/manifest.json"), mb);
    writeFileSync(join(dir, "CURRENT.json"), serialize({ ...current, manifest_sha256: sha256(mb) }));
    await rejects(consume(filesystemAdapter(dir), { brandId: BRAND }), "identity_mismatch");
  });
  await test("consumer rejects an unsupported Synthetic Precision version", async () => {
    await rejects(consume(filesystemAdapter(fixture()), { brandId: BRAND, supportedSpVersions: ["2.0.0"] }), "incompatible_sp_version");
  });

  function release(version, previous) {
    const m = structuredClone(manifest);
    m.version = version;
    const files = new Map(m.files.map((f) => [f.path, readFileSync(join(FIX, BRAND, "v1.0.0", f.path))]));
    const css = Buffer.concat([files.get("css/theme.css"), Buffer.from("\n/* Release " + version + " */\n")]);
    files.set("css/theme.css", css);
    Object.assign(m.files.find((f) => f.path === "css/theme.css"), { sha256: sha256(css), bytes: css.length });
    const manifestBytes = serialize(m);
    const pointerBytes = makePointer(manifestBytes, {
      published_by: "brand-owner@example.com", published_at: "2026-12-26T18:00:00Z",
      ...(previous ? { previous_version: previous } : {}),
    });
    return { manifestBytes, files, pointerBytes };
  }
  const revision = (dir) => existsSync(join(dir, "CURRENT.json")) ? sha256(readFileSync(join(dir, "CURRENT.json"))) : null;

  await test("first publication creates a verified active version", async () => {
    const dir = join(scratch, "first", BRAND);
    const a = filesystemAdapter(dir, { canPublish: true });
    await a.publishVersion({ ...release("1.0.0"), expectedRevision: null });
    assert.equal((await consume(a, { brandId: BRAND })).pin.version, "1.0.0");
  });
  await test("publication activates only after upload and preserves pinned reads", async () => {
    const dir = fixture();
    const seen = [];
    const observe = async (stage) => {
      seen.push(stage);
      assert.equal((await consume(filesystemAdapter(dir), { brandId: BRAND })).pin.version, "1.0.0");
    };
    const a = filesystemAdapter(dir, { canPublish: true, hooks: {
      afterFiles: () => observe("files"), afterUpload: () => observe("upload"), beforePointer: () => observe("pointer"),
    } });
    await a.publishVersion({ ...release("1.1.0", "1.0.0"), expectedRevision: revision(dir) });
    assert.deepEqual(seen, ["files", "upload", "pointer"]);
    assert.equal((await consume(a, { brandId: BRAND })).pin.version, "1.1.0");
    const pinned = await consume({ ...a, readPointer: () => { throw new Error("pinned read consulted pointer"); } }, { brandId: BRAND, pin: current });
    assert.equal(pinned.pin.version, "1.0.0");
  });
  await test("interrupted upload leaves the previous pointer active", async () => {
    const dir = fixture(), before = revision(dir);
    const a = filesystemAdapter(dir, { canPublish: true, hooks: { afterFiles: () => { throw new Error("interrupted"); } } });
    await assert.rejects(a.publishVersion({ ...release("1.1.0", "1.0.0"), expectedRevision: before }), /interrupted/);
    assert.equal(revision(dir), before);
    assert.equal((await consume(a, { brandId: BRAND })).pin.version, "1.0.0");
  });
  await test("destination corruption prevents activation", async () => {
    const dir = fixture(), before = revision(dir);
    const a = filesystemAdapter(dir, { canPublish: true, hooks: {
      afterUpload: (v) => writeFileSync(join(dir, "v" + v, "css/theme.css"), "corrupt"),
    } });
    await rejects(a.publishVersion({ ...release("1.1.0", "1.0.0"), expectedRevision: before }), "size_mismatch");
    assert.equal(revision(dir), before);
  });
  await test("existing and older versions cannot be overwritten", async () => {
    const dir = fixture();
    const snapshot = () => walkFiles(dir).sort().map((p) => p + ":" + sha256(readFileSync(join(dir, p))));
    const before = snapshot();
    const a = filesystemAdapter(dir, { canPublish: true });
    const same = release("1.0.0");
    same.pointerBytes = serialize({ ...JSON.parse(same.pointerBytes.toString()), previous_version: "1.0.0" });
    await rejects(a.publishVersion({ ...same, expectedRevision: revision(dir) }), "invalid_pointer");
    await rejects(a.publishVersion({ ...release("0.9.0", "1.0.0"), expectedRevision: revision(dir) }), "version_exists");
    assert.deepEqual(snapshot(), before);

    await a.publishVersion({ ...release("1.1.0", "1.0.0"), expectedRevision: revision(dir) });
    const back = makePointer(readFileSync(join(dir, "v1.0.0/manifest.json")), {
      published_by: "brand-owner@example.com", published_at: "2026-12-26T19:00:00Z", previous_version: "1.1.0",
    });
    await a.publishVersion({ rollback: true, pointerBytes: back, expectedRevision: revision(dir) });
    await rejects(a.publishVersion({ ...release("1.1.0", "1.0.0"), expectedRevision: revision(dir) }), "version_exists");
  });
  await test("read-only adapter cannot publish", async () => {
    const dir = fixture();
    await rejects(filesystemAdapter(dir).publishVersion({ ...release("1.1.0", "1.0.0"), expectedRevision: revision(dir) }), "forbidden");
  });
  await test("stale and concurrent pointer updates are rejected", async () => {
    const dir = fixture();
    const a = filesystemAdapter(dir, { canPublish: true });
    await rejects(a.publishVersion({ ...release("1.1.0", "1.0.0"), expectedRevision: null }), "conflict");
    const competing = serialize({ ...current, release_notes: "Another publisher updated this pointer." });
    const b = filesystemAdapter(dir, { canPublish: true, hooks: { beforePointer: () => writeFileSync(join(dir, "CURRENT.json"), competing) } });
    await rejects(b.publishVersion({ ...release("1.1.0", "1.0.0"), expectedRevision: revision(dir) }), "conflict");
    assert.deepEqual(readFileSync(join(dir, "CURRENT.json")), competing);
  });
  await test("rollback verifies and reactivates an earlier version", async () => {
    const dir = fixture();
    const a = filesystemAdapter(dir, { canPublish: true });
    await a.publishVersion({ ...release("1.1.0", "1.0.0"), expectedRevision: revision(dir) });
    const pointerBytes = makePointer(readFileSync(join(dir, "v1.0.0/manifest.json")), {
      published_by: "brand-owner@example.com", published_at: "2026-12-26T19:00:00Z", previous_version: "1.1.0",
    });
    await a.publishVersion({ rollback: true, pointerBytes, expectedRevision: revision(dir) });
    assert.equal((await consume(a, { brandId: BRAND })).pin.version, "1.0.0");
  });
  await test("command line verifies the fixture and exits nonzero on failure", () => {
    const dir = fixture();
    const run = () => spawnSync(process.execPath, [join(ROOT, "scripts/brand_pack.mjs"), "verify", dir], { encoding: "utf8" });
    assert.equal(run().status, 0);
    unlinkSync(join(dir, "v1.0.0/manifest.json"));
    const bad = run();
    assert.equal(bad.status, 1);
    assert.match(bad.stderr, /missing_file/);
  });
  await test("sp brand-pack pack and verify CLI happy path, pinned version, and upgrade flow", () => {
    const src = join(scratch, "cli-src-v1");
    const out = join(scratch, "cli-out-brand");
    cpSync(join(FIX, BRAND, "v1.0.0"), src, { recursive: true });
    unlinkSync(join(src, "manifest.json"));

    const pack1 = spawnSync(
      process.execPath,
      [
        join(ROOT, "bin/sp.mjs"),
        "brand-pack",
        "pack",
        src,
        "--brand-id",
        "acme-lab",
        "--version",
        "1.0.0",
        "--out",
        out,
        "--published-by",
        "owner@acme.example",
        "--published-at",
        "2026-12-26T20:00:00Z",
        "--json",
      ],
      { encoding: "utf8" },
    );
    assert.equal(pack1.status, 0, pack1.stderr);
    const p1 = JSON.parse(pack1.stdout);
    assert.equal(p1.status, "packed");
    assert.equal(p1.brand_id, "acme-lab");
    assert.equal(p1.version, "1.0.0");
    assert.match(p1.manifest_sha256, /^[0-9a-f]{64}$/);

    // Verify active CURRENT.json
    const ver1 = spawnSync(
      process.execPath,
      [join(ROOT, "bin/sp.mjs"), "brand-pack", "verify", out, "--brand-id", "acme-lab", "--json"],
      { encoding: "utf8" },
    );
    assert.equal(ver1.status, 0, ver1.stderr);
    const v1 = JSON.parse(ver1.stdout);
    assert.equal(v1.status, "verified");
    assert.equal(v1.mode, "current");
    assert.equal(v1.manifest_sha256, p1.manifest_sha256);

    // Upgrade to v1.0.1 with --previous-version 1.0.0
    const src2 = join(scratch, "cli-src-v2");
    cpSync(src, src2, { recursive: true });
    writeFileSync(join(src2, "css/theme.css"), readFileSync(join(src2, "css/theme.css"), "utf8") + "\n/* v1.0.1 */\n");
    const pack2 = spawnSync(
      process.execPath,
      [
        join(ROOT, "bin/sp.mjs"),
        "brand-pack",
        "pack",
        src2,
        "--brand-id",
        "acme-lab",
        "--version",
        "1.0.1",
        "--previous-version",
        "1.0.0",
        "--release-notes",
        "Update theme comment.",
        "--out",
        out,
        "--published-by",
        "owner@acme.example",
        "--published-at",
        "2026-12-26T20:05:00Z",
        "--json",
      ],
      { encoding: "utf8" },
    );
    assert.equal(pack2.status, 0, pack2.stderr);
    const p2 = JSON.parse(pack2.stdout);
    assert.equal(p2.version, "1.0.1");
    assert.equal(p2.previous_version, "1.0.0");

    // Verify active v1.0.1
    const ver2 = spawnSync(
      process.execPath,
      [join(ROOT, "bin/sp.mjs"), "brand-pack", "verify", out, "--json"],
      { encoding: "utf8" },
    );
    assert.equal(ver2.status, 0, ver2.stderr);
    const v2 = JSON.parse(ver2.stdout);
    assert.equal(v2.version, "1.0.1");
    assert.equal(v2.previous_version, "1.0.0");

    // Verify pinned earlier v1.0.0 by --version and --manifest-sha256
    const verPin = spawnSync(
      process.execPath,
      [
        join(ROOT, "bin/sp.mjs"),
        "brand-pack",
        "verify",
        out,
        "--brand-id",
        "acme-lab",
        "--version",
        "1.0.0",
        "--manifest-sha256",
        p1.manifest_sha256,
        "--json",
      ],
      { encoding: "utf8" },
    );
    assert.equal(verPin.status, 0, verPin.stderr);
    const vp = JSON.parse(verPin.stdout);
    assert.equal(vp.mode, "pinned-hash");
    assert.equal(vp.version, "1.0.0");
  });

  await test("sp brand-pack verify fails closed on single-byte tamper, CURRENT mismatch, extra file, and missing file", () => {
    const dir = fixture();
    const runVerify = (target) =>
      spawnSync(process.execPath, [join(ROOT, "bin/sp.mjs"), "brand-pack", "verify", target, "--json"], { encoding: "utf8" });

    // 1. Single-byte tamper (same byte length, different SHA-256)
    const tampered = join(scratch, "cli-tamper-byte");
    cpSync(dir, tampered, { recursive: true });
    const cssPath = join(tampered, "v1.0.0/css/theme.css");
    const cssBuf = Buffer.from(readFileSync(cssPath));
    cssBuf[0] = cssBuf[0] === 0x2f ? 0x20 : 0x2f;
    writeFileSync(cssPath, cssBuf);
    const rTamper = runVerify(tampered);
    assert.equal(rTamper.status, 1);
    assert.equal(JSON.parse(rTamper.stderr).code, "hash_mismatch");

    // 2. CURRENT.json manifest_sha256 mismatch
    const badPtr = join(scratch, "cli-bad-pointer");
    cpSync(dir, badPtr, { recursive: true });
    const ptr = json(join(badPtr, "CURRENT.json"));
    ptr.manifest_sha256 = "0".repeat(64);
    writeFileSync(join(badPtr, "CURRENT.json"), serialize(ptr));
    const rPtr = runVerify(badPtr);
    assert.equal(rPtr.status, 1);
    assert.equal(JSON.parse(rPtr.stderr).code, "hash_mismatch");

    // 3. Unexpected extra file
    const extraDir = join(scratch, "cli-extra-file");
    cpSync(dir, extraDir, { recursive: true });
    writeFileSync(join(extraDir, "v1.0.0/tokens/extra.json"), "{}\n");
    const rExtra = runVerify(extraDir);
    assert.equal(rExtra.status, 1);
    assert.equal(JSON.parse(rExtra.stderr).code, "unlisted_file");

    // 4. Missing file
    const missingDir = join(scratch, "cli-missing-file");
    cpSync(dir, missingDir, { recursive: true });
    unlinkSync(join(missingDir, "v1.0.0/guidelines/design.md"));
    const rMissing = runVerify(missingDir);
    assert.equal(rMissing.status, 1);
    assert.equal(JSON.parse(rMissing.stderr).code, "missing_file");
  });

  await test("sp brand-pack pack rejects path traversal and escaping symlinks", () => {
    const src = join(scratch, "cli-symlink-src");
    cpSync(join(FIX, BRAND, "v1.0.0"), src, { recursive: true });
    unlinkSync(join(src, "manifest.json"));
    symlinkSync(join(ROOT, "package.json"), join(src, "tokens/escape.json"));
    const rSym = spawnSync(
      process.execPath,
      [
        join(ROOT, "bin/sp.mjs"),
        "brand-pack",
        "pack",
        src,
        "--brand-id",
        "acme-lab",
        "--version",
        "1.0.0",
        "--out",
        join(scratch, "cli-symlink-out"),
      ],
      { encoding: "utf8" },
    );
    assert.equal(rSym.status, 1);
    assert.match(rSym.stderr, /invalid_path/);
  });

  await test("CLI help prints Brand Pack usage to stdout and exits successfully", async () => {
    const { spawnSync } = await import("node:child_process");
    for (const args of [["brand-pack", "--help"], ["brand-pack", "pack", "--help"], ["brand-pack", "verify", "--help"]]) {
      const r = spawnSync(process.execPath, [join(ROOT, "bin/sp.mjs"), ...args], { encoding: "utf8" });
      assert.equal(r.status, 0, args.join(" "));
      assert.match(r.stdout, /Usage: sp brand-pack/);
      assert.equal(r.stderr, "");
    }
  });

  await test("skill is discoverable and documentation follows copy rules", () => {
    const skill = getSkill(ROOT, "brand-pack-sync");
    assert.equal(skill.meta.name, "brand-pack-sync");
    assert.ok(skill.content.includes(RECEIPT_RULE));
    for (const p of ["docs/brand-pack-spec.md", "docs/adr/0018-brand-pack-distribution.md", "skills/brand-pack-sync/SKILL.md", "schemas/brand-pack-current.schema.json", "schemas/brand-pack-manifest.schema.json"]) {
      if (p.startsWith("docs/adr/") && !existsSync(join(ROOT, p))) continue;
      const text = readFileSync(join(ROOT, p), "utf8");
      assert.equal(/[\u2013\u2014]/u.test(text), false, p);
      assert.equal(/\p{Extended_Pictographic}/u.test(text), false, p);
    }
  });
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
console.log("\n" + passed + " passed, " + failed + " failed");
if (failed) process.exitCode = 1;
