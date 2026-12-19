const fs=require("node:fs");
const path=require("node:path");
const crypto=require("node:crypto");
const base=path.resolve(__dirname,"../app-extracted");
const hashes={};
for(const [name,file] of [["package.json",path.join(base,"package.json")],
    ["assets/PzMonitor.exe",path.join(base,"../resources/assets/PzMonitor.exe")]]){
    hashes[name]=crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}
for(const file of fs.readdirSync(path.join(base,"dist"),{recursive:true,withFileTypes:true})){
    if(!file.isFile())continue;
    const name=path.join(file.parentPath,file.name);
    hashes[path.relative(base,name).replaceAll("\\","/")]=crypto.createHash("sha256").update(fs.readFileSync(name)).digest("hex");
}
fs.writeFileSync(path.join(base,"integrity.json"),JSON.stringify(hashes,null,2));
