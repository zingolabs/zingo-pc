import fs from "fs";
import path from "path";
import { MENU_KEYS, menuLabelsFor } from "./menuLabels";
import { makeI18n } from "./i18n";
import en from "./translations/en.json";
import es from "./translations/es.json";
import pt from "./translations/pt.json";
import ru from "./translations/ru.json";
import tr from "./translations/tr.json";

const repoRoot = path.join(__dirname, "..", "..");
const electronSource: string = fs.readFileSync(path.join(repoRoot, "public", "electron.js"), "utf8");
const preloadSource: string = fs.readFileSync(path.join(repoRoot, "public", "preload.js"), "utf8");

// Main's English fallback, read from its source: it is the object literal after `const MENU_EN =`.
const menuEnLiteral: string = electronSource.slice(
  electronSource.indexOf("const MENU_EN = ") + "const MENU_EN = ".length,
  electronSource.indexOf("};", electronSource.indexOf("const MENU_EN = ")) + 1,
);
// One `key: "label",` per line, the key quoted when it holds a dash.
const MENU_EN: Record<string, string> = Object.fromEntries(
  [...menuEnLiteral.matchAll(/^\s*"?([a-z-]+)"?: "([^"]*)",$/gm)].map((m) => [m[1], m[2]]),
);

const translations: Record<string, { menu?: Record<string, string> }> = { en, es, pt, ru, tr };

describe("application menu labels", () => {
  it("Tests that main's English fallback has exactly the renderer's menu keys", () => {
    expect(Object.keys(MENU_EN).sort()).toEqual([...MENU_KEYS].sort());
  });

  it("Tests that the English translation and main's fallback say the same", () => {
    expect(en.menu).toEqual(MENU_EN);
  });

  it.each(Object.keys(translations))("Tests that every menu label is translated in %s", (language) => {
    const menu = translations[language].menu ?? {};
    MENU_KEYS.forEach((key) => expect(menu[key]?.trim()).toBeTruthy());
  });

  it("Tests that every label the menu draws is one of the keys, and no label is written in place", () => {
    const used = [...electronSource.matchAll(/\bL\("([a-z-]+)"\)/g)].map((m) => m[1]);
    used.forEach((key) => expect(MENU_KEYS).toContain(key));
    expect(new Set(used).size).toBe(MENU_KEYS.length);
    // Only the app's name and the developer-only inspector stay as written.
    const literal = [...electronSource.matchAll(/\blabel: "([^"]+)"/g)].map((m) => m[1]);
    expect(literal.sort()).toEqual(["Inspect element", "Zingo PC"]);
  });

  it("Tests that the renderer may send the labels to main", () => {
    expect(preloadSource).toContain('"menu:labels",');
    expect(electronSource).toContain('ipcMain.handle("menu:labels"');
  });

  it("Tests that the renderer may show or hide the Migration entry, hidden until it does", () => {
    expect(preloadSource).toContain('"menu:migration",');
    expect(electronSource).toContain('ipcMain.handle("menu:migration"');
    expect(electronSource).toContain("let menuMigration = false;");
    expect(electronSource).toContain('{ label: L("migration"), visible: menuMigration,');
  });

  it("Tests that the labels are gathered in the language asked for", () => {
    const i18n = makeI18n();
    const labels = menuLabelsFor((key, options) => i18n.t(key, { ...options, locale: "es" }));
    expect(labels.settings).toBe("&Parámetros");
    expect(Object.keys(labels)).toHaveLength(MENU_KEYS.length);
  });
});
