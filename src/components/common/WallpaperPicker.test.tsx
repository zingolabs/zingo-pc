import React from "react";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { render } from "../../test-utils";
import { ipcRenderer } from "../../electronBridge";
import { useWallpaper, WallpaperProvider } from "../../wallpaper/WallpaperProvider";
import { wallpaperUrl } from "../../wallpaper/scenes";
import { WallpaperBackdrop } from "../ui/Wallpaper";
import WallpaperPicker from "./WallpaperPicker";

jest.mock("../../electronBridge");

const renderPicker = () =>
  render(
    <WallpaperProvider>
      <WallpaperBackdrop />
      <WallpaperPicker isOpen onClose={jest.fn()} />
    </WallpaperProvider>,
  );

describe("WallpaperPicker", () => {
  beforeEach(() => {
    (ipcRenderer.invoke as jest.Mock).mockReset().mockResolvedValue({});
  });

  it("Tests that Green valley is the default, of four tiles, and moves", async () => {
    renderPicker();
    const tiles = screen.getAllByRole("radio");
    expect(tiles.map((t) => t.textContent)).toEqual(["Green valley", "Jade islands", "Cypherpunk", "No wallpaper"]);
    expect(screen.getByRole("radio", { name: "Green valley" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("checkbox", { name: "Animate wallpaper" })).toBeChecked();
    await waitFor(() => expect(ipcRenderer.invoke).toHaveBeenCalledWith("loadSettings"));
    expect(screen.getByTestId("wallpaper")).toHaveAttribute("data-wallpaper", "valley");
  });

  it("Tests that a pick applies at once and is saved, and No wallpaper leaves the plain canvas", async () => {
    renderPicker();
    fireEvent.click(screen.getByRole("radio", { name: "Cypherpunk" }));
    expect(screen.getByTestId("wallpaper")).toHaveAttribute("data-wallpaper", "cypherpunk");
    await waitFor(() =>
      expect(ipcRenderer.invoke).toHaveBeenCalledWith("saveSettings", { key: "wallpaper", value: "cypherpunk" }),
    );
    fireEvent.click(screen.getByRole("radio", { name: "No wallpaper" }));
    expect(screen.queryByTestId("wallpaper")).not.toBeInTheDocument();
  });

  it("Tests that the saved choice is read back, and Animate is saved", async () => {
    (ipcRenderer.invoke as jest.Mock).mockResolvedValue({ wallpaper: "islands", animatewallpaper: false });
    renderPicker();
    await waitFor(() =>
      expect(screen.getByRole("radio", { name: "Jade islands" })).toHaveAttribute("aria-checked", "true"),
    );
    expect(screen.getByRole("checkbox", { name: "Animate wallpaper" })).not.toBeChecked();
    fireEvent.click(screen.getByRole("checkbox", { name: "Animate wallpaper" }));
    await waitFor(() =>
      expect(ipcRenderer.invoke).toHaveBeenCalledWith("saveSettings", { key: "animatewallpaper", value: true }),
    );
  });

  it("Tests that opening it once takes its New tag away for good", async () => {
    const Tag = () => <span>{useWallpaper().isNew ? "New" : "Seen"}</span>;
    const show = (isOpen: boolean) => (
      <WallpaperProvider>
        <Tag />
        <WallpaperPicker isOpen={isOpen} onClose={jest.fn()} />
      </WallpaperProvider>
    );
    const { rerender } = render(show(false));
    expect(await screen.findByText("New")).toBeInTheDocument();
    rerender(show(true));
    expect(screen.getByText("Seen")).toBeInTheDocument();
    await waitFor(() =>
      expect(ipcRenderer.invoke).toHaveBeenCalledWith("saveSettings", { key: "wallpaperseen", value: true }),
    );
  });

  it("Tests that a still scene carries no motion and a moving one does", () => {
    const decode = (url: string) => decodeURIComponent(url.split(",")[1]);
    expect(decode(wallpaperUrl("valley", true))).toContain("@keyframes");
    expect(decode(wallpaperUrl("valley", false))).not.toContain("@keyframes");
    expect(wallpaperUrl("none", true)).toBe("");
  });
});
