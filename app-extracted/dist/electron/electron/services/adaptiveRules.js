"use strict";
const {collectDisabledRoots, matchesAnyRoot} = require("./serviceRouting");
const fs = require("node:fs");
const path = require("node:path");

// Only Auto borrows rules. Copies, manual presets and the source catalog stay intact.
const defaults = new Map([["googlevideo", "vector"], ["discord", "stealth-3"], ["youtube", "auto"]]);
const MAX_RULES = 10;
const MAX_SITE_HOSTS = 64;
const RULE_TTL = 7 * 86400000;
const isDomain = value => typeof value === "string" && value.length <= 253 &&
    /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]*$/.test(value);

// A small public-suffix table avoids splitting two-level country domains
// (foo.co.uk must share one learned slot, not become co.uk). It is intentionally
// compact instead of adding a dependency or a full PSL copy.
const MULTI_SUFFIXES = new Set([
    "co.uk", "org.uk", "me.uk", "ac.uk", "gov.uk", "ltd.uk", "plc.uk", "net.uk",
    "com.au", "net.au", "org.au", "edu.au", "gov.au", "id.au",
    "co.jp", "ne.jp", "or.jp", "ac.jp", "go.jp", "ed.jp", "gr.jp",
    "com.br", "net.br", "org.br", "gov.br", "com.cn", "net.cn", "org.cn", "gov.cn",
    "com.tr", "net.tr", "org.tr", "gov.tr", "co.in", "net.in", "org.in", "ac.in", "gov.in",
    "co.nz", "net.nz", "org.nz", "govt.nz", "co.za", "org.za", "net.za",
    "com.mx", "org.mx", "com.ar", "com.sg", "com.hk", "com.tw", "com.my", "com.ph",
    "com.vn", "co.kr", "or.kr", "com.pk", "com.ua", "org.ua", "com.pl", "net.pl", "org.pl",
    "com.co", "com.pe", "com.ve", "com.ec", "com.eg", "com.sa", "com.ng", "co.ke", "co.il",
    "co.id", "or.id", "ac.id", "go.id", "com.ru", "org.ru", "net.ru", "pp.ru",
]);
// Public suffixes such as github.io are intentionally not treated as multi-level:
// a private suffix list would grow stale and is not needed for grouping.
function registrableDomain(host) {
    if (typeof host !== "string") return "";
    const clean = host.trim().toLowerCase().replace(/\.+$/, "");
    if (!isDomain(clean)) return clean;
    const parts = clean.split(".");
    if (parts.length <= 2) return clean;
    const lastTwo = parts.slice(-2).join(".");
    if (MULTI_SUFFIXES.has(lastTwo) && parts.length >= 3) return parts.slice(-3).join(".");
    return lastTwo;
}

function scopeFor(host, category) {
    if (category === "youtube" && matchesAnyRoot(host, ["googlevideo.com"])) return "googlevideo";
    if (category) return category;
    const clean = typeof host === "string" ? host.trim().toLowerCase().replace(/\.+$/, "") : "";
    // Unknown hosts are grouped by registrable domain: www.foo.com and
    // cdn.foo.com share one learned slot. Special scopes stay unchanged.
    const group = registrableDomain(clean);
    return `site:${group || clean}`;
}

function baseFor(scope) {
    return defaults.get(scope) ?? "auto";
}
function listName(index) {
    return `list-pz-site-${index}-active.txt`;
}

// Keep learned hostnames out of the Windows process command line. Files use
// fixed slot names and are derived only from the user's existing auto list.
// Every concrete hostname goes into the slot file: ^host is anchored to the
// exact hostname (and its subdomains), so a grouped scope never widens to a
// bare registrable domain unless no concrete host is known.
function writeSiteLists(projectRoot, hosts) {
    const dir = path.join(projectRoot, "runtime", "lists");
    if (!Array.isArray(hosts) || hosts.length > MAX_SITE_HOSTS || !hosts.every(isDomain)) throw Error("Неверное правило домена");
    const unique = [...new Set(hosts)];
    const files = new Map();
    const cleanup = () => {
        for (const [file, text] of files) {
            try {
                if (fs.readFileSync(file, "utf8") === text) fs.unlinkSync(file);
            } catch { /* The file may have already been removed. */ }
        }
    };
    try {
        for (const [index, host] of unique.entries()) {
            const file = path.join(dir, listName(index));
            const text = `^${host}\n`;
            const temp = `${file}.${process.pid}.tmp`;
            try {
                fs.writeFileSync(temp, text, {encoding:"utf8", flag:"wx"});
                fs.renameSync(temp, file);
            } catch (error) {
                if (error.code !== "EEXIST") {
                    try { fs.unlinkSync(temp); } catch { /* No partial file. */ }
                }
                throw error;
            }
            files.set(file, text);
        }
        return cleanup;
    } catch (error) {
        cleanup();
        throw error;
    }
}

