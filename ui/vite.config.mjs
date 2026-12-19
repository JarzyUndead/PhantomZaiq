import {defineConfig} from "vite";
import {readFileSync} from "node:fs";
import {fileURLToPath} from "node:url";

const renderer = fileURLToPath(new URL("../app-extracted/dist/renderer/", import.meta.url));
// Isolate the 1.3 screens. Do not mount another React root or bundle a second React.
function compatibility() {
  const file = renderer + "assets/index-DwsBoaAj.js";
  return {
    name: "pz-compatibility",
    resolveId(id) { if (id === "pz-legacy") return "\0pz-legacy"; },
    load(id) {
      if (id !== "\0pz-legacy") return;
      this.addWatchFile(file);
      const source = readFileSync(file, "utf8");
      const start = source.indexOf("/**", source.indexOf("var sp=lp();"));
      const end = source.indexOf("function p0(){");
      if (start < 0 || end <= start || !source.includes("function Kp(")) this.error("Unsupported 1.3 bundle");
      const code = source.slice(start,end).replace('new URL("logo-mark-B9eUfk3-.png",import.meta.url)',
        'new URL("./assets/logo-mark-B9eUfk3-.png",document.baseURI)');
      return `import * as v from 'react'; import * as l from 'react/jsx-runtime';
        ${code}
        export {Ip as Notifications,Tp as Engine,qr as useEngine,os as useNotices,
          ss as faq,Jp as license,ha as telegram,gh as github,Dp as Commands,Op as Welcome,
          Bp as History, PzExtras as Integrations, Up as Title};`;
    }
  };
}
export default defineConfig({
  base:"./", plugins:[compatibility()],
  build:{target:"chrome120",outDir:renderer+"v2",emptyOutDir:true,
    rollupOptions:{input:"src/main.tsx",output:{entryFileNames:"app.js",assetFileNames:"[name][extname]"}}}
});
