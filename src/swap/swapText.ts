/**
 * A sentence the swap layer puts to the user, kept as a translation key so
 * the layer stays free of the app's language. Provider prose that no key can
 * say comes through as written.
 */
export type SwapTextType =
  | { kind: "key"; key: string; params?: Readonly<Record<string, string | SwapTextType>> }
  | { kind: "raw"; text: string };

export const swapKey = (key: string, params?: Readonly<Record<string, string | SwapTextType>>): SwapTextType => ({
  kind: "key",
  key,
  params,
});

export const swapRaw = (text: string): SwapTextType => ({ kind: "raw", text });

/** The text in the app's language: each param is rendered first, then handed to the translation. */
export function renderSwapText(
  text: SwapTextType,
  translate: (key: string, params: Record<string, string>) => string,
): string {
  if (text.kind === "raw") return text.text;
  const params: Record<string, string> = Object.fromEntries(
    Object.entries(text.params ?? {}).map(([name, value]) => [
      name,
      typeof value === "string" ? value : renderSwapText(value, translate),
    ]),
  );
  return translate(text.key, params);
}
