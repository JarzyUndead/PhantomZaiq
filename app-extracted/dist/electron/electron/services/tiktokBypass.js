"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// ../../../AppData/Local/Temp/opencode/orig-zaiq-src/electron/services/tiktokBypass.ts
var tiktokBypass_exports = {};
__export(tiktokBypass_exports, {
  TikTokBypass: () => TikTokBypass
});
module.exports = __toCommonJS(tiktokBypass_exports);
var import_node_child_process = require("node:child_process");
var import_node_fs = require("node:fs");
var import_node_http = __toESM(require("node:http"));
var import_node_https = __toESM(require("node:https"));
var import_node_net = __toESM(require("node:net"));
var import_node_path = __toESM(require("node:path"));
var import_node_tls = __toESM(require("node:tls"));
var REG_INTERNET_SETTINGS = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings";
var BROWSER_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Safari/537.36";
var BATCH_SIZE = 80;
var TRACE_CONCURRENCY = 60;
var TIKTOK_PROBE_CONCURRENCY = 16;
var TARGET_POOL = 1;
var DISCOVERY_BUDGET_MS = 42e3;
var HEALTH_INTERVAL_MS = 5e3;
var HEALTH_FAIL_LIMIT = 2;
var CACHE_TTL_MS = 12 * 60 * 60 * 1e3;
var MAX_CACHE_NODES = 10;
var MAX_SOURCE_BYTES = 6 * 1024 * 1024;
var TIKTOK_DOMAINS = [
  "tiktok.com",
  "tiktokv.com",
  "tiktokv.us",
  "tiktokv.eu",
  "tiktokcdn.com",
  "tiktokcdn-us.com",
  "tiktokcdn-eu.com",
  "tiktokcdn-in.com",
  "tiktokrow-cdn.com",
  "tiktokstaticb.com",
  "tiktokapis.com",
  "tiktokvapp.com",
  "tiktokshop.com",
  "tiktokglobalshop.com",
  "tiktokmusic.me",
  "tiktokw.us",
  "tiktokw.eu",
  "tiktokd.net",
  "tiktokd.org",
  "ttwstatic.com",
  "ttlstatic.com",
  "ttlivecdn.com",
  "muscdn.com",
  "musical.ly",
  "tik-tokapi.com",
  "tiktok.ru",
  "byteoversea.com",
  "byteoversea.net",
  "byteintl.com",
  "byteintl.net",
  "byteintlapi.com",
  "byteintlstatic.com",
  "ibytedtos.com",
  "ibyteimg.com"
];
var PRIMARY_SOURCES = [
  "https://raw.githubusercontent.com/0xRadikal/Free-v2ray-Configs/main/top100.txt",
  "https://raw.githubusercontent.com/0xRadikal/Free-v2ray-Configs/main/verified/configs.txt",
  "https://raw.githubusercontent.com/igareck/vpn-configs-for-russia/main/BLACK_VLESS_RUS.txt",
  "https://raw.githubusercontent.com/igareck/vpn-configs-for-russia/main/BLACK_VLESS_RUS_mobile.txt",
  "https://raw.githubusercontent.com/MhdiTaheri/V2rayCollector/main/sub/vless",
  "https://raw.githubusercontent.com/MhdiTaheri/V2rayCollector/main/sub/trojan",
  "https://raw.githubusercontent.com/peasoft/NoMoreWalls/master/list_raw.txt",
  "https://raw.githubusercontent.com/ripaojiedian/freenode/main/sub",
  "https://raw.githubusercontent.com/Pawdroid/Free-servers/main/sub",
  "https://raw.githubusercontent.com/freefq/free/master/v2"
];
var FALLBACK_SOURCES = [
  "https://raw.githubusercontent.com/0xRadikal/Free-v2ray-Configs/main/fast/configs.txt",
  "https://raw.githubusercontent.com/igareck/vpn-configs-for-russia/main/BLACK_SS+All_RUS.txt",
  "https://raw.githubusercontent.com/ermaozi/get_subscribe/main/subscribe/v2ray.txt",
  "https://raw.githubusercontent.com/ts-sf/fly/main/v2",
  "https://raw.githubusercontent.com/roosterkid/openproxylist/main/V2RAY_BASE64.txt",
  "https://raw.githubusercontent.com/mahdibland/ShadowsocksAggregator/master/Eternity.txt",
  "https://raw.githubusercontent.com/MhdiTaheri/V2rayCollector/main/sub/vmess",
  "https://raw.githubusercontent.com/ALIILAPRO/v2rayNG-Config/main/sub.txt"
];
var BOOTSTRAP_URIS = [
  "vless://652c1a22-1b2a-42f0-8b01-16de5ca99da3@82.153.62.170:52014?security=reality&type=tcp&sni=cloudflare.com&fp=chrome&flow=xtls-rprx-vision&sid=d4b7e8c1a9f2b3e5&pbk=JUkCK2CiHZ92Em3r49FEwQ8HXflDOnPXYWnrSmDG22s&encryption=none#bootstrap-de",
  "vless://652c1a22-1b2a-42f0-8b01-16de5ca99da3@82.23.165.25:52014?security=reality&type=tcp&sni=cloudflare.com&fp=random&flow=xtls-rprx-vision&sid=d4b7e8c1a9f2b3e5&pbk=JUkCK2CiHZ92Em3r49FEwQ8HXflDOnPXYWnrSmDG22s#bootstrap-nl",
  "vless://652c1a22-1b2a-42f0-8b01-16de5ca99da3@178.93.91.7:52014?security=reality&type=tcp&sni=cloudflare.com&fp=chrome&flow=xtls-rprx-vision&sid=d4b7e8c1a9f2b3e5&pbk=JUkCK2CiHZ92Em3r49FEwQ8HXflDOnPXYWnrSmDG22s&encryption=none#bootstrap-fr",
  "vless://652c1a22-1b2a-42f0-8b01-16de5ca99da3@87.83.1.25:52014?security=reality&type=tcp&sni=cloudflare.com&fp=chrome&flow=xtls-rprx-vision&sid=d4b7e8c1a9f2b3e5&pbk=JUkCK2CiHZ92Em3r49FEwQ8HXflDOnPXYWnrSmDG22s&encryption=none#bootstrap-gb",
  "vless://652c1a22-1b2a-42f0-8b01-16de5ca99da3@82.153.233.70:52014?&security=reality&flow=xtls-rprx-vision&pbk=JUkCK2CiHZ92Em3r49FEwQ8HXflDOnPXYWnrSmDG22s&sid=d4b7e8c1a9f2b3e5&fp=random&sni=cloudflare.com&type=tcp&headerType=none&host=cloudflare.com&path=%2F#bootstrap-ch",
  "vless://1cb82b51-4949-4f59-93b7-d51052454c9a@4263735de24626gem.garluma.ir:3391?fp=chrome&headerType=none&security=reality&alpn=h2&type=tcp&sid=9791feaccc1ca4d8&encryption=none&pbk=UOa0v_JpSPRPMO6ABMM7tIir-GclotOVfnbI2WqJGVE&spx=%2F&sni=www.hetzner.com#bootstrap-de2",
  "vless://652c1a22-1b2a-42f0-8b01-16de5ca99da3@45.43.192.70:52014?&security=reality&flow=xtls-rprx-vision&pbk=JUkCK2CiHZ92Em3r49FEwQ8HXflDOnPXYWnrSmDG22s&sid=d4b7e8c1a9f2b3e5&fp=random&sni=cloudflare.com&type=tcp&headerType=none&host=cloudflare.com&path=%2F#bootstrap-us1",
  "vless://652c1a22-1b2a-42f0-8b01-16de5ca99da3@176.116.34.16:52014?&security=reality&flow=xtls-rprx-vision&pbk=JUkCK2CiHZ92Em3r49FEwQ8HXflDOnPXYWnrSmDG22s&sid=d4b7e8c1a9f2b3e5&fp=random&sni=cloudflare.com&type=tcp&headerType=none&host=cloudflare.com&path=%2F#bootstrap-us2"
];
var COUNTRY_NAMES = {
  DE: "\u0413\u0435\u0440\u043C\u0430\u043D\u0438\u044F",
  NL: "\u041D\u0438\u0434\u0435\u0440\u043B\u0430\u043D\u0434\u044B",
  US: "\u0421\u0428\u0410",
  GB: "\u0412\u0435\u043B\u0438\u043A\u043E\u0431\u0440\u0438\u0442\u0430\u043D\u0438\u044F",
  PL: "\u041F\u043E\u043B\u044C\u0448\u0430",
  FR: "\u0424\u0440\u0430\u043D\u0446\u0438\u044F",
  FI: "\u0424\u0438\u043D\u043B\u044F\u043D\u0434\u0438\u044F",
  SE: "\u0428\u0432\u0435\u0446\u0438\u044F",
  CH: "\u0428\u0432\u0435\u0439\u0446\u0430\u0440\u0438\u044F",
  AT: "\u0410\u0432\u0441\u0442\u0440\u0438\u044F",
  IT: "\u0418\u0442\u0430\u043B\u0438\u044F",
  ES: "\u0418\u0441\u043F\u0430\u043D\u0438\u044F",
  CA: "\u041A\u0430\u043D\u0430\u0434\u0430",
  JP: "\u042F\u043F\u043E\u043D\u0438\u044F",
  SG: "\u0421\u0438\u043D\u0433\u0430\u043F\u0443\u0440",
  TR: "\u0422\u0443\u0440\u0446\u0438\u044F",
  KZ: "\u041A\u0430\u0437\u0430\u0445\u0441\u0442\u0430\u043D",
  UA: "\u0423\u043A\u0440\u0430\u0438\u043D\u0430",
  CZ: "\u0427\u0435\u0445\u0438\u044F",
  RO: "\u0420\u0443\u043C\u044B\u043D\u0438\u044F",
  LT: "\u041B\u0438\u0442\u0432\u0430",
  LV: "\u041B\u0430\u0442\u0432\u0438\u044F",
  EE: "\u042D\u0441\u0442\u043E\u043D\u0438\u044F",
  NO: "\u041D\u043E\u0440\u0432\u0435\u0433\u0438\u044F",
  DK: "\u0414\u0430\u043D\u0438\u044F",
  BE: "\u0411\u0435\u043B\u044C\u0433\u0438\u044F",
  IE: "\u0418\u0440\u043B\u0430\u043D\u0434\u0438\u044F",
  PT: "\u041F\u043E\u0440\u0442\u0443\u0433\u0430\u043B\u0438\u044F",
  GR: "\u0413\u0440\u0435\u0446\u0438\u044F",
  BG: "\u0411\u043E\u043B\u0433\u0430\u0440\u0438\u044F",
  HU: "\u0412\u0435\u043D\u0433\u0440\u0438\u044F",
  HK: "\u0413\u043E\u043D\u043A\u043E\u043D\u0433",
  KR: "\u042E\u0436\u043D\u0430\u044F \u041A\u043E\u0440\u0435\u044F",
  IN: "\u0418\u043D\u0434\u0438\u044F",
  BR: "\u0411\u0440\u0430\u0437\u0438\u043B\u0438\u044F",
  AU: "\u0410\u0432\u0441\u0442\u0440\u0430\u043B\u0438\u044F",
  IL: "\u0418\u0437\u0440\u0430\u0438\u043B\u044C",
  AE: "\u041E\u0410\u042D",
  MD: "\u041C\u043E\u043B\u0434\u043E\u0432\u0430",
  RS: "\u0421\u0435\u0440\u0431\u0438\u044F",
  SK: "\u0421\u043B\u043E\u0432\u0430\u043A\u0438\u044F",
  SI: "\u0421\u043B\u043E\u0432\u0435\u043D\u0438\u044F",
  HR: "\u0425\u043E\u0440\u0432\u0430\u0442\u0438\u044F",
  MX: "\u041C\u0435\u043A\u0441\u0438\u043A\u0430",
  AR: "\u0410\u0440\u0433\u0435\u043D\u0442\u0438\u043D\u0430",
  CL: "\u0427\u0438\u043B\u0438",
  ID: "\u0418\u043D\u0434\u043E\u043D\u0435\u0437\u0438\u044F",
  VN: "\u0412\u044C\u0435\u0442\u043D\u0430\u043C",
  TH: "\u0422\u0430\u0438\u043B\u0430\u043D\u0434",
  MY: "\u041C\u0430\u043B\u0430\u0439\u0437\u0438\u044F",
  PH: "\u0424\u0438\u043B\u0438\u043F\u043F\u0438\u043D\u044B",
  TW: "\u0422\u0430\u0439\u0432\u0430\u043D\u044C"
};
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function offState() {
  return {
    phase: "off",
    enabled: false,
    country: null,
    countryName: null,
    latencyMs: null,
    poolSize: 0,
    checked: 0,
    error: null,
    updatedAt: (/* @__PURE__ */ new Date()).toISOString()
  };
}
function countryName(code) {
  return COUNTRY_NAMES[code.toUpperCase()] ?? code.toUpperCase();
}
function sleep(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}
function killProcess(proc) {
  if (proc === null) return;
  try {
    proc.kill();
  } catch {
  }
}
function decodeBase64Loose(text) {
  try {
    const normalized = text.replace(/-/g, "+").replace(/_/g, "/").replace(/\s+/g, "");
    return Buffer.from(normalized, "base64").toString("utf8");
  } catch {
    return "";
  }
}
function decodeHtmlEntities(text) {
  return text.replace(/&amp;/g, "&").replace(/&#38;/g, "&");
}
function extractUris(text) {
  let data = text;
  if (!data.includes("://")) {
    const decoded = decodeBase64Loose(data);
    if (decoded.includes("://")) data = decoded;
  }
  data = decodeHtmlEntities(data);
  const result = [];
  const re = /(?:vless|vmess|trojan|ss):\/\/[^\s"'<>]+/g;
  let match = null;
  while ((match = re.exec(data)) !== null) {
    const uri = match[0];
    if (uri) result.push(uri);
  }
  return result;
}
function asNet(value) {
  const lower = value.trim().toLowerCase();
  if (lower === "tcp" || lower === "ws" || lower === "grpc" || lower === "xhttp") return lower;
  if (lower === "httpupgrade" || lower === "splithttp") return "xhttp";
  return null;
}
function asSecurity(value, fallback) {
  const lower = value.trim().toLowerCase();
  if (lower === "") return fallback;
  if (lower === "none" || lower === "tls" || lower === "reality") return lower;
  return null;
}
function parseUrlNode(cleaned, scheme) {
  try {
    const url = new URL(cleaned);
    const host = url.hostname;
    const port = Number(url.port || "443");
    if (!host || !Number.isInteger(port) || port <= 0 || port > 65535) return null;
    let username = "";
    try {
      username = decodeURIComponent(url.username);
    } catch {
      username = url.username;
    }
    if (!username) return null;
    const params = Object.fromEntries(url.searchParams.entries());
    const net2 = asNet(params["type"] ?? params["net"] ?? "tcp");
    if (net2 === null) return null;
    const security = asSecurity(params["security"] ?? "", scheme === "trojan" ? "tls" : "none");
    if (security === null) return null;
    const publicKey = params["pbk"] ?? "";
    if (security === "reality" && publicKey.length === 0) return null;
    const sni = params["sni"] ?? params["peer"] ?? host;
    const flowRaw = params["flow"] ?? "";
    const flow = scheme === "vless" && net2 === "tcp" && (flowRaw === "xtls-rprx-vision" || flowRaw === "xtls-rprx-vision-udp443") ? flowRaw : "";
    let name = "";
    try {
      name = decodeURIComponent((url.hash || "").slice(1));
    } catch {
      name = (url.hash || "").slice(1);
    }
    return {
      uri: cleaned,
      scheme,
      name,
      host,
      port,
      uuid: username,
      password: username,
      method: "",
      net: net2,
      security,
      sni,
      fingerprint: params["fp"] && params["fp"].length > 0 ? params["fp"] : "chrome",
      publicKey,
      shortId: params["sid"] ?? "",
      spiderX: params["spx"] ?? "",
      flow,
      wsPath: params["path"] && params["path"].length > 0 ? params["path"] : "/",
      wsHost: params["host"] && params["host"].length > 0 ? params["host"] : host,
      grpcService: params["serviceName"] ?? "",
      alterId: 0,
      vmessSecurity: "auto"
    };
  } catch {
    return null;
  }
}
function parseVmess(cleaned) {
  const payload = decodeBase64Loose(cleaned.slice("vmess://".length));
  if (!payload) return null;
  let parsed;
  try {
    parsed = JSON.parse(payload);
  } catch {
    return null;
  }
  if (!isRecord(parsed)) return null;
  const host = typeof parsed["add"] === "string" ? parsed["add"].trim() : "";
  const port = Number(parsed["port"]);
  const id = typeof parsed["id"] === "string" ? parsed["id"].trim() : "";
  if (!host || !id || !Number.isInteger(port) || port <= 0 || port > 65535) return null;
  const net2 = asNet(typeof parsed["net"] === "string" ? parsed["net"] : "tcp");
  if (net2 === null) return null;
  const tlsOn = typeof parsed["tls"] === "string" && parsed["tls"].toLowerCase() === "tls";
  const hostHeader = typeof parsed["host"] === "string" ? parsed["host"] : "";
  const sniRaw = typeof parsed["sni"] === "string" ? parsed["sni"] : "";
  const pathRaw = typeof parsed["path"] === "string" ? parsed["path"] : "";
  const fpRaw = typeof parsed["fp"] === "string" ? parsed["fp"] : "";
  const scyRaw = typeof parsed["scy"] === "string" ? parsed["scy"] : "";
  return {
    uri: cleaned,
    scheme: "vmess",
    name: typeof parsed["ps"] === "string" ? parsed["ps"] : "",
    host,
    port,
    uuid: id,
    password: "",
    method: "",
    net: net2,
    security: tlsOn ? "tls" : "none",
    sni: sniRaw.length > 0 ? sniRaw : hostHeader.length > 0 ? hostHeader : host,
    fingerprint: fpRaw.length > 0 ? fpRaw : "chrome",
    publicKey: "",
    shortId: "",
    spiderX: "",
    flow: "",
    wsPath: pathRaw.length > 0 ? pathRaw : "/",
    wsHost: hostHeader.length > 0 ? hostHeader : host,
    grpcService: pathRaw,
    alterId: Number(parsed["aid"] ?? 0) || 0,
    vmessSecurity: scyRaw.length > 0 ? scyRaw : "auto"
  };
}
function parseSs(cleaned) {
  const withoutScheme = cleaned.slice("ss://".length);
  const hashIndex = withoutScheme.indexOf("#");
  const namePart = hashIndex >= 0 ? withoutScheme.slice(hashIndex + 1) : "";
  const main = hashIndex >= 0 ? withoutScheme.slice(0, hashIndex) : withoutScheme;
  const queryIndex = main.indexOf("?");
  const body = queryIndex >= 0 ? main.slice(0, queryIndex) : main;
  const atIndex = body.lastIndexOf("@");
  if (atIndex <= 0) return null;
  const userPart = body.slice(0, atIndex);
  const hostPart = body.slice(atIndex + 1);
  const colonIndex = hostPart.lastIndexOf(":");
  if (colonIndex <= 0) return null;
  const host = hostPart.slice(0, colonIndex).replace(/^\[|\]$/g, "");
  const port = Number(hostPart.slice(colonIndex + 1));
  if (!host || !Number.isInteger(port) || port <= 0 || port > 65535) return null;
  let method = "";
  let password = "";
  let decodedUser = userPart;
  try {
    decodedUser = decodeURIComponent(userPart);
  } catch {
    decodedUser = userPart;
  }
  if (decodedUser.includes(":")) {
    const idx = decodedUser.indexOf(":");
    method = decodedUser.slice(0, idx);
    password = decodedUser.slice(idx + 1);
  } else {
    const decoded = decodeBase64Loose(decodedUser);
    const idx = decoded.indexOf(":");
    if (idx <= 0) return null;
    method = decoded.slice(0, idx);
    password = decoded.slice(idx + 1);
  }
  if (!method || !password) return null;
  let name = "";
  try {
    name = decodeURIComponent(namePart);
  } catch {
    name = namePart;
  }
  return {
    uri: cleaned,
    scheme: "ss",
    name,
    host,
    port,
    uuid: "",
    password,
    method,
    net: "tcp",
    security: "none",
    sni: "",
    fingerprint: "",
    publicKey: "",
    shortId: "",
    spiderX: "",
    flow: "",
    wsPath: "/",
    wsHost: host,
    grpcService: "",
    alterId: 0,
    vmessSecurity: "auto"
  };
}
function parseNode(rawUri) {
  const cleaned = decodeHtmlEntities(rawUri).trim();
  const schemeMatch = /^([a-z0-9+.-]+):\/\//i.exec(cleaned);
  if (schemeMatch === null) return null;
  const scheme = (schemeMatch[1] ?? "").toLowerCase();
  if (scheme === "vless" || scheme === "trojan") return parseUrlNode(cleaned, scheme);
  if (scheme === "vmess") return parseVmess(cleaned);
  if (scheme === "ss") return parseSs(cleaned);
  return null;
}
function nodeKey(node) {
  return `${node.host.toLowerCase()}|${String(node.port)}|${node.uuid}|${node.password}`;
}
function buildStreamSettings(node) {
  if (node.scheme === "ss") return { network: "tcp" };
  const stream = { network: node.net };
  if (node.net === "ws") {
    stream["wsSettings"] = { path: node.wsPath, headers: { Host: node.wsHost } };
  } else if (node.net === "grpc") {
    stream["grpcSettings"] = { serviceName: node.grpcService };
  } else if (node.net === "xhttp") {
    stream["xhttpSettings"] = { path: node.wsPath, host: node.wsHost, mode: "auto" };
  }
  if (node.security === "reality") {
    if (!node.publicKey) return null;
    stream["security"] = "reality";
    stream["realitySettings"] = {
      serverName: node.sni,
      fingerprint: node.fingerprint || "chrome",
      publicKey: node.publicKey,
      shortId: node.shortId,
      spiderX: node.spiderX,
      show: false
    };
  } else if (node.security === "tls") {
    stream["security"] = "tls";
    stream["tlsSettings"] = {
      serverName: node.sni,
      fingerprint: node.fingerprint || "chrome",
      allowInsecure: false
    };
  } else {
    stream["security"] = "none";
  }
  return stream;
}
function buildOutbound(node, tag) {
  const stream = buildStreamSettings(node);
  if (stream === null) return null;
  if (node.scheme === "vless") {
    const user = { id: node.uuid, encryption: "none" };
    if (node.flow) user["flow"] = node.flow;
    return {
      tag,
      protocol: "vless",
      settings: { vnext: [{ address: node.host, port: node.port, users: [user] }] },
      streamSettings: stream
    };
  }
  if (node.scheme === "vmess") {
    return {
      tag,
      protocol: "vmess",
      settings: {
        vnext: [
          {
            address: node.host,
            port: node.port,
            users: [{ id: node.uuid, alterId: node.alterId, security: node.vmessSecurity }]
          }
        ]
      },
      streamSettings: stream
    };
  }
  if (node.scheme === "trojan") {
    return {
      tag,
      protocol: "trojan",
      settings: { servers: [{ address: node.host, port: node.port, password: node.password }] },
      streamSettings: stream
    };
  }
  return {
    tag,
    protocol: "shadowsocks",
    settings: {
      servers: [{ address: node.host, port: node.port, method: node.method, password: node.password }]
    },
    streamSettings: { network: "tcp" }
  };
}
function buildProxyConfig(nodes, port) {
  const outbounds = [];
  let index = 0;
  for (const node of nodes) {
    const outbound = buildOutbound(node, `proxy-${String(index)}`);
    if (outbound === null) continue;
    outbounds.push(outbound);
    index += 1;
  }
  if (outbounds.length === 0) return null;
  outbounds.push({ tag: "direct", protocol: "freedom" });
  return {
    log: { loglevel: "warning" },
    inbounds: [
      {
        tag: "http",
        listen: "127.0.0.1",
        port,
        protocol: "http",
        settings: {}
      }
    ],
    outbounds,
    observatory: {
      subjectSelector: ["proxy-"],
      probeUrl: "https://www.cloudflare.com/cdn-cgi/trace",
      probeInterval: "12s",
      enableConcurrency: true
    },
    routing: {
      balancers: [
        {
          tag: "balancer",
          selector: ["proxy-"],
          strategy: { type: "leastPing" }
        }
      ],
      rules: [{ type: "field", inboundTag: ["http"], balancerTag: "balancer" }]
    }
  };
}
function traceField(text, field) {
  const match = new RegExp(`^${field}=(.+)$`, "m").exec(text);
  return match !== null && match[1] !== void 0 ? match[1].trim() : "";
}
function parseHttpStatus(data) {
  const match = /^HTTP\/1\.[01] (\d{3})/.exec(data);
  return match !== null && match[1] !== void 0 ? Number(match[1]) : 0;
}
function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = import_node_net.default.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = address !== null && typeof address === "object" ? address.port : 0;
      server.close(() => {
        if (port > 0) resolve(port);
        else reject(new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0432\u044B\u0434\u0435\u043B\u0438\u0442\u044C \u043B\u043E\u043A\u0430\u043B\u044C\u043D\u044B\u0439 \u043F\u043E\u0440\u0442"));
      });
    });
  });
}
function waitTcp(port, timeoutMs) {
  return new Promise((resolve) => {
    const startedAt = Date.now();
    const attempt = () => {
      const socket = import_node_net.default.connect(port, "127.0.0.1");
      let finished = false;
      socket.once("connect", () => {
        finished = true;
        socket.destroy();
        resolve(true);
      });
      socket.once("error", () => {
        socket.destroy();
        if (finished) return;
        if (Date.now() - startedAt >= timeoutMs) resolve(false);
        else setTimeout(attempt, 60);
      });
    };
    attempt();
  });
}
function httpsGetText(url, timeoutMs, redirectsLeft = 2) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const fail = (error) => {
      if (settled) return;
      settled = true;
      reject(error);
    };
    const done = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    const req = import_node_https.default.get(
      url,
      {
        headers: { "User-Agent": "v2rayN/6.0", Accept: "*/*" },
        timeout: timeoutMs
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if ((status === 301 || status === 302 || status === 303 || status === 307 || status === 308) && typeof res.headers.location === "string" && redirectsLeft > 0) {
          res.resume();
          const nextUrl = new URL(res.headers.location, url).toString();
          httpsGetText(nextUrl, timeoutMs, redirectsLeft - 1).then(
            done,
            (error) => fail(error instanceof Error ? error : new Error(String(error)))
          );
          return;
        }
        if (status < 200 || status >= 300) {
          res.resume();
          fail(new Error(`HTTP ${String(status)}`));
          return;
        }
        let size = 0;
        const chunks = [];
        res.on("data", (chunk) => {
          size += chunk.length;
          if (size > MAX_SOURCE_BYTES) {
            req.destroy();
            fail(new Error("\u0421\u043B\u0438\u0448\u043A\u043E\u043C \u0431\u043E\u043B\u044C\u0448\u043E\u0439 \u043E\u0442\u0432\u0435\u0442 \u0438\u0441\u0442\u043E\u0447\u043D\u0438\u043A\u0430"));
            return;
          }
          chunks.push(chunk);
        });
        res.on("end", () => {
          done(Buffer.concat(chunks).toString("utf8"));
        });
        res.on("error", (error) => fail(error));
      }
    );
    req.on("timeout", () => {
      req.destroy(new Error("\u0422\u0430\u0439\u043C\u0430\u0443\u0442 \u0437\u0430\u0433\u0440\u0443\u0437\u043A\u0438 \u0441\u043F\u0438\u0441\u043A\u0430 \u0441\u0435\u0440\u0432\u0435\u0440\u043E\u0432"));
    });
    req.on("error", (error) => fail(error));
  });
}
function connectRequest(proxyPort, hostname, requestPath, timeoutMs, userAgent, waitBody) {
  return new Promise((resolve) => {
    const startedAt = Date.now();
    let finished = false;
    let req = null;
    let tlsSocket = null;
    let timer = null;
    const finish = (result) => {
      if (finished) return;
      finished = true;
      if (timer !== null) clearTimeout(timer);
      try {
        req?.destroy();
      } catch {
      }
      try {
        tlsSocket?.destroy();
      } catch {
      }
      resolve(result);
    };
    timer = setTimeout(() => {
      finish({ ok: false, ms: Date.now() - startedAt, data: "", error: "timeout" });
    }, timeoutMs);
    req = import_node_http.default.request({
      host: "127.0.0.1",
      port: proxyPort,
      method: "CONNECT",
      path: `${hostname}:443`,
      headers: { Host: `${hostname}:443`, "Proxy-Connection": "keep-alive" }
    });
    req.once("connect", (response, socket) => {
      if (response.statusCode !== 200) {
        socket.destroy();
        finish({ ok: false, ms: Date.now() - startedAt, data: "", error: `CONNECT ${String(response.statusCode)}` });
        return;
      }
      tlsSocket = import_node_tls.default.connect({ socket, servername: hostname, rejectUnauthorized: false }, () => {
        tlsSocket?.write(
          `GET ${requestPath} HTTP/1.1\r
Host: ${hostname}\r
User-Agent: ${userAgent}\r
Accept: */*\r
Accept-Language: ru-RU,ru;q=0.9,en;q=0.8\r
Connection: close\r
\r
`
        );
      });
      let data = "";
      tlsSocket.on("data", (chunk) => {
        data += chunk.toString("utf8");
        if (!waitBody) {
          if (data.includes("\r\n\r\n") || data.length >= 512) {
            finish({ ok: true, ms: Date.now() - startedAt, data, error: null });
          }
        } else if (data.length > 65536) {
          finish({ ok: true, ms: Date.now() - startedAt, data, error: null });
        }
      });
      tlsSocket.on("end", () => {
        finish({ ok: true, ms: Date.now() - startedAt, data, error: null });
      });
      tlsSocket.on("close", () => {
        finish({ ok: true, ms: Date.now() - startedAt, data, error: null });
      });
      tlsSocket.on("error", (error) => {
        finish({ ok: false, ms: Date.now() - startedAt, data, error: error.message });
      });
    });
    req.once("error", (error) => {
      finish({ ok: false, ms: Date.now() - startedAt, data: "", error: error.message });
    });
    req.end();
  });
}
function makePac(port) {
  if (port === null) return 'function FindProxyForURL(url, host) { return "DIRECT"; }\n';
  const domains = JSON.stringify(TIKTOK_DOMAINS);
  return [
    `var ZAIQ_TIKTOK_DOMAINS = ${domains};`,
    "function FindProxyForURL(url, host) {",
    "  host = String(host || '').toLowerCase();",
    "  for (var i = 0; i < ZAIQ_TIKTOK_DOMAINS.length; i++) {",
    "    var d = ZAIQ_TIKTOK_DOMAINS[i];",
    "    if (host === d || (host.length > d.length && host.slice(host.length - d.length - 1) === '.' + d)) {",
    `      return "PROXY 127.0.0.1:${String(port)}";`,
    "    }",
    "  }",
    '  return "DIRECT";',
    "}",
    ""
  ].join("\n");
}
function nodePriority(node) {
  const name = node.name.toLowerCase();
  const known = name.includes("freakconfig") || name.includes("configv2rayng") || name.includes("vmessprotocol");
  if (node.security === "reality" && node.net === "tcp") return known ? 0 : 1;
  if (node.scheme === "vless" || node.scheme === "trojan") {
    if (node.net === "tcp" || node.net === "ws") return known ? 2 : 3;
  }
  if (node.net === "ws" || node.net === "tcp") return 4;
  return 5;
}
function orderCandidates(candidates) {
  const groups = /* @__PURE__ */ new Map();
  const rest = [];
  for (const node of candidates) {
    if (node.scheme === "vless" && node.security === "reality" && node.net === "tcp" && node.publicKey) {
      const key = `r|${node.publicKey}|${node.shortId}|${node.uuid}`;
      const bucket = groups.get(key);
      if (bucket) bucket.push(node);
      else groups.set(key, [node]);
    } else {
      rest.push(node);
    }
  }
  const ordered = [];
  const grouped = [...groups.values()].sort((a, b) => b.length - a.length);
  for (const group of grouped) {
    shuffle(group);
    ordered.push(...group);
  }
  const buckets = /* @__PURE__ */ new Map();
  for (const node of rest) {
    const priority = nodePriority(node);
    const bucket = buckets.get(priority);
    if (bucket) bucket.push(node);
    else buckets.set(priority, [node]);
  }
  for (const priority of [0, 1, 2, 3, 4, 5]) {
    const bucket = buckets.get(priority);
    if (bucket === void 0) continue;
    shuffle(bucket);
    ordered.push(...bucket);
  }
  return ordered;
}
function shuffle(items) {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const a = items[i];
    const b = items[j];
    if (a !== void 0 && b !== void 0) {
      items[i] = b;
      items[j] = a;
    }
  }
}
function isNodeExpired(node) {
  return Date.now() - node.seenAt > CACHE_TTL_MS;
}
function measureTcpRtt(host, port, timeoutMs) {
  return new Promise((resolve) => {
    const startedAt = Date.now();
    let settled = false;
    const socket = import_node_net.default.connect(port, host);
    const finish = (value) => {
      if (settled) return;
      settled = true;
      try {
        socket.destroy();
      } catch {
      }
      resolve(value);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    socket.once("connect", () => {
      clearTimeout(timer);
      finish(Date.now() - startedAt);
    });
    socket.once("error", () => {
      clearTimeout(timer);
      finish(null);
    });
  });
}
var TikTokBypass = class {
  xrayPath;
  stateFile;
  runtimeDir;
  onLog;
  onState;
  state = offState();
  persisted = {
    enabled: false,
    appliedPacUrl: null,
    previousAutoConfigUrl: null,
    nodes: []
  };
  generation = 0;
  cancelled = false;
  enableTask = null;
  reconnecting = false;
  activeGen = 0;
  xrayProcess = null;
  probeProcesses = /* @__PURE__ */ new Set();
  probeSeq = 0;
  pacServer = null;
  pacPort = null;
  httpPort = null;
  healthTimer = null;
  healthBusy = false;
  healthFailures = 0;
  constructor(options) {
    this.xrayPath = import_node_path.default.join(options.projectRoot, "runtime", "bin", "xray.exe");
    this.stateFile = import_node_path.default.join(options.projectRoot, "core", "tiktok.json");
    this.runtimeDir = import_node_path.default.join(options.projectRoot, "core", "tiktok");
    this.onLog = options.onLog;
    this.onState = options.onState;
  }
  getState() {
    return this.state;
  }
  shouldAutoStart() {
    return this.persisted.enabled;
  }
  /** Загрузка сохранённого состояния и очистка «зависшего» PAC после аварийного выхода. */
  async init() {
    try {
      (0, import_node_fs.mkdirSync)(this.runtimeDir, { recursive: true });
    } catch {
    }
    this.loadPersisted();
    if (this.persisted.appliedPacUrl !== null) {
      this.restoreSystemProxySync();
    }
  }
  /** Автозапуск при старте приложения, если обход был включён при прошлом выходе. */
  async startIfEnabled() {
    if (!this.shouldAutoStart()) return;
    try {
      await this.enable();
    } catch {
    }
  }
  enable() {
    if (this.closing) return Promise.resolve(this.state);
    if (this.disableTask) return this.disableTask.then(() => this.enable());
    if (this.state.phase === "connected") return Promise.resolve(this.state);
    if (this.enableTask !== null) return this.enableTask;
    this.cancelled = false;
    this.generation += 1;
    const gen = this.generation;
    let task;
    task = this.doEnable(gen).catch((error) => {
      if (this.isCancelled(gen)) return this.state;
      const message = error instanceof Error ? error.message : String(error);
      return this.fail(`\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0432\u043A\u043B\u044E\u0447\u0438\u0442\u044C TikTok: ${message}`, gen);
    }).finally(() => {
      if (this.enableTask === task) this.enableTask = null;
    });
    this.enableTask = task;
    return task;
  }
  disable() {
    if (!this.disableTask) this.disableTask = this.doDisable().finally(() => { this.disableTask = null; });
    return this.disableTask;
  }
  async doDisable() {
    this.cancelled = true;
    this.generation += 1;
    const pending = this.enableTask;
    this.enableTask = null;
    if (pending !== null) {
      try {
        await pending;
      } catch {
      }
    }
    this.stopRuntime();
    this.closePacServer();
    const restored = this.restoreSystemProxySync();
    this.persisted.enabled = false;
    this.savePersisted();
    this.updateState({
      phase: restored ? "off" : "error",
      enabled: false,
      country: null,
      countryName: null,
      latencyMs: null,
      poolSize: 0,
      checked: 0,
      error: restored ? null : "Не удалось восстановить системный прокси. Повторите отключение."
    });
    if (!restored) return this.state;
    this.onLog("info", "TikTok: \u043E\u0431\u0445\u043E\u0434 \u0432\u044B\u043A\u043B\u044E\u0447\u0435\u043D");
    return this.state;
  }
  /** Синхронная остановка при выходе из приложения (чтобы не оставить чужой PAC в реестре). */
  shutdownSync() {
    this.closing = true;
    this.cancelled = true;
    this.generation += 1;
    this.stopRuntime();
    this.closePacServer();
    this.restoreSystemProxySync();
  }
  isCancelled(gen) {
    return this.cancelled || gen !== this.generation;
  }
  updateState(patch) {
    this.state = {
      ...this.state,
      ...patch,
      updatedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    this.onState(this.state);
  }
  async doEnable(gen) {
    this.updateState({
      phase: "starting",
      enabled: true,
      country: null,
      countryName: null,
      latencyMs: null,
      poolSize: 0,
      checked: 0,
      error: null
    });
    this.persisted.enabled = true;
    this.savePersisted();
    if (!(0, import_node_fs.existsSync)(this.xrayPath)) {
      return this.fail("\u041D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D \u043C\u043E\u0434\u0443\u043B\u044C \u043E\u0431\u0445\u043E\u0434\u0430 TikTok (runtime/bin/xray.exe).", gen);
    }
    if (this.httpPort === null) {
      this.httpPort = await getFreePort();
    }
    const httpPort = this.httpPort;
    const nodes = await this.discoverNodes(TARGET_POOL, DISCOVERY_BUDGET_MS, gen, (checked, pool) => {
      if (this.isCancelled(gen)) return;
      this.updateState({ checked, poolSize: pool });
    });
    if (this.isCancelled(gen)) return this.state;
    if (nodes.length === 0) {
      return this.fail("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043D\u0430\u0439\u0442\u0438 \u0440\u0430\u0431\u043E\u0447\u0438\u0439 \u0441\u0435\u0440\u0432\u0435\u0440 TikTok. \u041F\u0440\u043E\u0432\u0435\u0440\u044C\u0442\u0435 \u0438\u043D\u0442\u0435\u0440\u043D\u0435\u0442 \u0438 \u043F\u043E\u043F\u0440\u043E\u0431\u0443\u0439\u0442\u0435 \u0435\u0449\u0451 \u0440\u0430\u0437.", gen);
    }
    this.activeGen = gen;
    const started = await this.startXray(nodes, httpPort, gen);
    if (this.isCancelled(gen)) return this.state;
    if (!started) {
      return this.fail("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0437\u0430\u043F\u0443\u0441\u0442\u0438\u0442\u044C \u043F\u0440\u043E\u043A\u0441\u0438 TikTok. \u041F\u043E\u043F\u0440\u043E\u0431\u0443\u0439\u0442\u0435 \u0435\u0449\u0451 \u0440\u0430\u0437.", gen);
    }
    const pacStarted = await this.ensurePacServer();
    if (this.isCancelled(gen)) return this.state;
    if (!pacStarted) {
      this.stopRuntime();
      return this.fail("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0437\u0430\u043F\u0443\u0441\u0442\u0438\u0442\u044C \u043B\u043E\u043A\u0430\u043B\u044C\u043D\u044B\u0439 PAC-\u0441\u0435\u0440\u0432\u0435\u0440.", gen);
    }
    const applied = this.applySystemProxySync();
    if (!applied) {
      this.stopRuntime();
      this.closePacServer();
      return this.fail("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0438\u0437\u043C\u0435\u043D\u0438\u0442\u044C \u0441\u0438\u0441\u0442\u0435\u043C\u043D\u044B\u0435 \u043D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0438 \u043F\u0440\u043E\u043A\u0441\u0438.", gen);
    }
    if (this.isCancelled(gen)) {
      this.stopRuntime();
      this.closePacServer();
      this.restoreSystemProxySync();
      return this.state;
    }
    this.persisted.nodes = this.mergeCache(nodes);
    this.savePersisted();
    const best = nodes[0];
    if (best === void 0) {
      return this.fail("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0432\u044B\u0431\u0440\u0430\u0442\u044C \u0441\u0435\u0440\u0432\u0435\u0440 TikTok.", gen);
    }
    this.updateState({
      phase: "connected",
      enabled: true,
      country: best.country,
      countryName: countryName(best.country),
      latencyMs: best.pingMs ?? Math.max(20, Math.round(best.latencyMs / 4)),
      poolSize: nodes.length,
      error: null
    });
    this.startHealthLoop(gen);
    this.onLog(
      "info",
      `TikTok: \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u043E \u0447\u0435\u0440\u0435\u0437 ${countryName(best.country)} (${best.colo || "?"}), \u0441\u0435\u0440\u0432\u0435\u0440\u043E\u0432 \u0432 \u043F\u0443\u043B\u0435: ${String(nodes.length)}`
    );
    return this.state;
  }
  fail(message, gen) {
    if (this.isCancelled(gen)) return this.state;
    this.stopRuntime();
    this.closePacServer();
    this.restoreSystemProxySync();
    this.persisted.enabled = false;
    this.savePersisted();
    this.updateState({
      phase: "error",
      enabled: false,
      country: null,
      countryName: null,
      latencyMs: null,
      poolSize: 0,
      error: message
    });
    this.onLog("warn", `TikTok: ${message}`);
    return this.state;
  }
  mergeCache(nodes) {
    const map = /* @__PURE__ */ new Map();
    for (const node of nodes) map.set(node.uri, node);
    for (const old of this.persisted.nodes) {
      if (!map.has(old.uri) && !isNodeExpired(old)) map.set(old.uri, old);
    }
    return [...map.values()].sort((a, b) => {
      const freshA = nodes.some((n) => n.uri === a.uri) ? 0 : 1;
      const freshB = nodes.some((n) => n.uri === b.uri) ? 0 : 1;
      if (freshA !== freshB) return freshA - freshB;
      return a.latencyMs - b.latencyMs;
    }).slice(0, MAX_CACHE_NODES);
  }
  // -------------------------------------------------------------------------
  // Подбор серверов
  // -------------------------------------------------------------------------
  async discoverNodes(desired, budgetMs, gen, onProgress) {
    const deadline = Date.now() + budgetMs;
    const accepted = [];
    const seenKeys = /* @__PURE__ */ new Set();
    let checked = 0;
    let lastReport = 0;
    let lastPool = 0;
    const report = (force = false) => {
      const now = Date.now();
      if (!force && accepted.length === lastPool && now - lastReport < 180) return;
      lastReport = now;
      lastPool = accepted.length;
      onProgress(checked, accepted.length);
    };
    const addAccepted = (node) => {
      if (accepted.some((item) => item.uri === node.uri)) return;
      accepted.push(node);
      this.onLog(
        "info",
        `TikTok: \u043D\u0430\u0439\u0434\u0435\u043D \u0441\u0435\u0440\u0432\u0435\u0440 ${node.country} (${node.colo || "?"}), ${String(node.latencyMs)} \u043C\u0441`
      );
    };
    const fastNodes = [];
    for (const uri of BOOTSTRAP_URIS) {
      const parsed = parseNode(uri);
      if (parsed === null) continue;
      const key = nodeKey(parsed);
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      fastNodes.push(parsed);
    }
    for (const cached of this.persisted.nodes.filter((node) => !isNodeExpired(node)).slice(0, 8)) {
      const parsed = parseNode(cached.uri);
      if (parsed === null) continue;
      const key = nodeKey(parsed);
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      fastNodes.push(parsed);
    }
    if (fastNodes.length > 0) {
      const found = await this.probeBatch(fastNodes, gen, () => {
        checked += 1;
        report();
      });
      for (const item of found) addAccepted(item);
    }
    report(true);
    if (this.isCancelled(gen) || accepted.length >= desired) {
      return this.sortAccepted(accepted);
    }
    for (const group of [PRIMARY_SOURCES, FALLBACK_SOURCES]) {
      if (this.isCancelled(gen) || accepted.length >= desired || Date.now() >= deadline) break;
      const texts = await Promise.all(
        group.map(async (source) => {
          try {
            return await this.fetchSourceText(source);
          } catch {
            return "";
          }
        })
      );
      if (this.isCancelled(gen)) break;
      const candidates = [];
      for (const text of texts) {
        if (!text) continue;
        for (const uri of extractUris(text)) {
          const parsed = parseNode(uri);
          if (parsed === null) continue;
          const key = nodeKey(parsed);
          if (seenKeys.has(key)) continue;
          seenKeys.add(key);
          candidates.push(parsed);
        }
      }
      if (candidates.length === 0) continue;
      const ordered = orderCandidates(candidates);
      let cursor = 0;
      while (cursor < ordered.length && accepted.length < desired && !this.isCancelled(gen) && Date.now() < deadline) {
        const batch = ordered.slice(cursor, cursor + BATCH_SIZE);
        cursor += batch.length;
        const found = await this.probeBatch(batch, gen, () => {
          checked += 1;
          report();
        });
        for (const item of found) addAccepted(item);
        report(true);
      }
    }
    return this.sortAccepted(accepted);
  }
  sortAccepted(nodes) {
    const score = (node) => (node.pingMs ?? Math.max(20, Math.round(node.latencyMs / 4))) + node.latencyMs / 5;
    return [...nodes].sort((a, b) => score(a) - score(b));
  }
  sourceCandidates(url) {
    const urls = [url];
    const match = /^https:\/\/raw\.githubusercontent\.com\/([^/]+)\/([^/]+)\/([^/]+)\/(.+)$/.exec(url);
    if (match !== null) {
      const owner = match[1];
      const repo = match[2];
      const branch = match[3];
      const rest = match[4];
      if (owner && repo && branch && rest) {
        urls.push(`https://cdn.jsdelivr.net/gh/${owner}/${repo}@${branch}/${rest}`);
      }
    }
    return urls;
  }
  async fetchSourceText(url) {
    let lastError = null;
    for (const candidate of this.sourceCandidates(url)) {
      try {
        return await httpsGetText(candidate, 9e3);
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError instanceof Error ? lastError : new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0437\u0430\u0433\u0440\u0443\u0437\u0438\u0442\u044C \u0438\u0441\u0442\u043E\u0447\u043D\u0438\u043A");
  }
  /**
   * Проверяет пакет кандидатов в одном процессе Xray: у каждого узла свой
   * локальный HTTP-вход, трафик маршрутизируется на соответствующий выход.
   * Это позволяет проверять ~100 серверов параллельно без запуска 100 процессов.
   */
  async probeBatch(nodes, gen, onStep) {
    if (nodes.length === 0 || this.isCancelled(gen)) return [];
    const entries = [];
    for (const node of nodes) {
      const outbound = buildOutbound(node, `out-${String(entries.length)}`);
      if (outbound !== null) entries.push({ node, outbound });
    }
    if (entries.length === 0) return [];
    const ports = await Promise.all(entries.map(() => getFreePort()));
    const inbounds = ports.map((port, index) => ({
      tag: `in-${String(index)}`,
      listen: "127.0.0.1",
      port,
      protocol: "http",
      settings: {}
    }));
    const outbounds = entries.map((entry) => entry.outbound);
    outbounds.push({ tag: "direct", protocol: "freedom" });
    const rules = entries.map((_, index) => ({
      type: "field",
      inboundTag: [`in-${String(index)}`],
      outboundTag: `out-${String(index)}`
    }));
    const config = {
      log: { loglevel: "none" },
      inbounds,
      outbounds,
      routing: { rules }
    };
    const configPath = import_node_path.default.join(this.runtimeDir, `batch-${String(process.pid)}-${String(++this.probeSeq)}.json`);
    try {
      (0, import_node_fs.writeFileSync)(configPath, JSON.stringify(config), "utf8");
    } catch {
      return [];
    }
    const firstPort = ports[0];
    if (firstPort === void 0) {
      try {
        (0, import_node_fs.unlinkSync)(configPath);
      } catch {
      }
      return [];
    }
    const proc = (0, import_node_child_process.spawn)(this.xrayPath, ["run", "-c", configPath], { windowsHide: true, stdio: "ignore" });
    this.probeProcesses.add(proc);
    let exited = false;
    proc.once("exit", () => {
      exited = true;
    });
    try {
      const ready = await waitTcp(firstPort, 2200);
      if (!ready || exited || this.isCancelled(gen)) return [];
      await sleep(80);
      const nonRu = [];
      let traceCursor = 0;
      const traceWorkers = Array.from({ length: Math.min(TRACE_CONCURRENCY, entries.length) }, async () => {
        while (!this.isCancelled(gen) && !exited) {
          const index = traceCursor;
          traceCursor += 1;
          const entry = entries[index];
          const port = ports[index];
          if (entry === void 0 || port === void 0) break;
          const trace = await connectRequest(port, "www.cloudflare.com", "/cdn-cgi/trace", 2800, "curl/8.23.0", true);
          onStep();
          if (!trace.ok) continue;
          const country = traceField(trace.data, "loc");
          if (country.length !== 2 || country === "RU") continue;
          nonRu.push({
            index,
            country,
            colo: traceField(trace.data, "colo"),
            ip: traceField(trace.data, "ip"),
            traceMs: trace.ms
          });
        }
      });
      await Promise.all(traceWorkers);
      if (this.isCancelled(gen) || nonRu.length === 0) return [];
      const results = [];
      let tiktokCursor = 0;
      const ttWorkers = Array.from({ length: Math.min(TIKTOK_PROBE_CONCURRENCY, nonRu.length) }, async () => {
        while (!this.isCancelled(gen) && !exited) {
          const index = tiktokCursor;
          tiktokCursor += 1;
          const hit = nonRu[index];
          if (hit === void 0) break;
          const entry = entries[hit.index];
          const port = ports[hit.index];
          if (entry === void 0 || port === void 0) continue;
          const tiktok = await connectRequest(port, "www.tiktok.com", "/explore", 4200, BROWSER_UA, false);
          if (!tiktok.ok) continue;
          const status = parseHttpStatus(tiktok.data);
          if (status < 200 || status >= 400) continue;
          results.push({
            uri: entry.node.uri,
            name: entry.node.name,
            host: entry.node.host,
            port: entry.node.port,
            country: hit.country,
            colo: hit.colo,
            ip: hit.ip,
            latencyMs: Math.round((hit.traceMs + tiktok.ms) / 2),
            seenAt: Date.now()
          });
        }
      });
      await Promise.all(ttWorkers);
      if (results.length > 0) {
        await Promise.all(
          results.map(async (item) => {
            const rtt = await measureTcpRtt(item.host, item.port, 1500);
            item.pingMs = rtt ?? Math.max(20, Math.round(item.latencyMs / 4));
          })
        );
      }
      return results;
    } finally {
      this.probeProcesses.delete(proc);
      killProcess(proc);
      try {
        (0, import_node_fs.unlinkSync)(configPath);
      } catch {
      }
    }
  }
  // -------------------------------------------------------------------------
  // Xray: основной процесс с балансировщиком
  // -------------------------------------------------------------------------
  async startXray(nodes, port, gen) {
    this.stopXrayProcess();
    const parsed = [];
    for (const node of nodes) {
      const item = parseNode(node.uri);
      if (item !== null) parsed.push(item);
    }
    if (parsed.length === 0) return false;
    const config = buildProxyConfig(parsed, port);
    if (config === null) return false;
    const configPath = import_node_path.default.join(this.runtimeDir, "xray.json");
    try {
      (0, import_node_fs.writeFileSync)(configPath, JSON.stringify(config, null, 2), "utf8");
    } catch {
      return false;
    }
    const proc = (0, import_node_child_process.spawn)(this.xrayPath, ["run", "-c", configPath], { windowsHide: true, stdio: "ignore" });
    let exited = false;
    proc.once("exit", () => {
      exited = true;
    });
    const ready = await waitTcp(port, 2200);
    if (!ready || exited) {
      killProcess(proc);
      return false;
    }
    const deadline = Date.now() + 9e3;
    let healthy = false;
    while (Date.now() < deadline && !this.isCancelled(gen) && !exited) {
      const result = await connectRequest(port, "www.cloudflare.com", "/cdn-cgi/trace", 3e3, "curl/8.23.0", true);
      if (result.ok && traceField(result.data, "ip").length > 0) {
        healthy = true;
        break;
      }
      await sleep(350);
    }
    if (!healthy || this.isCancelled(gen)) {
      killProcess(proc);
      return false;
    }
    this.xrayProcess = proc;
    proc.once("exit", () => {
      if (this.xrayProcess !== proc) return;
      this.xrayProcess = null;
      if (this.state.phase === "connected" && !this.isCancelled(this.activeGen)) {
        this.onLog("warn", "TikTok: \u043F\u0440\u043E\u043A\u0441\u0438 \u043E\u0441\u0442\u0430\u043D\u043E\u0432\u0438\u043B\u0441\u044F, \u043F\u0435\u0440\u0435\u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u0438\u0435\u2026");
        void this.reconnect(this.activeGen);
      }
    });
    return true;
  }
  stopXrayProcess() {
    if (this.xrayProcess !== null) {
      const proc = this.xrayProcess;
      this.xrayProcess = null;
      killProcess(proc);
    }
  }
  stopRuntime() {
    if (this.healthTimer !== null) {
      clearInterval(this.healthTimer);
      this.healthTimer = null;
    }
    this.healthBusy = false;
    this.healthFailures = 0;
    this.stopXrayProcess();
    for (const proc of this.probeProcesses) killProcess(proc);
    this.probeProcesses.clear();
  }
  // -------------------------------------------------------------------------
  // Мониторинг и автопереподключение
  // -------------------------------------------------------------------------
  startHealthLoop(gen) {
    if (this.healthTimer !== null) clearInterval(this.healthTimer);
    this.healthFailures = 0;
    this.healthTimer = setInterval(() => {
      void this.runHealthCheck(gen);
    }, HEALTH_INTERVAL_MS);
  }
  async runHealthCheck(gen) {
    if (this.healthBusy || this.isCancelled(gen) || this.state.phase !== "connected") return;
    const port = this.httpPort;
    if (port === null) return;
    this.healthBusy = true;
    try {
      const result = await connectRequest(port, "www.cloudflare.com", "/cdn-cgi/trace", 4500, "curl/8.23.0", true);
      if (this.isCancelled(gen) || this.state.phase !== "connected") return;
      if (result.ok) {
        this.healthFailures = 0;
        return;
      }
      this.healthFailures += 1;
      if (this.healthFailures >= HEALTH_FAIL_LIMIT) {
        this.healthFailures = 0;
        void this.reconnect(gen);
      }
    } finally {
      this.healthBusy = false;
    }
  }
  async reconnect(gen) {
    if (this.reconnecting || this.isCancelled(gen) || this.state.phase !== "connected") return;
    this.reconnecting = true;
    try {
      this.onLog("warn", "TikTok: \u0441\u043E\u0435\u0434\u0438\u043D\u0435\u043D\u0438\u0435 \u043F\u043E\u0442\u0435\u0440\u044F\u043D\u043E, \u043F\u043E\u0434\u0431\u0438\u0440\u0430\u0435\u043C \u043D\u043E\u0432\u044B\u0439 \u0441\u0435\u0440\u0432\u0435\u0440\u2026");
      if (this.healthTimer !== null) {
        clearInterval(this.healthTimer);
        this.healthTimer = null;
      }
      this.stopXrayProcess();
      this.updateState({
        phase: "starting",
        enabled: true,
        country: null,
        countryName: null,
        latencyMs: null,
        poolSize: 0,
        checked: 0,
        error: null
      });
      const nodes = await this.discoverNodes(TARGET_POOL, DISCOVERY_BUDGET_MS, gen, (checked, pool) => {
        if (this.isCancelled(gen) || this.state.phase !== "starting") return;
        this.updateState({ checked, poolSize: pool });
      });
      if (this.isCancelled(gen)) return;
      if (nodes.length === 0) {
        this.fail("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0432\u043E\u0441\u0441\u0442\u0430\u043D\u043E\u0432\u0438\u0442\u044C \u0441\u043E\u0435\u0434\u0438\u043D\u0435\u043D\u0438\u0435 TikTok. \u041F\u043E\u043F\u0440\u043E\u0431\u0443\u0439\u0442\u0435 \u0435\u0449\u0451 \u0440\u0430\u0437.", gen);
        return;
      }
      if (this.httpPort === null) this.httpPort = await getFreePort();
      this.activeGen = gen;
      const started = await this.startXray(nodes, this.httpPort, gen);
      if (!started) {
        this.fail("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u0435\u0440\u0435\u0437\u0430\u043F\u0443\u0441\u0442\u0438\u0442\u044C \u043F\u0440\u043E\u043A\u0441\u0438 TikTok. \u041F\u043E\u043F\u0440\u043E\u0431\u0443\u0439\u0442\u0435 \u0435\u0449\u0451 \u0440\u0430\u0437.", gen);
        return;
      }
      this.persisted.nodes = this.mergeCache(nodes);
      this.savePersisted();
      const best = nodes[0];
      if (best === void 0) {
        this.fail("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0432\u044B\u0431\u0440\u0430\u0442\u044C \u0441\u0435\u0440\u0432\u0435\u0440 TikTok.", gen);
        return;
      }
      this.updateState({
        phase: "connected",
        enabled: true,
        country: best.country,
        countryName: countryName(best.country),
        latencyMs: best.pingMs ?? Math.max(20, Math.round(best.latencyMs / 4)),
        poolSize: nodes.length,
        error: null
      });
      this.startHealthLoop(gen);
      this.onLog("info", `TikTok: \u043F\u0435\u0440\u0435\u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u043E \u0447\u0435\u0440\u0435\u0437 ${countryName(best.country)} (${best.colo || "?"})`);
    } finally {
      this.reconnecting = false;
    }
  }
  // -------------------------------------------------------------------------
  // PAC-сервер и системный прокси
  // -------------------------------------------------------------------------
  async ensurePacServer() {
    if (this.pacServer !== null) return true;
    try {
      const server = import_node_http.default.createServer((req, res) => {
        if (req.url !== void 0 && req.url.startsWith("/tiktok.pac")) {
          res.writeHead(200, {
            "Content-Type": "application/x-ns-proxy-autoconfig",
            "Cache-Control": "no-store",
            Connection: "close"
          });
          res.end(makePac(this.httpPort));
        } else {
          res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
          res.end("Not found");
        }
      });
      await new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", () => resolve());
      });
      const address = server.address();
      const port = address !== null && typeof address === "object" ? address.port : 0;
      if (port <= 0) {
        server.close();
        return false;
      }
      server.unref();
      this.pacServer = server;
      this.pacPort = port;
      return true;
    } catch {
      return false;
    }
  }
  closePacServer() {
    if (this.pacServer !== null) {
      try {
        this.pacServer.close();
      } catch {
      }
      this.pacServer = null;
    }
    this.pacPort = null;
  }
  pacUrl() {
    if (this.pacPort === null) return null;
    return `http://127.0.0.1:${String(this.pacPort)}/tiktok.pac`;
  }
  queryAutoConfigUrlSync() {
    // Missing value (null) and an unreadable registry (undefined) require different actions.
    // Base64 avoids corrupting non-ASCII paths through the console code page.
    try {
      const script = [
        "$ErrorActionPreference = 'Stop'",
        "$key = Get-Item -LiteralPath 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'",
        "$value = $key.GetValue('AutoConfigURL')",
        "if ($null -eq $value) { 'absent' } elseif ($key.GetValueKind('AutoConfigURL') -eq 'String') { 'url:' + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($value)) }"
      ].join("; ");
      const output = (0, import_node_child_process.execFileSync)("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], {
        encoding: "utf8",
        windowsHide: true,
        timeout: 4e3
      }).trim();
      if (output === "absent") return null;
      if (output.startsWith("url:")) return Buffer.from(output.slice(4), "base64").toString("utf8");
    } catch {
      return undefined;
    }
  }
  setAutoConfigUrlSync(value) {
    try {
      if (value !== null) {
        (0, import_node_child_process.execFileSync)("reg", ["add", REG_INTERNET_SETTINGS, "/v", "AutoConfigURL", "/t", "REG_SZ", "/d", value, "/f"], {
          windowsHide: true,
          timeout: 4e3,
          stdio: "ignore"
        });
      } else {
        (0, import_node_child_process.execFileSync)("reg", ["delete", REG_INTERNET_SETTINGS, "/v", "AutoConfigURL", "/f"], {
          windowsHide: true,
          timeout: 4e3,
          stdio: "ignore"
        });
      }
      return true;
    } catch {
      return false;
    }
  }
  notifyWinInetSync() {
    const script = `Add-Type -Namespace ZaiqWinInet -Name Api -MemberDefinition '[DllImport("wininet.dll", SetLastError=true)] public static extern bool InternetSetOption(IntPtr hInternet, int dwOption, IntPtr lpBuffer, int dwBufferLength);'; [ZaiqWinInet.Api]::InternetSetOption([IntPtr]::Zero, 39, [IntPtr]::Zero, 0) | Out-Null; [ZaiqWinInet.Api]::InternetSetOption([IntPtr]::Zero, 37, [IntPtr]::Zero, 0) | Out-Null`;
    try {
      (0, import_node_child_process.execFileSync)("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script], {
        windowsHide: true,
        timeout: 6e3,
        stdio: "ignore"
      });
    } catch {
    }
  }
  notifyWinInetAsync() {
    const script = `Add-Type -Namespace ZaiqWinInet -Name Api -MemberDefinition '[DllImport("wininet.dll", SetLastError=true)] public static extern bool InternetSetOption(IntPtr hInternet, int dwOption, IntPtr lpBuffer, int dwBufferLength);'; [ZaiqWinInet.Api]::InternetSetOption([IntPtr]::Zero, 39, [IntPtr]::Zero, 0) | Out-Null; [ZaiqWinInet.Api]::InternetSetOption([IntPtr]::Zero, 37, [IntPtr]::Zero, 0) | Out-Null`;
    (0, import_node_child_process.execFile)(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script],
      { windowsHide: true, timeout: 6e3 },
      () => void 0
    );
  }
  applySystemProxySync() {
    const url = this.pacUrl();
    if (url === null) return false;
    if (this.persisted.appliedPacUrl !== null && !this.restoreSystemProxySync()) return false;
    const current = this.queryAutoConfigUrlSync();
    if (current === undefined) return false;
    this.persisted.previousAutoConfigUrl = current === url ? null : current;
    this.persisted.appliedPacUrl = url;
    // Save recovery data before changing WinINET, even if the app subsequently crashes.
    if (!this.savePersisted()) {
      this.persisted.appliedPacUrl = null;
      this.persisted.previousAutoConfigUrl = null;
      return false;
    }
    if (!this.setAutoConfigUrlSync(url)) return false;
    this.notifyWinInetAsync();
    return true;
  }
  restoreSystemProxySync() {
    const applied = this.persisted.appliedPacUrl;
    if (applied === null) return true;
    const current = this.queryAutoConfigUrlSync();
    if (current === undefined || (current === applied && !this.setAutoConfigUrlSync(this.persisted.previousAutoConfigUrl))) {
      this.onLog("warn", "Не удалось восстановить системный прокси. Сохранены данные для повторной попытки.");
      return false;
    }
    if (current === applied) {
      this.notifyWinInetSync();
    }
    this.persisted.appliedPacUrl = null;
    this.persisted.previousAutoConfigUrl = null;
    this.savePersisted();
    return true;
  }
  // -------------------------------------------------------------------------
  // Сохранение состояния
  // -------------------------------------------------------------------------
  loadPersisted() {
    try {
      if (!(0, import_node_fs.existsSync)(this.stateFile)) return;
      const raw = JSON.parse((0, import_node_fs.readFileSync)(this.stateFile, "utf8"));
      if (!isRecord(raw)) return;
      const nodesRaw = raw["nodes"];
      const nodes = [];
      if (Array.isArray(nodesRaw)) {
        for (const item of nodesRaw) {
          if (!isRecord(item)) continue;
          const uri = item["uri"];
          const name = item["name"];
          const host = item["host"];
          const port = item["port"];
          const country = item["country"];
          const colo = item["colo"];
          const ip = item["ip"];
          const latencyMs = item["latencyMs"];
          const seenAt = item["seenAt"];
          if (typeof uri !== "string" || typeof host !== "string" || typeof port !== "number" || typeof country !== "string" || typeof latencyMs !== "number" || typeof seenAt !== "number") {
            continue;
          }
          nodes.push({
            uri,
            name: typeof name === "string" ? name : "",
            host,
            port,
            country,
            colo: typeof colo === "string" ? colo : "",
            ip: typeof ip === "string" ? ip : "",
            latencyMs,
            pingMs: typeof item["pingMs"] === "number" ? item["pingMs"] : void 0,
            seenAt
          });
        }
      }
      this.persisted = {
        enabled: raw["enabled"] === true,
        appliedPacUrl: typeof raw.appliedPacUrl === "string" && /^http:\/\/127\.0\.0\.1:\d{1,5}\/tiktok\.pac$/.test(raw.appliedPacUrl) ? raw.appliedPacUrl : null,
        previousAutoConfigUrl: typeof raw["previousAutoConfigUrl"] === "string" ? raw["previousAutoConfigUrl"] : null,
        nodes
      };
    } catch {
      this.persisted = { enabled: false, appliedPacUrl: null, previousAutoConfigUrl: null, nodes: [] };
    }
  }
  savePersisted() {
    const temp = this.stateFile + ".tmp";
    try {
      (0, import_node_fs.mkdirSync)(import_node_path.default.dirname(this.stateFile), { recursive: true });
      (0, import_node_fs.writeFileSync)(temp, JSON.stringify(this.persisted, null, 2), "utf8");
      (0, import_node_fs.renameSync)(temp, this.stateFile);
      return true;
    } catch {
      this.onLog("warn", "Не удалось сохранить состояние системного прокси.");
      return false;
    }
  }
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  TikTokBypass
});
