// Патчит resources/config/presets.json:
//  - подключает авто-хостлист (--hostlist-auto) во всех пресетах;
//  - добавляет входящий перехват для детектора блокировок;
//  - добавляет список процессов анти-читов и пустой профиль-исключение;
//  - чинит и делает безопасными игровые профили GameFilter TCP/UDP;
//  - создаёт универсальный пресет "auto" (сайты + игры).
//
// Запуск: node scripts/patch-presets.mjs <путь к presets.json>

import { readFileSync, writeFileSync } from "node:fs";

const file = process.argv[2];
if (!file) {
  console.error("usage: node patch-presets.mjs <presets.json>");
  process.exit(1);
}

const config = JSON.parse(readFileSync(file, "utf8"));
const AUTO_LIST = "runtime/lists/list-auto.txt";
const POPULAR_LIST = "runtime/lists/list-popular.txt";
const ALL_PORTS = "1-65535";
const GAME_PORTS = "1024-65535";

// Процессы анти-читов и защит: их трафик не должен изменяться.
// Имена EXE-файлов, регистр не важен (движок сравнивает без учёта регистра).
const ANTICHEAT_PROCESSES = [
  // Easy Anti-Cheat (EAC / EOS)
  "EasyAntiCheat.exe",
  "EasyAntiCheat_EOS.exe",
  "EasyAntiCheat_Setup.exe",
  "start_protected_game.exe",
  // BattlEye
  "BEService.exe",
  "BEService_x64.exe",
  "BEClient.exe",
  "BEServer.exe",
  "BEServer_x64.exe",
  // Riot Vanguard
  "vgc.exe",
  "vgtray.exe",
  // FACEIT / ESEA
  "FACEITClient.exe",
  "faceitclient.exe",
  "faceit.exe",
  "ESEAClient.exe",
  // PunkBuster
  "PnkBstrA.exe",
  "PnkBstrB.exe",
  "PnkBstrK.exe",
  // nProtect GameGuard
  "GameGuard.des",
  "GameGuard64.des",
  "GameMon.des",
  "GameMon64.des",
  "nProtect.exe",
  "npGame.exe",
  "npggNT.des",
  "npkcrypt.exe",
  "NPGameMon.exe",
  // XignCode3 / Wellbia
  "xigncode3.exe",
  "XignCode3.exe",
  "xigncode.exe",
  // EA anti-cheat
  "EAAntiCheat.GameService.exe",
  "EAAntiCheat.GameServiceLauncher.exe",
  "EAAntiCheat.Installer.exe",
  // Denuvo Anti-Cheat
  "DenuvoAntiCheat.exe",
  "DenuvoAntiCheatService.exe",
  // Activision Ricochet
  "Ricochet.exe",
  // прочие
  "BlackCipher.aes",
  "BlackCipher64.aes",
  "mhyprot2.exe",
  "mhyprot3.exe",
  "SGuard64.exe",
  "SGuardSvc64.exe",
  "ACE-Guard Client.exe",
];
const APPLIST_ARG = `--applist=anticheat:${ANTICHEAT_PROCESSES.join(",")}`;

function autoArgs(kind) {
  const common = [
    `--hostlist-auto=${AUTO_LIST}`,
    "--hostlist-auto-fail-threshold=2",
    "--hostlist-auto-fail-time=120",
  ];
  if (kind === "tls") {
    return [
      ...common,
      "--hostlist-auto-retrans-threshold=2",
      "--hostlist-auto-retrans-maxseq=32768",
      "--hostlist-auto-incoming-maxseq=4096",
      "--hostlist-auto-retrans-reset=1",
    ];
  }
  return [...common, "--hostlist-auto-udp-out=4", "--hostlist-auto-udp-in=1"];
}

function addAfter(args, anchor, additions) {
  const bases = new Set(additions.map((item) => item.split("=")[0]));
  const result = args.filter((arg) => !bases.has(arg.split("=")[0]));
  const index = anchor ? result.indexOf(anchor) : -1;
  if (index === -1) result.push(...additions);
  else result.splice(index + 1, 0, ...additions);
  return result;
}

function rebuildArgs(preset) {
  const blocks = [
    ...preset.templates.map((t) => t.args),
    ...preset.profiles.map((p) => p.args),
  ].filter((block) => block.length > 0);
  return [...preset.globalArgs, ...blocks.flat()];
}

function addInbound(globalArgs) {
  const result = [...globalArgs];
  for (const prefix of ["--wf-tcp", "--wf-udp"]) {
    const outArg = result.find((arg) => arg.startsWith(`${prefix}-out=`));
    if (!outArg) continue;
    const value = outArg.slice(outArg.indexOf("=") + 1);
    const inArg = `${prefix}-in=${value}`;
    if (!result.some((arg) => arg.startsWith(`${prefix}-in=`))) {
      const index = result.indexOf(outArg);
      result.splice(index + 1, 0, inArg);
    }
  }
  return result;
}

