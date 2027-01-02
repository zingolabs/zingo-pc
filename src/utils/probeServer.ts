import { native } from "../electronBridge";
import { callFfi, FfiResult } from "../rpc/ffi";

/** Where a probe sent its requests: the host as typed, the port, and the addresses it resolved to. */
export type ProbeTarget = {
  host: string;
  port: number;
  resolved: string[];
  literal: boolean;
};

/** How far a wallet-less check of a server got (native `probe_server`), in mobile's shape. */
export type ServerProbe =
  | (ProbeTarget & {
      outcome: "verified";
      latencyMs: number;
      chainName: string;
      blockHeight: number;
      /** The whole LightdInfo the server answered. */
      details: string;
    })
  | { outcome: "unresolved"; host: string; port: number; cause: string }
  | (ProbeTarget & { outcome: "unreachable"; cause: string })
  | (ProbeTarget & { outcome: "noAnswer"; afterSeconds: number })
  | (ProbeTarget & { outcome: "refused"; cause: string });

const probeTarget = (report: Record<string, unknown>): ProbeTarget => ({
  host: String(report.host ?? ""),
  port: Number(report.port ?? 0),
  resolved: Array.isArray(report.resolved) ? report.resolved.map(String) : [],
  literal: report.literal === true,
});

const detailsText = (details: unknown): string => {
  if (details === undefined || details === null) return "";
  return typeof details === "string" ? details : JSON.stringify(details, null, 2);
};

const toServerProbe = (report: Record<string, unknown>): ServerProbe | null => {
  const cause = String(report.cause ?? "");
  switch (report.outcome) {
    case "verified":
      return {
        ...probeTarget(report),
        outcome: "verified",
        latencyMs: Number(report.latency_ms ?? 0),
        chainName: String(report.chain_name ?? ""),
        blockHeight: Number(report.block_height ?? 0),
        details: detailsText(report.details),
      };
    case "unresolved":
      return { outcome: "unresolved", host: String(report.host ?? ""), port: Number(report.port ?? 0), cause };
    case "unreachable":
      return { ...probeTarget(report), outcome: "unreachable", cause };
    case "noAnswer":
      return { ...probeTarget(report), outcome: "noAnswer", afterSeconds: Number(report.after_seconds ?? 0) };
    case "refused":
      return { ...probeTarget(report), outcome: "refused", cause };
    default:
      return null;
  }
};

/**
 * Checks a server without a wallet: resolves its host, connects and asks for its
 * LightdInfo. A server that fails is an answer; only an address that cannot be
 * used at all is an error.
 */
export const probeServer = async (serverUri: string): Promise<FfiResult<ServerProbe>> => {
  const result = await callFfi(native.probe_server(serverUri));
  if (!result.ok) return result;
  try {
    const probe = toServerProbe(JSON.parse(result.value));
    if (probe) return { ok: true, value: probe };
  } catch {
    // falls through: not a report
  }
  return { ok: false, error: { code: "Unknown", message: `unreadable probe report: ${result.value}` } };
};

export default probeServer;
