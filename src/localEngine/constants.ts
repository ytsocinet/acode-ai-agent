/**
 * Local GGUF engine constants (Phase 2).
 *
 * The engine is a `llama-server` process on the phone, reached as an
 * OpenAI-compatible custom endpoint on loopback. One engine is shared by
 * every agent — a phone cannot hold N GGUF models in RAM.
 */

/** llama-server's HTTP port on the phone. */
export const LOCAL_ENGINE_PORT = 8080;
/** Loopback only — the server never listens on the LAN. */
export const LOCAL_ENGINE_HOST = "127.0.0.1";
/** OpenAI-compatible base URL for the on-phone server (same shape as the HP preset). */
export const LOCAL_ENGINE_BASE_URL = `http://${LOCAL_ENGINE_HOST}:${LOCAL_ENGINE_PORT}/v1`;
/** Health endpoint (llama.cpp server answers {"status":"ok"} when ready, 503 while loading). */
export const LOCAL_ENGINE_HEALTH_URL = `http://${LOCAL_ENGINE_HOST}:${LOCAL_ENGINE_PORT}/health`;
/** Display name used for the auto-created custom endpoint. */
export const LOCAL_ENGINE_NAME = "Local Engine";

/** Context window for the local server. 4096 is the most a 3B Q4_K_M can usefully hold on this phone. */
export const LOCAL_ENGINE_DEFAULT_CONTEXT_TOKENS = 4096;
/** Inference threads. Shimou's own cool-down drops this to 2 under thermal pressure. */
export const LOCAL_ENGINE_DEFAULT_THREADS = 4;
/** How long to wait for /health after starting the server (model load is slow on a phone). */
export const LOCAL_ENGINE_HEALTH_TIMEOUT_MS = 60_000;
/** Delay between /health polls while waiting for the server. */
export const LOCAL_ENGINE_HEALTH_POLL_MS = 1_000;

/**
 * RAM guard: refuse model files over this size. One 3B Q4_K_M (~2 GB) plus
 * context plus Android plus Acode is about all the S23 FE's 8 GB allows;
 * 8B+ GGUF on-device is out.
 */
export const LOCAL_ENGINE_MAX_MODEL_BYTES = 4 * 1024 * 1024 * 1024;

/**
 * Where models live, as the Android side sees it (sideload a .gguf here) and
 * as the Alpine shell sees it (same folder through the /storage bind mount).
 * Mirrors Shimou's Download/SHIMOU convention, under ACODE instead.
 */
export const LOCAL_ENGINE_MODEL_DIR_ANDROID = "Download/ACODE/models";
export const LOCAL_ENGINE_MODEL_DIR_ALPINE = "/storage/emulated/0/Download/ACODE/models";
/** Where the installed llama-server binary lives (Android side / Alpine side — same bind mount). */
export const LOCAL_ENGINE_BINARY_DIR_ANDROID = "Download/ACODE/bin";
export const LOCAL_ENGINE_BINARY_DIR_ALPINE = "/storage/emulated/0/Download/ACODE/bin";
export const LOCAL_ENGINE_BINARY_NAME = "llama-server";

/** Which shell the server runs in: "alpine" = Acode's Alpine terminal (musl binary), "android" = native Android shell (Bionic binary, via Executor with alpine=false). */
export const LOCAL_ENGINE_RUNTIMES = ["alpine", "android"] as const;
export type LocalEngineRuntime = (typeof LOCAL_ENGINE_RUNTIMES)[number];

/** Persisted local-engine settings (see AgentSettings.localEngine). */
export type LocalEngineSettings = {
  /** Alpine path of the llama-server binary, e.g. /storage/emulated/0/Download/ACODE/bin/llama-server. Empty = not installed. */
  binaryPath: string;
  /** Alpine path of the GGUF model file. Empty = no model chosen. */
  modelPath: string;
  /** Model id shown to the agent (the GGUF filename without extension, e.g. llama-3.2-3b-instruct-q4_k_m). */
  modelId: string;
  /** Which shell runs the binary. */
  runtime: LocalEngineRuntime;
  /** Context window in tokens. */
  contextTokens: number;
  /** Inference threads. */
  threads: number;
};

export const DEFAULT_LOCAL_ENGINE_SETTINGS: LocalEngineSettings = {
  binaryPath: "",
  modelPath: "",
  modelId: "llama-3.2-3b-instruct-q4_k_m",
  runtime: "android",
  contextTokens: LOCAL_ENGINE_DEFAULT_CONTEXT_TOKENS,
  threads: LOCAL_ENGINE_DEFAULT_THREADS,
};