function ensureAnticheatApplist(globalArgs) {
  const result = globalArgs.filter((arg) => !arg.startsWith("--applist=anticheat:"));
  result.push(APPLIST_ARG);
  return result;
}

function anticheatProfile() {
  return {
    name: "Anti-Cheat (без вмешательства)",
    args: [
      "--name=Anti-Cheat (без вмешательства)",
      "--filter-applist=anticheat",
    ],
  };
}

function gameTcpProfile() {
  return {
    name: "GameFilter TCP",
    args: [
      "--name=GameFilter TCP",
      `--filter-tcp=${GAME_PORTS}`,
      "--filter-app-status=known",
      "--import=h",
      "--out-range=-n6",
      "--payload=unknown",
      "--lua-desync=fake:blob=stun2:tcp_ts=-600000:repeats=4",
      "--lua-desync=fake:blob=tls_google2:tcp_ts=-600000:repeats=4",
      "--lua-desync=fakedsplit:tcp_ts=-600000:repeats=4",
    ],
  };
}

function gameUdpProfile() {
  return {
    name: "GameFilter UDP",
    args: [
      "--name=GameFilter UDP",
      `--filter-udp=${GAME_PORTS}`,
      "--filter-app-status=known",
      "--import=h",
      "--out-range=-n4",
      "--payload=unknown",
      // badsum: сервер (и анти-чит) отбросит фейковый UDP-пакет ещё на уровне ОС,
      // а DPI его увидит. Это снижает риск ложных срабатываний анти-читов.
      "--lua-desync=fake:blob=ACTIVE_GAME:repeats=8:badsum",
    ],
  };
}

function normalizeGameProfiles(preset) {
  const profiles = [];
  let anticheatInserted = false;
  let gameTcpInserted = false;
  let gameUdpInserted = false;
  for (const profile of preset.profiles) {
    if (profile.name === "Anti-Cheat (без вмешательства)") continue;
    if (profile.name === "GameFilter TCP") {
      if (!anticheatInserted) {
        profiles.push(anticheatProfile());
        anticheatInserted = true;
      }
      if (!gameTcpInserted) {
        profiles.push(gameTcpProfile());
        gameTcpInserted = true;
      }
      continue;
    }
    if (profile.name === "GameFilter UDP") {
      if (!anticheatInserted) {
        profiles.push(anticheatProfile());
        anticheatInserted = true;
      }
      if (!gameUdpInserted) {
        profiles.push(gameUdpProfile());
        gameUdpInserted = true;
      }
      continue;
    }
    profiles.push(profile);
  }
  if (!anticheatInserted) profiles.push(anticheatProfile());
  if (!gameTcpInserted) profiles.push(gameTcpProfile());
  if (!gameUdpInserted) profiles.push(gameUdpProfile());
  preset.profiles = profiles;
}

function addPopularHostlist(args) {
  const arg = `--hostlist=${POPULAR_LIST}`;
  if (args.includes(arg)) return args;
  const result = [...args];
  const anchor = result.indexOf("--hostlist=runtime/lists/list-main-user.txt");
  if (anchor !== -1) result.splice(anchor + 1, 0, arg);
  else result.push(arg);
  return result;
}

// 1. Все существующие пресеты: авто-детектор, входящий перехват, анти-чит и игры.
for (const preset of config.presets) {
  preset.globalArgs = ensureAnticheatApplist(addInbound(preset.globalArgs));
  for (const profile of preset.profiles) {
    if (profile.name === "Domain TLS") {
      profile.args = addAfter(addPopularHostlist(profile.args), "--import=h", autoArgs("tls"));
    } else if (profile.name === "Domain Quic") {
      profile.args = addAfter(addPopularHostlist(profile.args), "--import=h", autoArgs("udp"));
    }
  }
  normalizeGameProfiles(preset);
  preset.args = rebuildArgs(preset);
}

// 2. Универсальный пресет "auto" — любой сайт и любая игра.
const existingAuto = config.presets.findIndex((p) => p.id === "auto");
if (existingAuto !== -1) config.presets.splice(existingAuto, 1);

