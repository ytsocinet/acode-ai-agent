import {
  LOCAL_ENGINE_BINARY_DIR_ALPINE,
  LOCAL_ENGINE_BINARY_DIR_ANDROID,
  LOCAL_ENGINE_BINARY_NAME,
} from "./constants";
import {
  parseDownloadPercent,
  parseFileSize,
  parseSha256sum,
  type ModelDownloadProgress,
} from "./downloads";
import { runExecutorCommand, shellQuote, type PluginExecutor } from "./executor";
import { formatBytes } from "./models";

/**
 * llama-server binary distribution — all three ways onto the phone.
 *
 * The binary is NOT bundled in the plugin zip (32 MB of native libs would
 * bloat every plugin update). It ships as one .tar.gz bundle: the small
 * `llama-server` launcher plus the sibling lib*.so files it loads via
 * LD_LIBRARY_PATH (see buildServerCommand in server.ts). The launcher
 * alone is useless without its .so files — every path below verifies the
 * whole bundle, not just the launcher.
 *
 * 1. Download — the release asset below, resume-safe curl/wget + SHA-256,
 *    same pattern as model downloads.
 * 2. Upload — the user picks the .tar.gz bundle (or the launcher file)
 *    from storage in the app; it is copied/extracted into Download/ACODE/bin.
 * 3. Sideload — the user drops the bundle files into Download/ACODE/bin
 *    themselves (e.g. from a computer); the engine detects them on start.
 *
 * The server runs in the native Android shell (alpine=false): the NDK
 * binary is Bionic, and the musl/Alpine route is dead — see server.ts.
 * Downloads/extraction run in Alpine (curl/tar), which is fine: those are
 * just file operations, not execution.
 */

/** llama.cpp release the bundle was built from (NDK r29, arm64, stripped). */
export const AKODE_BINARY_VERSION = "llama.cpp v1.1.0";

export type BinaryRelease = {
  /** Human version for the UI, e.g. "llama.cpp v1.1.0". */
  version: string;
  /** Tarball filename, also the GitHub release asset name. */
  bundleName: string;
  /** GitHub release tag the asset is published under. */
  tag: string;
  /** Direct download URL of the tarball. */
  url: string;
  /** Expected tarball size in bytes. */
  tarballSizeBytes: number;
  /** Expected tarball SHA-256. */
  tarballSha256: string;
};

/**
 * The release asset. Publish it first: upload
 * ~/workspace/acode-build-tools/dist/llama-server-android-arm64-v1.1.0.tar.gz
 * to the ytsocinet/acode-ai-agent release tagged `akode-binary-v1.1.0`
 * before the in-app Download button can work — until then it fails with a
 * plain "not published yet" error instead of a cryptic download failure.
 */
export const AKODE_BINARY_RELEASE: BinaryRelease = {
  version: AKODE_BINARY_VERSION,
  bundleName: "llama-server-android-arm64-v1.1.0.tar.gz",
  tag: "akode-binary-v1.1.0",
  url: "https://github.com/ytsocinet/acode-ai-agent/releases/download/akode-binary-v1.1.0/llama-server-android-arm64-v1.1.0.tar.gz",
  tarballSizeBytes: 13_757_372,
  tarballSha256: "e30e06c84eb1bff2af36bb208020ceb300a49a6cf081530ab487499d4567c761",
};

export type BinaryBundleFile = {
  name: string;
  sizeBytes: number;
  sha256: string;
};

