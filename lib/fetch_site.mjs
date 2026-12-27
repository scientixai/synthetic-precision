/* ============================================================
   Synthetic Precision brand intake: fetch a public website's
   HTML and the stylesheets it links, for extractCssSignals.

   This is the one place the engine's tooling makes a network
   request, and only when a person or agent names a URL to read.

   Guard, applied to the first URL, every redirect hop BEFORE it
   is requested, and every stylesheet:
     - http and https only
     - the host must not be a loopback, private, link-local,
       carrier-grade NAT, or otherwise reserved address, in any
       IPv4 or IPv6 spelling (node:net BlockList, not a regex)
     - a host name must not resolve to any such address
   Limits: 5 redirects, 12 stylesheets, 3 MB per response (read
   as a stream and aborted at the cap), 10 s per request.
   Nothing fetched is executed or stored.

   Residual risk, stated plainly: the address is checked and then
   fetched in two steps, so a DNS server that answers differently
   the second time could still steer a request. Closing that
   needs connection pinning, which Node's built-in fetch does not
   expose without a dependency.
   ============================================================ */

import { createHash } from "node:crypto";
import { BlockList, isIP } from "node:net";
import { lookup } from "node:dns/promises";
import { stylesFromHtml, importsFromCss } from "./css_signals.mjs";

const MAX_BYTES = 3 * 1024 * 1024;
const MAX_SHEETS = 12;
const MAX_REDIRECTS = 5;
const TIMEOUT_MS = 10000;

const blocked = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24],
  ["224.0.0.0", 4], ["240.0.0.0", 4],
]) blocked.addSubnet(net, bits, "ipv4");
/* The translation and tunnel ranges (64:ff9b:1::/48, 2001::/32, 2002::/16,
   ::ffff:0:0:0/96) can carry a private IPv4 address inside a global-looking
   IPv6 one, so they are refused whole. */
for (const [net, bits] of [
  ["::", 128], ["::1", 128], ["::ffff:0:0:0", 96], ["64:ff9b::", 96], ["64:ff9b:1::", 48], ["100::", 64], ["2001::", 32], ["2001:db8::", 32],
  ["2002::", 16], ["fc00::", 7], ["fe80::", 10], ["fec0::", 10], ["ff00::", 8],
]) blocked.addSubnet(net, bits, "ipv6");

/* Expand an IPv6 literal to its eight 16-bit groups, or null. */
function ipv6Groups(ip) {
  let text = ip.split("%")[0];
  const v4 = /(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(text);
  if (v4) text = text.slice(0, v4.index) + ((Number(v4[1]) << 8) | Number(v4[2])).toString(16) + ":" + ((Number(v4[3]) << 8) | Number(v4[4])).toString(16);
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const fill = halves.length === 2 ? 8 - head.length - tail.length : 0;
  if (fill < 0) return null;
  const groups = [...head, ...Array(fill).fill("0"), ...tail].map((g) => parseInt(g, 16));
  return groups.length === 8 && groups.every((g) => Number.isInteger(g) && g >= 0 && g <= 0xffff) ? groups : null;
}

/* True for any address this tool must not reach, in any spelling. An
   IPv6 address that embeds an IPv4 address (mapped ::ffff:a.b.c.d or
   compatible ::a.b.c.d) is judged by the IPv4 address it carries. */
export function isBlockedAddress(address) {
  const ip = String(address).replace(/^\[|\]$/g, "");
  const family = isIP(ip);
  if (family === 4) return blocked.check(ip, "ipv4");
  if (family !== 6) return true; /* not an address at all */
  if (blocked.check(ip, "ipv6")) return true;
  const g = ipv6Groups(ip);
  if (!g) return true;
  if (g.slice(0, 5).every((x) => x === 0) && (g[5] === 0 || g[5] === 0xffff)) {
    return blocked.check([g[6] >> 8, g[6] & 255, g[7] >> 8, g[7] & 255].join("."), "ipv4");
  }
  return false;
}

const INTERNAL_NAME = /^(?:localhost|.*\.localhost|.*\.local|.*\.internal|.*\.lan|.*\.home\.arpa)$/i;

/* Synchronous half of the guard: scheme and literal addresses. */
export function assertPublicUrl(input) {
  let url;
  try { url = new URL(input); } catch { throw new Error(`Not a URL: ${input}`); }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error(`Only http and https URLs are read; got ${url.protocol}`);
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (!host || INTERNAL_NAME.test(host) || (isIP(host) && isBlockedAddress(host))) throw new Error(`Refusing to read a private or loopback address: ${url.hostname}`);
  return url;
}

/* Asynchronous half: a name must not resolve to a blocked address. */
async function assertPublicHost(url) {
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host)) return;
  let addresses;
  try { addresses = await lookup(host, { all: true }); } catch { throw new Error(`Could not resolve ${host}`); }
  if (!addresses.length || addresses.some((a) => isBlockedAddress(a.address))) throw new Error(`Refusing to read a private or loopback address: ${host} resolves to one`);
}

