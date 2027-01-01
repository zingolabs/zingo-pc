import { typedNative } from "./rpc/ffi";

export const native = typedNative(window.electronAPI.native);
export const clipboard = window.electronAPI.clipboard;
export const shell = window.electronAPI.shell;
export const ipcRenderer = window.electronAPI.ipcRenderer;
export const fs = window.electronAPI.fs;
export const isSandboxed = window.electronAPI.isSandboxed;
export const isFlatpak = window.electronAPI.isFlatpak;