/** Every file in the bundle, with real sizes + SHA-256 (measured Dec 7, 2026). */
export const AKODE_BINARY_FILES: BinaryBundleFile[] = [
  {
    name: "llama-server",
    sizeBytes: 4_224,
    sha256: "4b094dddb400dfe151559ea690e5d226728ac78f0016b8bdd86103a858d53c06",
  },
  {
    name: "libggml-base.so",
    sizeBytes: 1_135_584,
    sha256: "d9ecbd9321b75c2bde57a011c9b7f9414adc3089ca2f3bc9eb92d457515930cf",
  },
  {
    name: "libggml-cpu-android_armv8.0_1.so",
    sizeBytes: 1_694_856,
    sha256: "a26d279cd4e1bb09a49f698a7432ed7d9898a26bc440e9dbdc3d28000b92cfb3",
  },
  {
    name: "libggml-cpu-android_armv8.2_1.so",
    sizeBytes: 1_715_272,
    sha256: "f676a602ecec0d166825353b880efccfcf63d02810c28c4b83e7ac1c1485ef98",
  },
  {
    name: "libggml-cpu-android_armv8.2_2.so",
    sizeBytes: 1_715_080,
    sha256: "794fae0d01055a0d7a42f5056fc1a8af397b3cf726e734dae93d772279d74735",
  },
  {
    name: "libggml-cpu-android_armv8.6_1.so",
    sizeBytes: 1_727_640,
    sha256: "9819fc95cb0a14045c3d9e9d95e753f3b18adb99e73a953c28e2b700410e18fa",
  },
  {
    name: "libggml-cpu-android_armv9.0_1.so",
    sizeBytes: 1_730_824,
    sha256: "b64bfd18264cd7d65a799932803743cb02abee08b61caa644bb9a3d1ffbe69cb",
  },
  {
    name: "libggml-cpu-android_armv9.2_1.so",
    sizeBytes: 1_730_824,
    sha256: "7731f25cdcf7badd6fabac8515946d53e2d100eff9454f114bc2d1162e14ad1d",
  },
  {
    name: "libggml-cpu-android_armv9.2_2.so",
    sizeBytes: 1_730_824,
    sha256: "00f6c9f12d54c7c907dd2677a938b24dd6bd61eed951f4b84789afbf383fd035",
  },
  {
    name: "libggml.so",
    sizeBytes: 670_152,
    sha256: "4758866b259244e84cb2c4a0e57851ce19448e6b5613cc6dbee8e342c916f08b",
  },
  {
    name: "libllama-common.so",
    sizeBytes: 4_987_952,
    sha256: "638552c4ed69a2ad7ae7017df673bafe079de03ddd2c34ae31bcae52beebd281",
  },
  {
    name: "libllama-server-impl.so",
    sizeBytes: 6_473_608,
    sha256: "90089a2ce39923f3427723f40144965225260d222a4b5dcd86ada6d5a4dfe507",
  },
  {
    name: "libllama.so",
    sizeBytes: 4_547_448,
    sha256: "0ea3cda06c78c5358f9b6306138c26877e3a550f8c73235d007af93d4091d5aa",
  },
  {
    name: "libmtmd.so",
    sizeBytes: 2_266_296,
    sha256: "4752d1afe7a251ffe6f97d9087a426958147a728e0b98d60e1237306909fccf4",
  },
];

/** Installed size of the whole bundle on the phone (~32 MB). */
export const AKODE_BINARY_TOTAL_BYTES = AKODE_BINARY_FILES.reduce(
  (total, file) => total + file.sizeBytes,
  0,
);

/** Alpine path of the installed launcher inside a bin dir. */
export function binaryAlpinePath(binDir: string): string {
  return `${binDir.replace(/\/+$/, "")}/${LOCAL_ENGINE_BINARY_NAME}`;
}

/** Alpine path of the downloaded tarball inside a bin dir. */
export function binaryBundleAlpinePath(binDir: string): string {
  return `${binDir.replace(/\/+$/, "")}/${AKODE_BINARY_RELEASE.bundleName}`;
}

/** True for a .tar.gz bundle path (case-insensitive). */
export function isTarballPath(path: string): boolean {
  return /\.tar\.gz$/i.test(path.trim());
}

/** True for the launcher filename itself. */
export function isLauncherPath(path: string): boolean {
  return (path.split("/").pop() ?? path) === LOCAL_ENGINE_BINARY_NAME;
}

/** Android-side path shown to the user for sideloading the binary. */
export function sideloadBinaryFolderLabel(): string {
  return LOCAL_ENGINE_BINARY_DIR_ANDROID;
}

/**
 * The exact shell script the terminal runs for a binary download. Pure
 * (testable): mkdir the bin dir, resume-download to a .part file, move
 * into place, then print size + sha256 for verification.
 */
