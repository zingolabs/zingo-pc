import React from "react";
import { act, render, screen, waitFor } from "@testing-library/react";
import { ipcRenderer } from "../electronBridge";
import { I18nProvider, pickLanguage, useI18n } from "./I18nProvider";
import { makeI18n } from "./i18n";

jest.mock("../electronBridge");

const Probe = () => {
  const { language, setLanguage, t } = useI18n();
  return (
    <div>
      <span data-testid="language">{language}</span>
      <span data-testid="text">{t("settings.title")}</span>
      <span data-testid="missing">{t("not.a.key", { defaultValue: "fallback" })}</span>
      <button onClick={() => setLanguage("tr")}>switch</button>
    </div>
  );
};

const mount = (saved: unknown) => {
  (ipcRenderer.invoke as jest.Mock).mockImplementation((channel: string) =>
    Promise.resolve(channel === "loadSettings" ? { language: saved } : { saved: true }),
  );
  return render(
    <I18nProvider>
      <Probe />
    </I18nProvider>,
  );
};

describe("pickLanguage", () => {
  it("Tests that the saved language wins over the system's", () => {
    expect(pickLanguage("ru", ["es-ES"])).toBe("ru");
  });

  it("Tests that the first system language the app speaks is used when nothing is saved", () => {
    expect(pickLanguage(undefined, ["de-DE", "pt-BR", "es"])).toBe("pt");
  });

  it("Tests that English is used when no system language matches", () => {
    expect(pickLanguage("xx", ["de", "fr"])).toBe("en");
  });
});

describe("I18nProvider", () => {
  beforeEach(() => jest.clearAllMocks());

  it("Tests that the saved language is loaded and sets the document language", async () => {
    mount("es");
    await waitFor(() => expect(screen.getByTestId("language").textContent).toBe("es"));
    expect(screen.getByTestId("text").textContent).toBe("Parámetros");
    expect(document.documentElement.lang).toBe("es");
  });

  it("Tests that switching language re-renders and saves the choice", async () => {
    mount("en");
    await waitFor(() => expect(screen.getByTestId("text").textContent).toBe("Settings"));
    await act(async () => screen.getByText("switch").click());
    expect(screen.getByTestId("text").textContent).toBe("Ayarlar");
    expect(ipcRenderer.invoke).toHaveBeenCalledWith("saveSettings", { key: "language", value: "tr" });
  });

  it("Tests that a key missing in every language shows its default value", async () => {
    mount("es");
    await waitFor(() => expect(screen.getByTestId("language").textContent).toBe("es"));
    expect(screen.getByTestId("missing").textContent).toBe("fallback");
  });

  const menuSends = () =>
    (ipcRenderer.invoke as jest.Mock).mock.calls.filter(([channel]) => channel === "menu:labels").map(([, l]) => l);

  it("Tests that the menu gets its labels in the saved language, not the system's guess", async () => {
    mount("es");
    await waitFor(() => expect(menuSends()).toHaveLength(1));
    expect(menuSends()[0]).toMatchObject({ settings: "&Parámetros", copy: "Copiar" });
  });

  it("Tests that switching language sends the menu its labels again", async () => {
    mount("en");
    await waitFor(() => expect(menuSends()).toHaveLength(1));
    await act(async () => screen.getByText("switch").click());
    await waitFor(() => expect(menuSends()).toHaveLength(2));
    expect(menuSends()[1]).toMatchObject({ settings: "&Ayarlar", quit: "Çı&kış" });
  });
});

describe("placeholders", () => {
  it("fills {name} as mobile's strings write it", () => {
    const i18n = makeI18n();
    expect(i18n.t("dashboard.scanning", { n: "42" })).toBe("Scanning 42%");
  });
});
