"use strict";
const {collectDisabledRoots, matchesAnyRoot} = require("./serviceRouting");
const fs = require("node:fs");
const path = require("node:path");

// Only Auto borrows rules. Copies, manual presets and the source catalog stay intact.
const defaults = new Map([["googlevideo", "vector"], ["discord", "stealth-3"], ["youtube", "auto"]]);
const MAX_RULES = 10;
const RULE_TTL = 7 * 86400000;
const isDomain = value => typeof value === "string" && value.length <= 253 &&
    /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]*$/.test(value);

function scopeFor(host, category) {
    if (category === "youtube" && matchesAnyRoot(host, ["googlevideo.com"])) return "googlevideo";
    return category || `site:${host}`;
}

function baseFor(scope) {
    return defaults.get(scope) ?? "auto";
}
function listName(index) {
    return `list-pz-site-${index}-active.txt`;
}

// Keep learned hostnames out of the Windows process command line. Files use
// fixed slot names and are derived only from the user's existing auto list.
function writeSiteLists(projectRoot, hosts) {
    const dir = path.join(projectRoot, "runtime", "lists");
    if (hosts.length > MAX_RULES || !hosts.every(isDomain)) throw Error("Неверное правило домена");
    const files = new Map();
    const cleanup = () => {
        for (const [file, text] of files) {
            try {
                if (fs.readFileSync(file, "utf8") === text) fs.unlinkSync(file);
            } catch { /* The file may have already been removed. */ }
        }
    };
    try {
        for (const [index, host] of hosts.entries()) {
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
    // These profiles need global IP caching or a conflicting definition of zero4.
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
    return actions;
}

function composeAuto(presets, {choices = new Map(), domains, disabled = []}) {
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
        const selector = site ? `--hostlist=runtime/lists/${listName(siteHosts.length)}` :
            `--hostlist-domains=${roots.join(",")}`;
        if (site) siteHosts.push(roots[0]);
        add(`Auto HTTPS ${site ? `site ${siteHosts.length}` : scope}`,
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
function rankedFor(category, report, history, profiles, now = Date.now()) {
    const ids = new Map(profiles.filter(p => p.builtin).map(p => [p.name,p.id]));
    const evidence = new Map();
    const add = (id, passed, total) => {
        if (!id || id === "auto" || !total || !compatible(id)) return;
        const row = evidence.get(id) ?? {id, passed:0, total:0};
        row.passed += passed;
        row.total += total;
        evidence.set(id, row);
    };
    if (category) {
        for (const point of history) {
            const age = now - Date.parse(point.at);
            if (!point.engineRunning || !(age >= 0 && age < RULE_TTL)) continue;
            const result = point.categories.find(c => c.name === category);
            if (result) add(ids.get(point.profileName), result.passed, result.total);
        }
    }
    const recent = report && !report.cancelled && Math.abs(now-Date.parse(report.finishedAt)) < RULE_TTL;
    const scores = recent ? report.results.filter(row => !row.error && row.total > 0) : [];
    for (const row of scores) {
        const result = row.services?.[category];
        if (result) add(row.profileId, result.passed, result.total);
    }
    const rate = row => (row.passed + 1) / (row.total + 2);
    return [...new Set([
        ...[...evidence.values()].sort((a,b) => rate(b)-rate(a)).filter(row => rate(row) >= .7).map(row => row.id),
        ...scores.filter(row => row.score > 0 && !evidence.has(row.profileId))
            .sort((a,b) => b.score-a.score || a.durationMs-b.durationMs).map(row => row.profileId)
    ])];
}

module.exports = {baseFor, compatible, composeAuto, httpsActions, isDomain, MAX_RULES, rankedFor, RULE_TTL, scopeFor, writeSiteLists};
