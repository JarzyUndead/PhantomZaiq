import {rcedit} from "rcedit";
import {readFileSync} from "node:fs";
const {version}=JSON.parse(readFileSync(new URL("../app-extracted/package.json",import.meta.url)));
await rcedit(process.argv[2],{"file-version":version,"product-version":version});
