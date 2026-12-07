import { LOCAL_ENGINE_MODEL_DIR_ALPINE, LOCAL_ENGINE_MODEL_DIR_ANDROID } from "./constants";
import { runExecutorCommand, shellQuote, type PluginExecutor } from "./executor";
import { formatBytes, modelAlpinePath, type LocalModel } from "./models";

/**
 * Model acquisition for the local engine.
 *
 * Downloads run in the Alpine terminal (curl, falling back to busybox
 * wget), NOT through the WebView: a 2 GB GGUF must never sit in WebView
 * memory as one ArrayBuffer. Resume (`-C -` / `-c`) survives an
 * interrupted download, and the file is verified by size + SHA-256 before
 * it is trusted. Sideloading (dropping a .gguf in Download/ACODE/models)
 * is the fallback path and needs no download at all.
 */

export type ModelDownloadProgress = {
  /** 0–100 when the downloader reports it; undefined otherwise. */
  percent?: number;
  bytesDownloaded?: number;
  totalBytes?: number;
  /** Last raw progress line (for the UI). */
  line: string;
};

export type ModelDownloadResult = {
  /** Alpine path of the verified model file. */
  path: string;
  bytes: number;
  sha256: string;
};

/** Parse a curl/wget progress percent out of a terminal output line. Best-effort — returns undefined when the line carries none. */
export function parseDownloadPercent(line: string): number | undefined {
  const match = /(?:^|\s)(\d{1,3}(?:\.\d+)?)%/.exec(line);
  if (!match) return undefined;
  const value = Number.parseFloat(match[1]);
  return Number.isFinite(value) && value >= 0 && value <= 100 ? value : undefined;
}

/** Parse a `sha256sum <file>` output line ("<hash>  <file>"). */
export function parseSha256sum(output: string): string | undefined {
  const match = /^\s*([0-9a-f]{64})\s/m.exec(output);
  return match?.[1].toLowerCase();
}

/** Parse a `stat -c %s <file>` output line. */
export function parseFileSize(output: string): number | undefined {
  const value = Number.parseInt(output.trim(), 10);
  return Number.isFinite(value) && value >= 0 ? value : undefined;
}

/**
 * The exact shell script the terminal runs for a download. Pure (testable):
 * mkdir the models dir, resume-download to a .part file, move into place,
 * then print size + sha256 for verification.
 */
export function buildDownloadCommand(model: LocalModel, modelsDir: string): string {
  const dir = modelsDir.replace(/\/+$/, "");
  const part = `${dir}/${model.file}.part`;
  const dest = `${dir}/${model.file}`;
  const download = [
    `if command -v curl >/dev/null 2>&1; then`,
    `  curl -L -C - --retry 3 --retry-delay 5 -o ${shellQuote(part)} ${shellQuote(model.url)};`,
    `else`,
    `  wget -c -O ${shellQuote(part)} ${shellQuote(model.url)};`,
    `fi`,
  ].join("\n");
  return [
    `mkdir -p ${shellQuote(dir)}`,
    download,
    `mv ${shellQuote(part)} ${shellQuote(dest)}`,
    `stat -c %s ${shellQuote(dest)}`,
    `sha256sum ${shellQuote(dest)}`,
  ].join("\n");
}

