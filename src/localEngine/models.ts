import { LOCAL_ENGINE_MAX_MODEL_BYTES } from "./constants";

/**
 * Local GGUF model catalog — one suitable coder model per family.
 *
 * Default first model: Llama-3.2-3B-Instruct Q4_K_M — Aaron already runs
 * llama3.2:3b, so it is the known quantity. Every entry below was verified
 * against the Hugging Face API Dec 7, 2026 (repo, file, size, SHA-256).
 * Qwen3.5 is NOT listed — verify its exact GGUF repo/file before adding it.
 * Gated repos (Phi-4-mini, Gemma-3) and EXL2-only quants (StarCoder2-3B)
 * were checked and do NOT qualify: their GGUF files cannot be fetched
 * unauthenticated, so they are not listed here.
 */

export type LocalModelFamily = "llama" | "qwen" | "mistral";

export type LocalModel = {
  /** Model id shown to the agent (filename without extension). */
  id: string;
  label: string;
  /** Which model family this is the coder pick for. */
  family: LocalModelFamily;
  /** Hugging Face repo, e.g. bartowski/Llama-3.2-3B-Instruct-GGUF. */
  repo: string;
  /** GGUF filename inside the repo. */
  file: string;
  /** Direct download URL (resolve/main). */
  url: string;
  /** Expected size in bytes (from the HF API). */
  sizeBytes: number;
  /** Expected SHA-256 (HF LFS oid). */
  sha256: string;
};

export const DEFAULT_LOCAL_MODEL: LocalModel = {
  id: "llama-3.2-3b-instruct-q4_k_m",
  label: "Llama 3.2 3B Instruct (Q4_K_M)",
  family: "llama",
  repo: "bartowski/Llama-3.2-3B-Instruct-GGUF",
  file: "Llama-3.2-3B-Instruct-Q4_K_M.gguf",
  url: "https://huggingface.co/bartowski/Llama-3.2-3B-Instruct-GGUF/resolve/main/Llama-3.2-3B-Instruct-Q4_K_M.gguf",
  sizeBytes: 2_019_377_696,
  sha256: "6c1a2b41161032677be168d354123594c0e6e67d2b9227c84f296ad037c728ff",
};

/** Verified alternatives, in the order to offer them — one coder per family. */
export const LOCAL_MODEL_ALTERNATIVES: LocalModel[] = [
  {
    id: "qwen2.5-coder-3b-instruct-q4_k_m",
    label: "Qwen2.5 Coder 3B Instruct (Q4_K_M)",
    family: "qwen",
    repo: "bartowski/Qwen2.5-Coder-3B-Instruct-GGUF",
    file: "Qwen2.5-Coder-3B-Instruct-Q4_K_M.gguf",
    url: "https://huggingface.co/bartowski/Qwen2.5-Coder-3B-Instruct-GGUF/resolve/main/Qwen2.5-Coder-3B-Instruct-Q4_K_M.gguf",
    sizeBytes: 1_929_903_360,
    sha256: "3da3afe6cf5c674ac195803ea0dd6fee7e1c228c2105c1ce8c66890d1d4ab460",
  },
  {
    id: "ministral-3-3b-instruct-2512-q4_k_m",
    label: "Ministral 3 3B Instruct (Q4_K_M)",
    family: "mistral",
    repo: "bartowski/mistralai_Ministral-3-3B-Instruct-2512-GGUF",
    file: "mistralai_Ministral-3-3B-Instruct-2512-Q4_K_M.gguf",
    url: "https://huggingface.co/bartowski/mistralai_Ministral-3-3B-Instruct-2512-GGUF/resolve/main/mistralai_Ministral-3-3B-Instruct-2512-Q4_K_M.gguf",
    sizeBytes: 2_146_498_528,
    sha256: "fec9d28c7f8dab7c6857d54b56c8264cce57d6f6d9003bd4110f6457f071c65a",
  },
];

export const LOCAL_MODELS: LocalModel[] = [DEFAULT_LOCAL_MODEL, ...LOCAL_MODEL_ALTERNATIVES];

/** The catalog's families, in offer order. */
export const LOCAL_MODEL_FAMILIES: LocalModelFamily[] = ["llama", "qwen", "mistral"];

/** One model per family, in offer order — the catalog never lists two models from the same family. */
export function localModelsByFamily(): LocalModel[] {
  return LOCAL_MODEL_FAMILIES.map((family) =>
    LOCAL_MODELS.find((model) => model.family === family)!,
  ).filter(Boolean);
}

export function localModelById(id: string): LocalModel | undefined {
  return LOCAL_MODELS.find((model) => model.id === id);
}

export function localModelByFile(file: string): LocalModel | undefined {
  const name = file.split("/").pop() ?? file;
  return LOCAL_MODELS.find((model) => model.file === name);
}

/** Model id from a GGUF filename (basename without the extension). */
export function modelIdFromFile(file: string): string {
  const name = file.split("/").pop() ?? file;
  return name.replace(/\.gguf$/i, "");
}

/** Alpine path of a model inside the models dir. */
export function modelAlpinePath(modelsDir: string, model: LocalModel): string {
  return `${modelsDir.replace(/\/+$/, "")}/${model.file}`;
}

/** True for a .gguf path (case-insensitive). */
export function isGgufPath(path: string): boolean {
  return /\.gguf$/i.test(path.trim());
}

/**
 * RAM guard: a model file is startable only if it is a .gguf and within the
 * size budget. Size is unknown (undefined) for sideloaded files until stat'ed.
 */
export function isStartableModelFile(path: string, sizeBytes?: number): boolean {
  if (!isGgufPath(path)) return false;
  if (sizeBytes !== undefined && sizeBytes > LOCAL_ENGINE_MAX_MODEL_BYTES) return false;
  return true;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