const autoPreset = {
  id: "auto",
  name: "Авто-обход (сайты и игры)",
  group: "base",
  file: "builtin/auto",
  profiles: [
    {
      name: "Auto QUIC",
      args: [
        "--name=Auto QUIC",
        "--filter-udp=*",
        "--hostlist=runtime/lists/list-main.txt",
        "--hostlist=runtime/lists/list-main-user.txt",
        `--hostlist=${POPULAR_LIST}`,
        "--import=h",
        ...autoArgs("udp"),
        "--payload=quic_initial",
        "--lua-desync=fake:blob=quic_google2:repeats=4",
        "--lua-desync=fake:blob=quic_google3:repeats=1",
        "--lua-desync=send:repeats=1:dir=out",
      ],
    },
    {
      name: "Discord Voice",
      args: [
        "--name=Discord Voice",
        "--filter-udp=19294-19344,50000-50100",
        "--filter-l7=discord,stun",
        "--payload=discord_ip_discovery,stun",
        "--lua-desync=fake:blob=ACTIVE_DISCORD:repeats=6",
        "--lua-desync=fake:blob=quic_google2:repeats=3",
      ],
    },
    {
      name: "Discord Media",
      args: [
        "--name=Discord Media",
        "--filter-tcp=2053,2083,2087,2096,8443",
        "--hostlist-domains=discord.media",
        "--payload=tls_client_hello",
        "--lua-desync=fake:blob=fake_default_tls:tls_mod=rnd,dupsid,sni=www.google.com:tcp_ts=-600000:ip_id=zero:repeats=5",
        "--lua-desync=fakedsplit:pos=1,sld+1,midsld+1:tcp_ts=-600000:nofake4:ip_id=zero:repeats=5",
      ],
    },
    {
      name: "Youtube",
      args: [
        "--name=Youtube",
        "--filter-tcp=443",
        "--hostlist=runtime/lists/list-google.txt",
        "--payload=tls_client_hello",
        "--lua-desync=fake:blob=fake_default_tls:tls_mod=rnd,dupsid,sni=www.google.com:tcp_ts=-600000:ip_id=zero:repeats=6",
        "--lua-desync=fakedsplit:pos=1,sld+1,midsld+1:tcp_ts=-600000:seqovl=620:nofake4:ip_id=zero:repeats=5",
      ],
    },
    {
      name: "Auto TLS",
      args: [
        "--name=Auto TLS",
        "--filter-tcp=*",
        "--hostlist=runtime/lists/list-main.txt",
        "--hostlist=runtime/lists/list-main-user.txt",
        `--hostlist=${POPULAR_LIST}`,
        "--import=h",
        ...autoArgs("tls"),
        "--payload=tls_client_hello",
        "--lua-desync=fake:blob=stun2:tcp_ts=-600000:repeats=6",
        "--lua-desync=fake:blob=tls_google2:tcp_ts=-600000:repeats=6",
        "--lua-desync=fakedsplit:tcp_ts=-600000:repeats=6",
        "--payload=http_req",
        "--lua-desync=fake:blob=tls_sferum:tcp_ts=-600000:repeats=6",
        "--lua-desync=fakedsplit:tcp_ts=-600000:repeats=6",
      ],
    },
    // Анти-чит исключается до fallback- и игровых профилей.
    anticheatProfile(),
    {
      // Ловит TLS/HTTP без SNI/Host (ECH, IP-литералы).
      name: "Auto TLS (без SNI)",
      args: [
        "--name=Auto TLS (без SNI)",
        "--filter-tcp=*",
        "--import=h",
        "--payload=tls_client_hello",
        "--lua-desync=fake:blob=tls_google2:tcp_ts=-600000:repeats=6",
        "--lua-desync=fakedsplit:tcp_ts=-600000:repeats=6",
        "--payload=http_req",
        "--lua-desync=fake:blob=tls_sferum:tcp_ts=-600000:repeats=6",
        "--lua-desync=fakedsplit:tcp_ts=-600000:repeats=6",
      ],
    },
    {
      name: "Auto QUIC (без SNI)",
      args: [
        "--name=Auto QUIC (без SNI)",
        "--filter-udp=*",
        "--import=h",
        "--payload=quic_initial",
        "--lua-desync=fake:blob=quic_google2:repeats=4",
        "--lua-desync=fake:blob=quic_google3:repeats=1",
        "--lua-desync=send:repeats=1:dir=out",
      ],
    },
    gameTcpProfile(),
    gameUdpProfile(),
  ],
  globalArgs: [
    `--wf-tcp-out=${ALL_PORTS}`,
    `--wf-tcp-in=${ALL_PORTS}`,
    `--wf-udp-out=${ALL_PORTS}`,
    `--wf-udp-in=${ALL_PORTS}`,
    APPLIST_ARG,
    "--lua-init=@runtime/lua/blobs.lua",
    "--lua-init=@runtime/lua/net-lib.lua",
    "--lua-init=@runtime/lua/net-antidpi.lua",
  ],
  templates: [
    {
      name: "i",
      args: [
        "--template=i",
        "--ipset-exclude=runtime/lists/ipset-exclude.txt",
        "--ipset-exclude=runtime/lists/ipset-exclude-user.txt",
      ],
    },
    {
      name: "h",
      args: [
        "--template=h",
        "--hostlist-exclude=runtime/lists/list-exclude.txt",
        "--hostlist-exclude=runtime/lists/list-exclude-user.txt",
        "--import=i",
      ],
    },
  ],
  args: [],
  placeholders: [],
};
autoPreset.args = rebuildArgs(autoPreset);
config.presets.unshift(autoPreset);
config.generatedAt = new Date().toISOString();
config.source = "PhantomZaiq fork by JarzyUndead (based on Zaiq by Andrey Morozov / andmz)";

writeFileSync(file, `${JSON.stringify(config, null, 2)}\n`, "utf8");
console.log(`patched ${file}: presets=${config.presets.length}`);