export function buildBinaryDownloadCommand(release: BinaryRelease, binDir: string): string {
  const dir = binDir.replace(/\/+$/, "");
  const part = `${dir}/${release.bundleName}.part`;
  const dest = `${dir}/${release.bundleName}`;
  const download = [
    `if command -v curl >/dev/null 2>&1; then`,
    `  curl -L -C - --retry 3 --retry-delay 5 -o ${shellQuote(part)} ${shellQuote(release.url)};`,
    `else`,
    `  wget -c -O ${shellQuote(part)} ${shellQuote(release.url)};`,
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

/** Parse `stat -c '%s %n'` output lines into a name → size map. */
export function parseStatSizes(output: string): Map<string, number> {
  const sizes = new Map<string, number>();
  for (const line of output.split("\n")) {
    const match = /^(\d+)\s+(.+)$/.exec(line.trim());
    if (!match) continue;
    const size = Number.parseInt(match[1], 10);
    if (Number.isFinite(size)) sizes.set(match[2].split("/").pop() ?? match[2], size);
  }
  return sizes;
}

export type BinaryVerifyResult = {
  ok: boolean;
  /** Files missing from the bin dir, or with a wrong size. */
  missing: string[];
  /** Launcher SHA-256 read from disk (undefined when the launcher is absent). */
  launcherSha256?: string;
  error?: string;
};

/**
 * Verify an installed bundle: every manifest file present at the right
 * size, plus the launcher's SHA-256. Missing files are named so the UI
 * can say exactly what is wrong instead of "binary broken".
 */
export async function verifyBinaryBundle(
  executor: PluginExecutor,
  binDir: string = LOCAL_ENGINE_BINARY_DIR_ALPINE,
): Promise<BinaryVerifyResult> {
  const dir = binDir.replace(/\/+$/, "");
  const files = AKODE_BINARY_FILES.map((file) => `${dir}/${file.name}`);
  const stat = await runExecutorCommand(
    executor,
    `stat -c '%s %n' ${files.map(shellQuote).join(" ")} 2>/dev/null || true`,
    { alpine: true, timeoutMs: 30_000 },
  );
  const sizes = parseStatSizes(stat.stdout);
  const missing = AKODE_BINARY_FILES.filter((file) => sizes.get(file.name) !== file.sizeBytes).map(
    (file) => file.name,
  );
  const launcher = AKODE_BINARY_FILES[0];
  let launcherSha256: string | undefined;
  if (sizes.has(launcher.name)) {
    const hash = await runExecutorCommand(
      executor,
      `sha256sum ${shellQuote(`${dir}/${launcher.name}`)}`,
      { alpine: true, timeoutMs: 30_000 },
    );
    launcherSha256 = parseSha256sum(hash.stdout);
  }
  if (missing.length > 0)
    return {
      ok: false,
      missing,
      launcherSha256,
      error:
        missing.length === AKODE_BINARY_FILES.length
          ? `No llama-server bundle in ${dir} yet — download it, upload the .tar.gz, or sideload the files into ${LOCAL_ENGINE_BINARY_DIR_ANDROID}.`
          : `Incomplete llama-server bundle — missing or wrong size: ${missing.join(", ")}. Re-download or re-upload the bundle.`,
    };
  if (launcherSha256 && launcherSha256 !== launcher.sha256)
    return {
      ok: false,
      missing,
      launcherSha256,
      error: "llama-server SHA-256 mismatch — the bundle is corrupt. Delete it and download again.",
    };
  return { ok: true, missing: [], launcherSha256 };
}

/**
 * Detect a sideloaded bundle: returns the Alpine launcher path when the
 * full bundle verifies in the bin dir, undefined when no launcher is
 * there at all. Throws when a launcher is present but the bundle is
 * incomplete or corrupt — that is a setup error, not an absence.
 */
export async function detectSideloadedBinary(
  executor: PluginExecutor,
  binDir: string = LOCAL_ENGINE_BINARY_DIR_ALPINE,
): Promise<string | undefined> {
  const dir = binDir.replace(/\/+$/, "");
  const probe = await runExecutorCommand(
    executor,
    `test -f ${shellQuote(`${dir}/${LOCAL_ENGINE_BINARY_NAME}`)} && echo yes || echo no`,
    { alpine: true, timeoutMs: 30_000 },
  );
  if (probe.stdout.trim() !== "yes") return undefined;
  const check = await verifyBinaryBundle(executor, dir);
  if (!check.ok)
    throw new Error(check.error ?? "Sideloaded llama-server bundle failed verification.");
  return binaryAlpinePath(dir);
}

export type BinaryDownloadResult = {
  /** Alpine path of the verified tarball. */
  path: string;
  bytes: number;
  sha256: string;
};

export type BinaryDownloadDeps = {
  executor: PluginExecutor;
  binDir?: string;
};

/**
 * Download the release tarball into the bin dir (resume-safe), then
 * verify it. Throws a plain Error on failure — the partial file stays
 * for resume on the next try. Does NOT extract: call
 * installBinaryFromArchive on the result.
 */
export async function downloadBinaryBundle(
  deps: BinaryDownloadDeps,
  release: BinaryRelease = AKODE_BINARY_RELEASE,
  onProgress?: (progress: ModelDownloadProgress) => void,
): Promise<BinaryDownloadResult> {
  const binDir = deps.binDir ?? LOCAL_ENGINE_BINARY_DIR_ALPINE;
  const path = binaryBundleAlpinePath(binDir);
  const command = buildBinaryDownloadCommand(release, binDir);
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
                  `Binary download failed (exit ${code}). ` +
                    `If the release asset isn't published yet, upload the bundle instead — ` +
                    `the partial file stays for resume.`,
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
                totalBytes: release.tarballSizeBytes,
                line,
              });
          }
        },
        true,
      )
      .then(undefined, (error) => fail(error instanceof Error ? error : new Error(String(error))));
  });
  if (bytes === undefined || bytes !== release.tarballSizeBytes)
    throw new Error(
      `Downloaded size mismatch: got ${bytes === undefined ? "unknown" : formatBytes(bytes)}, expected ${formatBytes(release.tarballSizeBytes)}.`,
    );
  if (sha256 && sha256 !== release.tarballSha256.toLowerCase())
    throw new Error("SHA-256 mismatch — the download is corrupt. Delete it and download again.");
  return { path, bytes, sha256: sha256 ?? release.tarballSha256 };
}

