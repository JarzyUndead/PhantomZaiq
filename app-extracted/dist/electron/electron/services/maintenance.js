"use strict";
const fs=require("node:fs/promises");
const {createReadStream}=require("node:fs");
const path=require("node:path");
const {createHash}=require("node:crypto");

async function atomic(file,text){
    await fs.writeFile(file+".tmp",text,"utf8");
    await fs.rename(file+".tmp",file);
}

async function readPrefs(file,normalize){
    const raw=await fs.readFile(file,"utf8");
    const obj=JSON.parse(raw);
    if(!obj||Array.isArray(obj)||typeof obj!=="object"||!Object.keys(normalize({})).some(key=>Object.hasOwn(obj,key)))
        throw Error("Invalid settings");
    return normalize(obj);
}

async function loadPrefs(file,normalize){
    let missing=false;
    try{
        const prefs=await readPrefs(file,normalize);
        const text=JSON.stringify(prefs);
        const copy=await readPrefs(file+".bak",normalize).catch(()=>null);
        if(JSON.stringify(copy)!==text){
            try{await atomic(file+".bak",text)}
            catch{return {prefs,state:"unsaved"}}
        }
        return {prefs,state:"ok"};
    }catch(error){missing=error.code==="ENOENT"}
    let prefs;
    try{prefs=await readPrefs(file+".bak",normalize)}
    catch(error){
        if(missing&&error.code==="ENOENT")return {prefs:normalize({}),state:"ok"};
    }
    if(!missing){
        try{await fs.copyFile(file,file+".damaged")}
        catch{return {prefs:prefs??normalize({}),state:"unsaved"}}
    }
    if(!prefs)return {prefs:normalize({}),state:"defaults"};
    try{await atomic(file,JSON.stringify(prefs));return {prefs,state:"restored"}}
    catch{return {prefs,state:"unsaved"}}
}

async function savePrefs(file,prefs,normalize){
    let previous;
    try{previous=await readPrefs(file,normalize)}catch(error){
        if(error.code&&error.code!=="ENOENT")throw error;
    }
    if(previous)await atomic(file+".previous",JSON.stringify(previous));
    await atomic(file,JSON.stringify(prefs));
    try{await atomic(file+".bak",JSON.stringify(prefs));return true}
    catch{
        // A stale backup could re-enable an old schedule or network checks.
        await fs.unlink(file+".bak").catch(()=>{});
        return false;
    }
}

const digestPattern=/^[a-f0-9]{64}$/i;
async function hashFile(file){
    const hash=createHash("sha256");
    for await(const chunk of createReadStream(file))hash.update(chunk);
    return hash.digest("hex");
}
async function checkPackage(file,expected){
    if(typeof expected!=="string"||!digestPattern.test(expected))throw Error("Invalid SHA-256");
    if(!/\.(zip|exe)$/i.test(file))throw Error("Expected ZIP or EXE");
    const info=await fs.stat(file);
    if(!info.isFile()||!info.size||info.size>2**30)throw Error("Expected file: 1 B – 1 GiB");
    const hash=await hashFile(file);
    return {name:path.basename(file),hash,match:hash===expected.toLowerCase()};
}
async function manifest(appPath){
    const data=JSON.parse(await fs.readFile(path.join(appPath,"integrity.json"),"utf8"));
    const required=["package.json","dist/electron/electron/main.js","dist/electron/electron/preload.js",
        "dist/renderer/index.html","dist/renderer/v2/app.js","assets/PzMonitor.exe"];
    if(!data||required.some(key=>!Object.hasOwn(data,key))||
        Object.entries(data).some(([name,hash])=>typeof hash!=="string"||!digestPattern.test(hash)||
            (name!=="package.json"&&name!=="assets/PzMonitor.exe"&&
            (!name.startsWith("dist/")||name.includes("..")||/[\\:]/.test(name)))))
        throw Error("Некорректный манифест");
    return data;
}
module.exports={loadPrefs,savePrefs,readPrefs,hashFile,checkPackage,manifest};
