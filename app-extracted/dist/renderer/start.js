if (new URLSearchParams(location.search).has("classic")) {
  await import("./assets/index-DwsBoaAj.js");
} else {
  try { await import("./v2/app.js"); }
  catch (error) {
    console.error("Не удалось загрузить интерфейс 2.0", error);
    location.replace("./index.html?classic");
  }
}
