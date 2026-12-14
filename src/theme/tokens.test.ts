import fs from "fs";
import path from "path";

const repoRoot = path.join(__dirname, "..", "..");
const css = fs.readFileSync(path.join(__dirname, "tokens.css"), "utf8");
const design = fs.readFileSync(path.join(repoRoot, "DESIGN.md"), "utf8");

const kebab = (s: string): string => s.replace(/([a-z])([A-Z0-9])/g, "$1-$2").toLowerCase();

const cssVars = (): Map<string, string> => {
  const root = css.slice(css.indexOf(":root {"), css.indexOf("\n}"));
  return new Map(Array.from(root.matchAll(/^\s*(--[\w-]+):\s*(.+);$/gm), (m) => [m[1], m[2].trim()]));
};

/** Each front matter section maps its keys onto the custom properties of tokens.css. */
const prefixes: Record<string, string> = {
  colors: "--",
  fonts: "--font-",
  weights: "--weight-",
  spacing: "--space-",
  rounded: "--radius-",
  sizes: "--",
  motion: "--",
  focus: "--focus-",
};

const frontMatterVars = (): Map<string, string> => {
  const fm = design.split(/^---$/m)[1];
  const vars = new Map<string, string>();
  let section = "";
  fm.split("\n").forEach((line) => {
    const head = /^(\w+):\s*$/.exec(line);
    if (head) {
      section = head[1];
      return;
    }
    const type = /^ {2}(\w+): \{ fontSize: "([^"]+)", lineHeight: "([^"]+)" \}$/.exec(line);
    if (section === "typography" && type) {
      vars.set(`--text-${type[1]}`, type[2]);
      vars.set(`--leading-${type[1]}`, type[3]);
      return;
    }
    const entry = /^ {2}(\w+): "((?:[^"\\]|\\.)*)"$/.exec(line);
    if (entry && prefixes[section]) {
      vars.set(`${prefixes[section]}${kebab(entry[1])}`, entry[2].replace(/\\"/g, '"'));
    }
  });
  return vars;
};

describe("design tokens", () => {
  it("Tests that DESIGN.md's front matter and tokens.css hold the same tokens and values", () => {
    const fromCss = cssVars();
    const fromDesign = frontMatterVars();
    expect(fromCss.size).toBeGreaterThan(100);
    expect(Object.fromEntries(fromDesign)).toEqual(Object.fromEntries(fromCss));
  });
});
