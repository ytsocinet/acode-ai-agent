import { nativeFetch } from "../platform/nativeHttp";
import {
  LOCAL_ENGINE_BASE_URL,
  LOCAL_ENGINE_DEFAULT_CONTEXT_TOKENS,
  LOCAL_ENGINE_DEFAULT_THREADS,
  LOCAL_ENGINE_HEALTH_POLL_MS,
  LOCAL_ENGINE_HEALTH_TIMEOUT_MS,
  LOCAL_ENGINE_HEALTH_URL,
  LOCAL_ENGINE_HOST,
  LOCAL_ENGINE_PORT,
  type LocalEngineSettings,
} from "./constants";
import { getPluginExecutor, shellQuote, type PluginExecutor } from "./executor";
import { isGgufPath } from "./models";

export type LocalEngineStatus = "stopped" | "starting" | "running" | "failed";

export type LocalEngineSnapshot = {
  status: LocalEngineStatus;
  /** True when a binary path and a model path are both configured. */
  configured: boolean;
  binaryPath?: string;
  modelPath?: string;
  modelId?: string;
  processId?: string;
  startedAt?: number;
  lastError?: string;
  /** In-progress (or just finished/failed) model/binary download, for the UI row. */
  download?: {
    state: "downloading" | "done" | "error";
    percent?: number;
    message?: string;
    /** What is downloading (model filename or binary bundle name) — shown in the row. */
    label?: string;
  };
};

export type LocalEngineConfig = LocalEngineSettings;

export type LocalEngineDeps = {
  executor: PluginExecutor;
  /** Defaults to nativeFetch (Acode's native HTTP bridge, cleartext-safe). */
  fetchImpl?: (url: string, init?: { signal?: AbortSignal }) => Promise<{ ok: boolean }>;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
};

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * The on-phone GGUF engine: one `llama-server` process, shared by every
 * agent. Never one engine per agent — the phone cannot hold N models.
 *
 * Guardrails (from the plan):
 * - Local turns are labeled local by the endpoint itself (backend pill).
 * - Never silently fall back local → cloud: if the server dies, runs fail
 *   with a plain "local engine stopped" error and a restart path.
 * - Thinking models: localCompat already hides the effort picker
 *   (supportsReasoningEffort: false). The default local model
 *   (Llama-3.2-3B) is not a thinker; a thinking GGUF would still emit
 *   thinking traces — llama-server has no think:false switch, so prefer
 *   non-reasoning local models.
 */
export class LocalEngineServer {
  #deps: LocalEngineDeps;
  #status: LocalEngineStatus = "stopped";
  #processId?: string;
  #config?: LocalEngineConfig;
  #startedAt?: number;
  #lastError?: string;
  #startPromise?: Promise<LocalEngineSnapshot>;

