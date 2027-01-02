import React, { useState } from "react";
import { CheckIcon, ChevronDownIcon, ChevronRightIcon, XIcon } from "lucide-react";
import { ServerChainNameEnum } from "../appstate";
import Utils from "../../utils/utils";
import { probeServer } from "../../utils/probeServer";
import Button from "../ui/Button";
import Icon from "../ui/Icon";
import styles from "./ServerModal.module.css";

type Tone = "ok" | "bad" | "warn" | "";
type Line = { text: string; tone: Tone; final?: boolean; details?: string };

/** The LightdInfo a verified probe carries, on one line. */
const detailsLine = (details: string): string => {
  try {
    const info = JSON.parse(details);
    return `version: ${info.version} | chainName: ${info.chain_name} | blockHeight: ${info.latest_block_height} | saplingActivationHeight: ${info.sapling_activation_height} | vendor: ${info.vendor}`;
  } catch {
    return details;
  }
};

/** host:port as the test names it: the port a lightwalletd URI defaults to when none is typed. */
const hostPort = (uri: string): string => {
  const m = /^(?:https?:\/\/)?([^/:\s]+)(?::(\d+))?/i.exec(uri.trim());
  if (!m) return uri;
  return `${m[1]}:${m[2] ?? (/^http:/i.test(uri.trim()) ? "80" : "443")}`;
};

const strip = (uri: string): string =>
  uri
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\/$/, "");

type CustomServerTestProps = {
  /** As typed; the parent remounts this on every change, so a log never outlives its URI. */
  uri: string;
  /** The wallet's network: the server must be on it. */
  chainName: ServerChainNameEnum;
  currentUri: string;
};

/**
 * Test server, for a typed URI: probes it straight, outside the wallet, and says
 * how far it got (name resolved, connected, answered, network). The wallet is not
 * touched, so a server that fails leaves nothing to undo.
 */
const CustomServerTest: React.FC<CustomServerTestProps> = ({ uri, chainName, currentUri }) => {
  const [testing, setTesting] = useState<boolean>(false);
  const [lines, setLines] = useState<Line[]>([]);
  const [detailsOpen, setDetailsOpen] = useState<boolean>(false);

  const run = async () => {
    const addr = hostPort(uri);
    const first: Line = { text: `Testing ${addr}…`, tone: "" };
    setDetailsOpen(false);
    setTesting(true);
    setLines([first]);
    const fail = (...rest: Line[]) => {
      setLines([first, ...rest]);
      setTesting(false);
    };
    const bad = (text: string, details?: string): Line => ({ text, tone: "bad", details: details || undefined });
    const fix = (text: string): Line => ({ text, tone: "bad", final: true });
    const result = await probeServer(uri.trim());
    if (!result.ok) {
      fail(bad(result.error.message), fix("Check the address and try again."));
      return;
    }
    const probe = result.value;
    if (probe.outcome === "unresolved") {
      fail(bad(`Couldn't resolve ${probe.host}`, probe.cause), fix("Check the host for typos."));
      return;
    }
    const ip = probe.resolved[0] ?? probe.host;
    const reached: Line = { text: probe.literal ? `Using address ${ip}` : `DNS resolved to ${ip}`, tone: "ok" };
    if (probe.outcome === "unreachable") {
      fail(
        reached,
        bad(`Couldn't connect to ${probe.host}:${probe.port}`, probe.cause),
        fix("Check that your node is running and the port is open."),
      );
      return;
    }
    if (probe.outcome === "noAnswer") {
      fail(
        reached,
        bad(`No response on port ${probe.port} after ${probe.afterSeconds} s`),
        fix("Check that your node is running and the port is open."),
      );
      return;
    }
    if (probe.outcome === "refused") {
      fail(
        reached,
        bad("The server answered with an error", probe.cause),
        fix("Check that this is a Zcash indexer (zingod, Zaino or lightwalletd)."),
      );
      return;
    }
    const network = Utils.chainDisplayName(chainName);
    const details = detailsLine(probe.details);
    const answered: Line = { text: `GetLightdInfo responded in ${probe.latencyMs} ms`, tone: "ok" };
    if (probe.chainName !== chainName) {
      const theirs = Utils.chainDisplayName(probe.chainName as ServerChainNameEnum) || probe.chainName;
      setLines([
        first,
        reached,
        answered,
        { text: `chainName is "${probe.chainName}", expected "${chainName}"`, tone: "bad", details },
        { text: `This server is on ${theirs}, not ${network}.`, tone: "bad", final: true },
      ]);
    } else {
      setLines([
        first,
        reached,
        answered,
        {
          text: `Endpoint verified: ${network}, block ${probe.blockHeight.toLocaleString("en-US")}`,
          tone: "ok",
          details,
        },
        strip(uri) === strip(currentUri)
          ? { text: "Works. This is the server Zingo is using.", tone: "ok", final: true }
          : { text: "Works, but it isn't in use yet. Press Use this server to use it.", tone: "warn", final: true },
      ]);
    }
    setTesting(false);
  };

  return (
    <div className={styles.test}>
      <Button variant="secondary" busy={testing} disabled={!uri.trim()} onClick={run}>
        {testing ? "Testing…" : "Test server"}
      </Button>
      {lines.length > 0 && (
        <div className={styles.log} aria-live="polite">
          {lines.map((line) =>
            line.final ? (
              <div key={line.text} className={`${styles.logFinal} ${line.tone ? styles[line.tone] : ""}`}>
                {line.text}
              </div>
            ) : (
              <div key={line.text}>
                <div className={`${styles.logStep} ${line.tone === "bad" ? styles.bad : ""}`}>
                  <span className={`${styles.logMark} ${line.tone ? styles[line.tone] : ""}`}>
                    {line.tone === "ok" ? (
                      <Icon icon={CheckIcon} size="sm" />
                    ) : line.tone === "bad" ? (
                      <Icon icon={XIcon} size="sm" />
                    ) : (
                      "·"
                    )}
                  </span>
                  <span>{line.text}</span>
                </div>
                {line.details && (
                  <>
                    <button
                      type="button"
                      className={styles.logDetailsButton}
                      aria-expanded={detailsOpen}
                      onClick={() => setDetailsOpen(!detailsOpen)}
                    >
                      <Icon icon={detailsOpen ? ChevronDownIcon : ChevronRightIcon} size="sm" />
                      Details
                    </button>
                    {detailsOpen && <div className={styles.logDetails}>{line.details}</div>}
                  </>
                )}
              </div>
            ),
          )}
        </div>
      )}
    </div>
  );
};

export default CustomServerTest;
