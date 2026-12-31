/**
 * The typed error contract of the native layer, the one zingo-mobile reads
 * (its `app/walletBackend/ffi.ts`): a native method resolves only success
 * payloads, and a failure is a rejection whose `code` is a `FailureKind` or a
 * `ZingolibError` variant name.
 */

// The codes the native layer rejects with, plus the main process's own
// SpendDeclined. Anything else reads as 'Unknown'.
const FFI_ERROR_CODES = [
  "LightclientNotInitialized",
  "LightclientLockPoisoned",
  "Panic",
  "Save",
  "Initialization",
  "Sync",
  "Rescan",
  "Read",
  "Send",
  "Shield",
  "SendAfterDeshield",
  "Transmission",
  "InvalidInput",
  "Wallet",
  "Indexer",
  "Offline",
  "SideChannelPoisoned",
  "MigrationNotInProgress",
  "MigrationAlreadyInProgress",
  "MigrationConsentStale",
  "MigrationCadenceFixed",
  "MigrationSplit",
  "Migration",
  "Mixnet",
  "WalletChainMismatch",
  "MixnetOff",
  "NotHttps",
  "InvalidRequest",
  "UnknownMethod",
  "Unreached",
  "Lost",
  "BodyTooLarge",
  "Deadline",
  "GrpcStatus",
  "Internal",
  "SpendDeclined",
] as const;

export type FfiErrorCode = (typeof FFI_ERROR_CODES)[number] | "Unknown";

/** A node's refusal of a transmission: its reject code and its reason. */
export type NodeReject = { code: number; reason: string };

/**
 * The deshield a swap deposit's failure involves. zingo-pc only: the mobile
 * binding carries it as text.
 */
export type AfterDeshield = { kind: "failed" | "pending"; deshieldTxid: string; opReturnTxid?: string };

export type FfiError = {
  code: FfiErrorCode;
  message: string;
  reject?: NodeReject;
  afterDeshield?: AfterDeshield;
};

export type FfiResult<T> = { ok: true; value: T } | { ok: false; error: FfiError };

const KNOWN_CODES: ReadonlySet<string> = new Set(FFI_ERROR_CODES);

// Electron carries only the message of what a handler throws, so the main
// process puts the failure inside it, after this mark (`handleNative` in
// public/electron.js).
const FAILURE_MARK = "zingolib-failure:";

/** A native call's typed rejection. */
export class FfiFailure extends Error {
  readonly failure: FfiError;

  constructor(failure: FfiError) {
    super(failure.message);
    this.name = "FfiFailure";
    this.failure = failure;
  }

  get code(): FfiErrorCode {
    return this.failure.code;
  }
}

function knownCode(code: unknown): FfiErrorCode {
  return typeof code === "string" && KNOWN_CODES.has(code) ? (code as FfiErrorCode) : "Unknown";
}

/** Maps what a native call rejected with to a typed FfiError. */
export function toFfiError(rejection: unknown): FfiError {
  if (rejection instanceof FfiFailure) return rejection.failure;
  const message = rejection instanceof Error ? rejection.message : String(rejection);
  const at = message.indexOf(FAILURE_MARK);
  if (at >= 0) {
    try {
      const carried = JSON.parse(message.slice(at + FAILURE_MARK.length));
      return {
        code: knownCode(carried.code),
        message: typeof carried.message === "string" ? carried.message : message,
        ...(carried.reject && { reject: carried.reject }),
        ...(carried.afterDeshield && { afterDeshield: carried.afterDeshield }),
      };
    } catch {
      // Not ours after all: it reads as an unknown failure below.
    }
  }
  return { code: "Unknown", message };
}

/** The one funnel from the promise channel to the discriminated union. */
export async function callFfi<T>(call: Promise<T>): Promise<FfiResult<T>> {
  try {
    return { ok: true, value: await call };
  } catch (rejection) {
    return { ok: false, error: toFfiError(rejection) };
  }
}

/** The code of a failure, 'Unknown' for anything the native layer did not type. */
export function ffiCodeOf(error: unknown): FfiErrorCode {
  return toFfiError(error).code;
}

/**
 * `native` with every rejection rethrown as an `FfiFailure`, so a caller's
 * `catch` reads `code` and a clean `message` instead of Electron's wrapper.
 */
export function typedNative<N extends object>(native: N): N {
  // No bridge: a test that mounts a screen without the preload.
  if (!native) return native;
  const typed: Record<string, unknown> = {};
  for (const [name, method] of Object.entries(native)) {
    typed[name] =
      typeof method === "function"
        ? async (...args: unknown[]) => {
            try {
              return await method(...args);
            } catch (rejection) {
              throw new FfiFailure(toFfiError(rejection));
            }
          }
        : method;
  }
  return typed as N;
}