/**
 * Extract a .tar.gz bundle into the bin dir (wiping any previous bundle
 * files first) and verify the result. Returns the installed launcher path.
 */
export async function installBinaryFromArchive(
  executor: PluginExecutor,
  archivePath: string,
  binDir: string = LOCAL_ENGINE_BINARY_DIR_ALPINE,
): Promise<{ binaryPath: string }> {
  const dir = binDir.replace(/\/+$/, "");
  const wipe = AKODE_BINARY_FILES.map((file) => `rm -f ${shellQuote(`${dir}/${file.name}`)}`).join(
    "\n",
  );
  const result = await runExecutorCommand(
    executor,
    [
      `mkdir -p ${shellQuote(dir)}`,
      wipe,
      `tar -xzf ${shellQuote(archivePath)} -C ${shellQuote(dir)}`,
      `chmod +x ${shellQuote(`${dir}/${LOCAL_ENGINE_BINARY_NAME}`)}`,
    ].join("\n"),
    { alpine: true, timeoutMs: 120_000 },
  );
  if (result.exitCode !== 0)
    throw new Error(
      `Could not extract the llama-server bundle (exit ${result.exitCode}): ${result.stderr || "tar failed"}. The file may not be a .tar.gz bundle.`,
    );
  const check = await verifyBinaryBundle(executor, dir);
  if (!check.ok) throw new Error(check.error ?? "Installed bundle failed verification.");
  return { binaryPath: binaryAlpinePath(dir) };
}

/**
 * Install from a user-picked file (the upload path):
 * - a .tar.gz bundle → extract it (same as the download path);
 * - the `llama-server` launcher itself → copy it plus every sibling
 *   .so from the same folder, then verify (the .so files must travel
 *   with the launcher — a lone launcher cannot run).
 * Anything else is rejected with a plain message.
 */
export async function installBinaryFromFile(
  executor: PluginExecutor,
  pickedPath: string,
  binDir: string = LOCAL_ENGINE_BINARY_DIR_ALPINE,
): Promise<{ binaryPath: string }> {
  const dir = binDir.replace(/\/+$/, "");
  const trimmed = pickedPath.trim();
  if (isTarballPath(trimmed)) return installBinaryFromArchive(executor, trimmed, dir);
  if (!isLauncherPath(trimmed))
    throw new Error(
      `Pick the ${AKODE_BINARY_RELEASE.bundleName} bundle or the llama-server file — "${trimmed.split("/").pop() ?? trimmed}" is neither.`,
    );
  const sourceDir = trimmed.split("/").slice(0, -1).join("/") || ".";
  const copies = AKODE_BINARY_FILES.map(
    (file) =>
      `cp ${shellQuote(`${sourceDir}/${file.name}`)} ${shellQuote(dir)}/ 2>/dev/null || true`,
  ).join("\n");
  const result = await runExecutorCommand(
    executor,
    [
      `mkdir -p ${shellQuote(dir)}`,
      copies,
      `chmod +x ${shellQuote(`${dir}/${LOCAL_ENGINE_BINARY_NAME}`)}`,
    ].join("\n"),
    { alpine: true, timeoutMs: 120_000 },
  );
  if (result.exitCode !== 0)
    throw new Error(`Could not copy the llama-server files (exit ${result.exitCode}).`);
  const check = await verifyBinaryBundle(executor, dir);
  if (!check.ok) throw new Error(check.error ?? "Uploaded bundle failed verification.");
  return { binaryPath: binaryAlpinePath(dir) };
}
