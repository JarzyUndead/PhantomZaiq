"use strict";
// Local, synthetic workloads only. Run with node --expose-gc scripts/benchmark.cjs.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const assert = require("node:assert/strict");
const {performance} = require("node:perf_hooks");
const service = name => require(path.join(__dirname, "../app-extracted/dist/electron/electron/services", name));
const {HealthHistory} = service("healthHistory");
const {ProfileStore} = service("profileStore");
const {AutoBypass} = service("autoBypass");
const config = path.resolve(__dirname, "../resources/config");

function seedHistory(file) {
    const categories = [...new Set(JSON.parse(fs.readFileSync(path.join(config, "targets.json"), "utf8"))
        .targets.map(item => item.category))];
    const now = Date.now();
    const fd = fs.openSync(file, "wx");
    try {
        fs.writeSync(fd, "[");
        for (let i=0; i<4320; i++) {
            const point = {
                at:new Date(now-(4319-i)*600000).toISOString(), source:"auto", engineRunning:true,
                profileName:"Автоматический", total:categories.length, passed:categories.length, avgLatencyMs:42,
                categories:categories.map((name,j)=>({name, passed:1, total:1, latencyMs:10+(i*13+j)%72})),
            };
            fs.writeSync(fd, (i ? "," : "") + JSON.stringify(point));
        }
        fs.writeSync(fd, "]");
    } finally { fs.closeSync(fd); }
}

async function time(task, times=1) {
    global.gc?.();
    const start = performance.now();
    for (let i=0; i<times; i++) await task();
    return Math.round((performance.now()-start)*100)/100;
}

// Exercise the actual HTTP client without contacting any external service.
async function compareHttp(reference) {
    const root = path.resolve(__dirname, "..");
    const candidates = (reference ? [path.resolve(reference), root] : [root]).map(dir => {
        const app = path.join(dir, "app-extracted");
        const {HealthCheck} = require(path.join(app, "dist/electron/electron/services/healthCheck"));
        return {version:require(path.join(app, "package.json")).version, health:new HealthCheck(), ms:[]};
    });
    let requests = 0;
    const server = require("node:http").createServer((req, res) => {
        requests++;
        setTimeout(() => { res.writeHead(req.url === "/4" ? 403 : 204); res.end(); }, 100);
    });
    await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
    try {
        const targets = require(path.join(config, "targets.json")).targets.filter(row => row.kind === "https")
            .map((row, i) => ({...row, url:`http://127.0.0.1:${server.address().port}/${i}`}));
        for (let i=0; i<3; i++) {
            for (const candidate of i%2 ? [...candidates].reverse() : candidates) {
                const report = await candidate.health.check({targets}, {fresh:true});
                assert.equal(report.passed, targets.length);
                assert.equal(report.results[4].httpStatus, 403);
                assert.deepEqual(report.results.map(r=>r.key), targets.map(t=>t.key));
                candidate.ms.push(report.durationMs);
            }
        }
        assert.equal(requests, 3 * targets.length * candidates.length);
        console.log(JSON.stringify({requests, runs:candidates.map(({version,ms}) => ({
            version, ms, median:[...ms].sort((a,b)=>a-b)[1]
        }))}));
    } finally { server.close(); }
}

async function run() {
    if (process.argv[2] === "--http") return compareHttp(process.argv[3]);
    const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), "pz-perf-"));
    try {
        fs.mkdirSync(path.join(projectRoot, "core"));
        fs.mkdirSync(path.join(projectRoot, "config"));
        fs.copyFileSync(path.join(config, "presets.json"), path.join(projectRoot, "config/presets.json"));
        const history = new HealthHistory({projectRoot, onLog:assert.fail});
        seedHistory(history.filePath);
        const historyReadMs = await time(()=>history.load());
        assert.equal(history.list().length,4320);
        const historyWriteMs = await time(()=>history.persist());
        const historyReloadMs = await time(()=>history.load());
        assert.equal(history.list().length,4320);
        const profiles = new ProfileStore({projectRoot});
        const reference = await profiles.list();
        const profiles100Ms = await time(()=>profiles.list(),100);
        assert.deepEqual(await profiles.list(), reference);
        const watcher = new AutoBypass({projectRoot, onLog:assert.fail, filterHosts:hosts=>hosts,
            processManager:{currentStatus:()=>({state:"stopped"})}});
        fs.mkdirSync(path.dirname(watcher.filePath),{recursive:true});
        fs.writeFileSync(watcher.filePath, Array.from({length:5000},(_,i)=>`test-${i}.example`).join("\n"));
        await watcher.tick();
        const polls100Ms = await time(()=>watcher.tick(),100);
        assert.equal(watcher.getState().known.length,5000);
        assert.deepEqual(watcher.getState().queued,[]);
        console.log(JSON.stringify({historyReadMs,historyWriteMs,historyReloadMs,profiles100Ms,polls100Ms,
            maxRssMiB:Math.round(process.resourceUsage().maxRSS/1024)}));
    } finally { fs.rmSync(projectRoot,{recursive:true,force:true}); }
}

module.exports = {seedHistory};
if (require.main === module) run().catch(error=>{console.error(error);process.exitCode=1});