/** Verify a model file already on disk: size + SHA-256 against the catalog entry. */
export async function verifyModelFile(
  executor: PluginExecutor,
  path: string,
  model: LocalModel,
): Promise<{ ok: boolean; bytes?: number; sha256?: string; error?: string }> {
  const result = await runExecutorCommand(
    executor,
    [`stat -c %s ${shellQuote(path)}`, `sha256sum ${shellQuote(path)}`].join("\n"),
    { alpine: true, timeoutMs: 120_000 },
  );
  if (result.exitCode !== 0)
    return { ok: false, error: `Could not read the model file: ${result.stderr || "not found"}` };
  const bytes = parseFileSize(result.stdout);
  const sha256 = parseSha256sum(result.stdout);
  if (bytes !== undefined && bytes !== model.sizeBytes)
    return {
      ok: false,
      bytes,
      sha256,
      error: `Size mismatch: got ${formatBytes(bytes)}, expected ${formatBytes(model.sizeBytes)}. Re-download the model.`,
    };
  if (sha256 && sha256 !== model.sha256.toLowerCase())
    return {
      ok: false,
      bytes,
      sha256,
      error: "SHA-256 mismatch — the download is corrupt. Delete it and download again.",
    };
  return { ok: true, bytes, sha256 };
}

/** List sideloaded .gguf files in the models dir (basenames, sorted). */
export async function listSideloadedModels(
  executor: PluginExecutor,
  modelsDir: string = LOCAL_ENGINE_MODEL_DIR_ALPINE,
): Promise<string[]> {
  const result = await runExecutorCommand(
    executor,
    `ls -1 ${shellQuote(modelsDir)}/*.gguf 2>/dev/null || true`,
    { alpine: true, timeoutMs: 30_000 },
  );
  if (result.exitCode !== 0) return [];
  return result.stdout
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.endsWith(".gguf"))
    .map((line) => line.split("/").pop() ?? line)
    .sort();
}

export type ModelDownloadDeps = {
  executor: PluginExecutor;
  modelsDir?: string;
};

/**
 * Download a catalog model into the models dir (resume-safe), then verify
 * it. Progress callbacks fire on curl/wget percent lines. Throws a plain
 * Error on failure — the partial file stays for resume on the next try.
 */
export async function downloadModel(
  deps: ModelDownloadDeps,
  model: LocalModel,
  onProgress?: (progress: ModelDownloadProgress) => void,
): Promise<ModelDownloadResult> {
  const modelsDir = deps.modelsDir ?? LOCAL_ENGINE_MODEL_DIR_ALPINE;
  const path = modelAlpinePath(modelsDir, model);
  const command = buildDownloadCommand(model, modelsDir);
  let bytes: number | undefined;
  let sha256: string | undefined;
  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      reject(error);
    };
    void deps.executor
      .start(
        command,
        (type, data) => {
          if (settled) return;
          if (type === "exit") {
            const code = Number.parseInt(String(data), 10) || 0;
            if (code !== 0) {
              fail(
                new Error(
                  `Model download failed (exit ${code}). The partial file stays for resume — try again.`,
                ),
              );
              return;
            }
            settled = true;
            resolve();
            return;
          }
          if (type === "stdout" || type === "unknown" || type === "stderr") {
            const line = String(data);
            const percent = parseDownloadPercent(line);
            const size = parseFileSize(line);
            const hash = parseSha256sum(line);
            if (size !== undefined && /^\d+\s*$/.test(line)) bytes = size;
            if (hash) sha256 = hash;
            if (percent !== undefined || line.trim())
              onProgress?.({
                percent,
                bytesDownloaded: undefined,
                totalBytes: model.sizeBytes,
                line,
              });
          }
        },
        true,
      )
      .then(undefined, (error) => fail(error instanceof Error ? error : new Error(String(error))));
  });
  if (bytes === undefined || bytes !== model.sizeBytes)
    throw new Error(
      `Downloaded size mismatch: got ${bytes === undefined ? "unknown" : formatBytes(bytes)}, expected ${formatBytes(model.sizeBytes)}.`,
    );
  if (sha256 && sha256 !== model.sha256.toLowerCase())
    throw new Error("SHA-256 mismatch — the download is corrupt. Delete it and download again.");
  return { path, bytes, sha256: sha256 ?? model.sha256 };
}

/** Android-side path shown to the user for sideloading (same folder, Android view). */
export function sideloadFolderLabel(): string {
  return LOCAL_ENGINE_MODEL_DIR_ANDROID;
}