function compatible(id) {
    // vertex and stealth-4 are excluded on purpose: their payload operations
    // depend on a global IP cache and a conflicting definition of --blob=zero4,
    // which cannot be isolated per-service inside Auto yet. Keep this covered
    // by a regression test instead of silently composing unsafe rules.
    return id !== "vertex" && id !== "stealth-4";
}
function httpsActions(preset, scope) {
    if (!preset || !compatible(preset.id)) return [];
    const block = name => preset.profiles.find(row => row.name === name);
    const source = (scope === "googlevideo" && block("Googlevideo")) ||
        (["googlevideo", "youtube"].includes(scope) && block("Youtube")) ||
        block(preset.id === "auto" ? "Auto TLS" : "Domain TLS");
    // Keep filters, global driver options, auto-learning and user lists local to Auto.
    const actions = source?.args.filter(arg => /^--(?:payload|lua-desync)=/.test(arg)) ?? [];
    if (actions.some(arg => arg.includes("zero4")) && !preset.globalArgs.includes("--blob=zero4:0x00000000")) return [];
    // Reject arguments that could break the single command line or add another filter.
    if (actions.some(arg => /[\r\n]/.test(arg) || !arg.startsWith("--"))) return [];
    return actions;
}

function concreteHosts(scope, hostsByScope) {
    const base = scope.slice(5);
    let value = hostsByScope instanceof Map ? hostsByScope.get(scope) : hostsByScope?.[scope];
    if (typeof value === "string") value = [value];
    if (!Array.isArray(value)) return [base];
    const hosts = [...new Set(value.filter(isDomain))].filter(host => host === base || host.endsWith(`.${base}`));
    return hosts.length ? hosts.slice(0, MAX_SITE_HOSTS) : [base];
}

function composeAuto(presets, {choices = new Map(), domains, disabled = [], hostsByScope}) {
    const catalog = new Map(presets.map(preset => [preset.id, preset]));
    const auto = catalog.get("auto");
    const block = (id, name) => catalog.get(id)?.profiles.find(row => row.name === name);
    const off = new Set(disabled);
    const skipped = collectDisabledRoots(domains, disabled).filter(isDomain);
    const rules = [];
    const used = new Map();
    const siteHosts = [];
    const extraGlobals = new Set();
    const add = (name, args) => rules.push({name, args:[`--name=${name}`, ...args]});
    // A disabled domain must not fall through to the generic / learned rules.
    if (skipped.length) {
        for (const kind of ["tcp", "udp"])
            add(`Disabled ${kind}`, [`--filter-${kind}=*`, `--hostlist-domains=${skipped.join(",")}`]);
    }

    // Voice discovery, STUN and media signaling precede the wildcard QUIC rule.
    // An HTTPS response cannot tell us which UDP strategy is better.
    for (const [name, id] of [["Discord Voice", "nimbus"], ["Discord Media", "stealth-3"]]) {
        if (off.has("discord")) break;
        const source = block(id, name) ?? block("auto", name);
        if (source) {
            const exclude = name === "Discord Voice" ? "--import=i" : "--import=h";
            rules.push(source.args.includes(exclude) ? source : {...source,args:[...source.args,exclude]});
        }
    }
    const selected = new Map(defaults);
    for (const [scope, id] of choices) {
        if (catalog.has(id) && compatible(id) && (selected.has(scope) || selected.size < defaults.size + MAX_RULES))
            selected.set(scope, id);
    }
    let siteIndex = 0;
    for (const [scope, id] of selected) {
        const category = scope === "googlevideo" ? "youtube" : scope;
        if (off.has(category)) continue;
        const site = scope.startsWith("site:");
        let roots = site ? [scope.slice(5)] : domains.get(category) ?? [];
        if (scope === "googlevideo") roots = roots.filter(root => root === "googlevideo.com");
        if (scope === "youtube") roots = roots.filter(root => root !== "googlevideo.com");
        roots = roots.filter(root => isDomain(root) && !matchesAnyRoot(root, skipped));
        if (!roots.length) continue;

        const actions = httpsActions(catalog.get(id),scope);
        if (!actions.length) continue;
        if (actions.some(arg => arg.includes("zero4"))) extraGlobals.add("--blob=zero4:0x00000000");
        let selector;
        if (site) {
            const concrete = concreteHosts(scope, hostsByScope)
                .filter(host => !matchesAnyRoot(host, skipped))
                .slice(0, MAX_SITE_HOSTS - siteHosts.length);
            if (!concrete.length) continue;
            selector = `--hostlist=runtime/lists/${listName(siteIndex)}`;
            siteHosts.push(...concrete);
            siteIndex += 1;
        } else {
            selector = `--hostlist-domains=${roots.join(",")}`;
        }
        const label = site ? `site ${siteIndex}` : scope;
        add(`Auto HTTPS ${label}`,
            ["--filter-tcp=443", selector, "--import=h", ...actions]);
        used.set(scope, id);
    }
    const profiles = [
        ...rules,
        ...auto.profiles.filter(row => row.name !== "Discord Voice" && row.name !== "Discord Media")
    ];
    const preset = {...auto, profiles, globalArgs:[...new Set([...auto.globalArgs, ...extraGlobals])]};
    const labels = Object.fromEntries([...used].filter(([key]) => !key.startsWith("site:"))
        .map(([key,id]) => [key, catalog.get(id).name]));
    return {preset, used, labels, siteHosts};
}

