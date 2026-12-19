import {defineConfig} from "@playwright/test";
export default defineConfig({
  testDir:"tests",timeout:20000,expect:{timeout:3500},
  use:{launchOptions:{args:["--allow-file-access-from-files"]},viewport:{width:1200,height:800}}
});
