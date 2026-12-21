/** "https://zec.global:443" as "zec.global": the server's name alone, for where there is no room. */
export const serverHost = (uri: string): string =>
  uri
    .replace(/^[a-z][a-z\d+.-]*:\/\//i, "")
    .replace(/\/.*$/, "")
    .replace(/:\d+$/, "");