async function readCapped(res) {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BYTES) { await reader.cancel(); throw new Error(`Response is larger than ${MAX_BYTES} bytes`); }
    chunks.push(value);
  }
  const buf = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) { buf.set(c, offset); offset += c.byteLength; }
  return new TextDecoder().decode(buf);
}

async function fetchText(input) {
  let url = assertPublicUrl(input);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      await assertPublicHost(url);
      const res = await fetch(url.href, { signal: controller.signal, redirect: "manual", headers: { "user-agent": "synthetic-precision-brand-intake", accept: "text/html,text/css,*/*;q=0.5" } });
      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get("location");
        if (!location) throw new Error(`${url.href} redirected without a location`);
        url = assertPublicUrl(new URL(location, url).href); /* checked before it is requested */
        continue;
      }
      if (!res.ok) throw new Error(`${url.href} answered ${res.status}`);
      return { text: await readCapped(res), finalUrl: url.href };
    }
    throw new Error(`More than ${MAX_REDIRECTS} redirects`);
  } finally {
    clearTimeout(timer);
  }
}

/* url -> { css, source } where source records what was read and what failed. */
/* One hash over what was read, in reading order: the page HTML, then each
   stylesheet. Computed over the decoded text as UTF-8. It lets a later
   reader tell whether the site still serves what a theme was derived from;
   it does not prove the content to anyone who did not fetch it. */
export function contentHashOf(pageText, sheetTexts = []) {
  const hash = createHash("sha256");
  hash.update(String(pageText), "utf8");
  for (const css of sheetTexts) { hash.update("\n", "utf8"); hash.update(String(css), "utf8"); }
  return `sha256:${hash.digest("hex")}`;
}

/* Stylesheets are read breadth first: the page's linked sheets, then the
   @import targets of its inline styles, then the @import targets of each
   sheet as it is read. Every one goes through the same fetch (public-URL
   guard, redirect checks, size cap), and the sheet cap counts them all.
   options.fetchText replaces the network for tests. */
export async function fetchSiteCss(input, options = {}) {
  const read = options.fetchText ?? fetchText;
  const page = await read(input);
  const found = stylesFromHtml(page.text, page.finalUrl);
  const sheets = [];
  const failed = [];
  const queue = found.links.map((url) => ({ url }));
  const seen = new Set(found.links);
  const fetchedUrls = new Set();
  const enqueue = (urls, importedFrom) => { for (const url of urls) if (!seen.has(url)) { seen.add(url); queue.push({ url, importedFrom }); } };
  enqueue(importsFromCss(found.inline, page.finalUrl), page.finalUrl);
  let attempted = 0;
  while (queue.length && attempted < MAX_SHEETS) {
    const { url, importedFrom } = queue.shift();
    if (fetchedUrls.has(url)) continue;
    attempted++;
    fetchedUrls.add(url);
    try {
      const sheet = await read(url);
      if (sheet.finalUrl) { seen.add(sheet.finalUrl); fetchedUrls.add(sheet.finalUrl); }
      sheets.push({ url, bytes: sheet.text.length, css: sheet.text, ...(importedFrom ? { importedFrom } : {}) });
      enqueue(importsFromCss(sheet.text, sheet.finalUrl ?? url), url);
    } catch (e) {
      failed.push({ url, error: e.message });
    }
  }
  const contentSha256 = contentHashOf(page.text, sheets.map((s) => s.css));
  const retrievedAt = new Date().toISOString();
  return {
    css: [found.inline, ...sheets.map((s) => s.css)].join("\n"),
    source: {
      url: page.finalUrl,
      retrievedAt,
      contentSha256,
      citation: { kind: "website", title: found.title ?? page.finalUrl, uri: page.finalUrl, retrievedAt, contentSha256 },
      title: found.title,
      themeColor: found.themeColor,
      stylesheetsRead: sheets.map((s) => ({ url: s.url, bytes: s.bytes, ...(s.importedFrom ? { importedFrom: s.importedFrom } : {}) })),
      stylesheetsFailed: failed,
      stylesheetsSkipped: queue.length,
      inlineStyleBytes: found.inline.length,
    },
  };
}