  constructor(deps: LocalEngineDeps) {
    this.#deps = {
      ...deps,
      fetchImpl: deps.fetchImpl ?? ((url, init) => nativeFetch(url, init)),
      sleep: deps.sleep ?? defaultSleep,
      now: deps.now ?? Date.now,
    };
  }

  /** Current state for the UI (ConfigSheet local-engine row + backend pill). */
  snapshot(config?: LocalEngineConfig): LocalEngineSnapshot {
    const active = config ?? this.#config;
    return {
      status: this.#status,
      configured: Boolean(active?.binaryPath && active?.modelPath),
      binaryPath: active?.binaryPath || undefined,
      modelPath: active?.modelPath || undefined,
      modelId: active?.modelId || undefined,
      processId: this.#processId,
      startedAt: this.#startedAt,
      lastError: this.#lastError,
    };
  }

  /** True when the server is up and answering /health. */
  async healthCheck(): Promise<boolean> {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5_000);
      try {
        const response = await this.#deps.fetchImpl!(LOCAL_ENGINE_HEALTH_URL, {
          signal: controller.signal,
        });
        return response.ok;
      } finally {
        clearTimeout(timer);
      }
    } catch {
      return false;
    }
  }

  /**
   * Start the server (or return the running one — one engine, shared).
   * Throws a plain Error the UI can show when setup is missing or the
   * server does not become ready.
   */
  async start(config: LocalEngineConfig): Promise<LocalEngineSnapshot> {
    if (this.#status === "running" || this.#status === "starting") {
      if (this.#startPromise) return this.#startPromise;
      return this.snapshot(config);
    }
    this.#startPromise = this.#doStart(config);
    try {
      return await this.#startPromise;
    } finally {
      this.#startPromise = undefined;
    }
  }

  async #doStart(config: LocalEngineConfig): Promise<LocalEngineSnapshot> {
    this.#config = config;
    this.#lastError = undefined;
    if (!config.binaryPath.trim())
      throw new Error(
        "Local engine binary isn't installed yet — download it, upload the .tar.gz bundle, or sideload the llama-server files into Download/ACODE/bin (Local engine settings).",
      );
    if (!config.modelPath.trim() || !isGgufPath(config.modelPath))
      throw new Error(
        "No GGUF model chosen yet — download or sideload a .gguf model first (Local engine settings).",
      );
    if (config.runtime === "alpine")
      throw new Error(
        "The Alpine runtime needs a musl-static llama-server, which isn't built yet — use the Android runtime (NDK/Bionic binary).",
      );
    this.#status = "starting";
    const command = buildServerCommand(config);
    // The NDK binary is Bionic: it runs in Acode's native Android shell
    // (alpine=false), never inside the Alpine/musl shell.
    const alpine = false;
    let processId: string;
    try {
      processId = await this.#deps.executor.start(
        command,
        (type, data) => {
          if (type === "exit" && this.#status !== "stopped") {
            this.#status = "failed";
            this.#lastError = `Local engine stopped (exit ${data}). Tap Start to restart it — it never falls back to cloud on its own.`;
            this.#processId = undefined;
          }
        },
        alpine,
      );
    } catch (error) {
      this.#status = "failed";
      this.#lastError = error instanceof Error ? error.message : String(error);
      throw new Error(`Could not start the local engine: ${this.#lastError}`);
    }
    this.#processId = processId;
    this.#startedAt = this.#deps.now!();
    const deadline = this.#deps.now!() + LOCAL_ENGINE_HEALTH_TIMEOUT_MS;
    while (this.#deps.now!() < deadline) {
      if (await this.healthCheck()) {
        this.#status = "running";
        return this.snapshot(config);
      }
      await this.#deps.sleep!(LOCAL_ENGINE_HEALTH_POLL_MS);
    }
    await this.stop();
    this.#status = "failed";
    this.#lastError =
      "Local engine did not become ready in time — the model may be too large for this phone, or the binary failed to start. Check the binary path and model file.";
    throw new Error(this.#lastError);
  }

  /** Stop the server process, if one is running. */
  async stop(): Promise<LocalEngineSnapshot> {
    const id = this.#processId;
    this.#processId = undefined;
    this.#startedAt = undefined;
    this.#status = "stopped";
    if (id) {
      try {
        await this.#deps.executor.stop(id);
      } catch {
        // Already gone — stopped is stopped.
      }
    }
    return this.snapshot();
  }

  /** Start the server if it is not already running. */
  async ensureRunning(config: LocalEngineConfig): Promise<LocalEngineSnapshot> {
    if (this.#status === "running" && (await this.healthCheck())) return this.snapshot(config);
    if (this.#status === "running") {
      // Process claims to run but does not answer — restart it cleanly.
      await this.stop();
    }
    return this.start(config);
  }
}

/**
 * The exact command the Executor runs. Flags are the long-standing
 * llama-server ones only — no log-verbosity or web-UI flags, so a
 * llama.cpp upgrade cannot break startup on an unknown flag.
 * The NDK build links llama-server against sibling .so files
 * (libllama.so, libggml*.so, libllama-server-impl.so, ...) in the same
 * directory, and Android's linker does NOT search the executable's own
 * directory — so LD_LIBRARY_PATH is set to the binary's directory.
 */
export function buildServerCommand(config: LocalEngineConfig): string {
  const contextTokens = config.contextTokens || LOCAL_ENGINE_DEFAULT_CONTEXT_TOKENS;
  const threads = config.threads || LOCAL_ENGINE_DEFAULT_THREADS;
  const binaryDir = config.binaryPath.split("/").slice(0, -1).join("/") || ".";
  return [
    `LD_LIBRARY_PATH=${shellQuote(binaryDir)}`,
    shellQuote(config.binaryPath),
    "-m",
    shellQuote(config.modelPath),
    "-c",
    String(contextTokens),
    "--host",
    LOCAL_ENGINE_HOST,
    "--port",
    String(LOCAL_ENGINE_PORT),
    "-t",
    String(threads),
  ].join(" ");
}

/** Base URL the agent points at once the server is up (loopback custom endpoint). */
export function localEngineBaseUrl(): string {
  return LOCAL_ENGINE_BASE_URL;
}

/** Build a server wired to the real Acode Executor. Throws when there is no Executor (desktop/web). */
export function createLocalEngineServer(): LocalEngineServer {
  const executor = getPluginExecutor();
  if (!executor)
    throw new Error("Local engine needs Acode's Terminal executor, which isn't available here.");
  return new LocalEngineServer({ executor });
}
