import { serverHost } from "./serverHost";

test.each([
  ["https://zec.global:443", "zec.global"],
  ["https://zec.global", "zec.global"],
  ["http://127.0.0.1:9067/", "127.0.0.1"],
  ["zec.rocks:443", "zec.rocks"],
  ["", ""],
])("Tests that %s is shown as %s", (uri, host) => expect(serverHost(uri)).toBe(host));