// Rank by the service's own measurements. Skipped targets are not measurements.
// Older points decay, small samples are smoothed, latency and stability lower
// the score, and ties prefer faster/less disruptive profiles.
function rankedFor(category, report, history, profiles, now = Date.now()) {
    const ids = new Map(profiles.filter(p => p.builtin).map(p => [p.name,p.id]));
    const evidence = new Map();
    const add = (id, passed, total, weight, latencyMs, durationMs) => {
        if (!id || id === "auto" || !total || !compatible(id)) return;
        const w = Number.isFinite(weight) && weight > 0 ? weight : 1;
        const row = evidence.get(id) ?? {id, passed:0, total:0, weight:0, latency:0, latencyWeight:0, samples:0,
            duration:Infinity, sumSq:0};
        row.passed += passed * w;
        row.total += total * w;
        row.weight += w;
        row.samples += 1;
        const sampleRate = Math.max(0, Math.min(1, passed / total));
        row.sumSq += sampleRate * sampleRate * w;
        if (Number.isFinite(latencyMs)) {
            row.latency += latencyMs * w;
            row.latencyWeight += w;
        }
        if (Number.isFinite(durationMs)) row.duration = Math.min(row.duration, durationMs);
        evidence.set(id, row);
    };
    if (category) {
        for (const point of history) {
            const age = now - Date.parse(point.at);
            if (!point.engineRunning || !(age >= 0 && age < RULE_TTL)) continue;
            const result = point.categories.find(c => c.name === category);
            if (result) {
                // Recent checks weigh more, but older checks inside the 7-day
                // window still contribute to stability.
                const weight = 0.35 + 0.65 * (1 - age / RULE_TTL);
                add(ids.get(point.profileName), result.passed, result.total, weight, result.latencyMs, null);
            }
        }
    }
    const recent = report && !report.cancelled && Math.abs(now-Date.parse(report.finishedAt)) < RULE_TTL;
    const scores = recent ? report.results.filter(row => !row.error && row.total > 0) : [];
    for (const row of scores) {
        const result = row.services?.[category];
        if (result) {
            const reportedAt = Date.parse(report.finishedAt);
            const age = Number.isFinite(reportedAt) ? Math.max(0, Math.min(RULE_TTL - 1, now - reportedAt)) : 0;
            const weight = 1.2 * (0.35 + 0.65 * (1 - age / RULE_TTL));
            add(row.profileId, result.passed, result.total, weight, null, row.durationMs);
        }
    }
    const rate = row => (row.passed + 1) / (row.total + 2);
    const latencyFactor = row => row.latencyWeight > 0
        ? 1 / (1 + Math.max(0, row.latency / row.latencyWeight) / 3000) : 1;
    const stabilityFactor = row => {
        if (row.weight <= 0) return 1;
        const mean = row.passed / Math.max(1, row.total);
        const variance = Math.max(0, row.sumSq / row.weight - mean * mean);
        return 1 - Math.min(0.3, variance * 0.6);
    };
    const scoreOf = row => rate(row) * latencyFactor(row) * stabilityFactor(row) * (0.9 + 0.1 * (row.weight / (row.weight + 2)));
    const ranked = [...evidence.values()]
        .map(row => ({row, rate:rate(row), score:scoreOf(row), latency:row.latencyWeight > 0 ? row.latency / row.latencyWeight : Infinity}))
        .filter(item => item.rate >= .7)
        .sort((a,b) => b.score - a.score || a.latency - b.latency || a.row.duration - b.row.duration ||
            b.row.samples - a.row.samples || a.row.id.localeCompare(b.row.id))
        .map(item => item.row.id);
    return [...new Set([
        ...ranked,
        ...scores.filter(row => row.score > 0 && !evidence.has(row.profileId))
            .sort((a,b) => b.score-a.score || a.durationMs-b.durationMs).map(row => row.profileId)
    ])];
}

module.exports = {baseFor, compatible, composeAuto, httpsActions, isDomain, MAX_RULES, MAX_SITE_HOSTS, rankedFor, registrableDomain, RULE_TTL, scopeFor, writeSiteLists};
