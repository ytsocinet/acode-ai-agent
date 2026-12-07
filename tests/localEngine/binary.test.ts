import { expect, test } from "vitest";
import {
  AKODE_BINARY_FILES,
  AKODE_BINARY_RELEASE,
  AKODE_BINARY_TOTAL_BYTES,
  binaryAlpinePath,
  binaryBundleAlpinePath,
  buildBinaryDownloadCommand,
  detectSideloadedBinary,
  downloadBinaryBundle,
  installBinaryFromArchive,
  installBinaryFromFile,
  isLauncherPath,
  isTarballPath,
  parseStatSizes,
  sideloadBinaryFolderLabel,
  verifyBinaryBundle,
} from "../../src/localEngine/binary";
import type { PluginExecutor } from "../../src/localEngine/executor";

const BIN_DIR = "/storage/emulated/0/Download/ACODE/bin";
const LAUNCHER = AKODE_BINARY_FILES[0];

/** Fake Executor: models the bin dir as a set of present bundle files. */
function scriptedExecutor(options?: {
  present?: string[];
  launcherSha256?: string;
  sideloadProbe?: "yes" | "no";
  downloadSize?: number;
}): {
  executor: PluginExecutor;
  started: string[];
  setPresent: (names: string[]) => void;
} {
  let present = new Set(options?.present ?? []);
  const started: string[] = [];
  const executor: PluginExecutor = {
    async start(command, onData, _alpine) {
      started.push(command);
      const emit = (type: string, data: string) => onData(type, data);
      if (command.includes("curl -L -C -")) {
        emit("stdout", " 50.0%");
        emit("stdout", String(options?.downloadSize ?? AKODE_BINARY_RELEASE.tarballSizeBytes));
        emit(
          "stdout",
          `${AKODE_BINARY_RELEASE.tarballSha256}  ${BIN_DIR}/${AKODE_BINARY_RELEASE.bundleName}`,
        );
      } else if (command.includes("stat -c '%s %n'")) {
        for (const file of AKODE_BINARY_FILES) {
          if (present.has(file.name)) emit("stdout", `${file.sizeBytes} ${BIN_DIR}/${file.name}`);
        }
      } else if (command.includes("sha256sum") && command.includes("llama-server")) {
        emit("stdout", `${options?.launcherSha256 ?? LAUNCHER.sha256}  ${BIN_DIR}/llama-server`);
      } else if (command.includes("test -f") && command.includes("llama-server")) {
        emit("stdout", options?.sideloadProbe ?? (present.has("llama-server") ? "yes" : "no"));
      } else if (command.includes("tar -xzf")) {
        present = new Set(AKODE_BINARY_FILES.map((file) => file.name));
      }
      emit("exit", "0");
      return "proc-1";
    },
    async stop() {
      return undefined;
    },
  };
  return { executor, started, setPresent: (names) => (present = new Set(names)) };
}

const ALL_FILES = AKODE_BINARY_FILES.map((file) => file.name);

test("release manifest is the real built bundle (llama.cpp v1.1.0, NDK r29, arm64)", () => {
  expect(AKODE_BINARY_RELEASE.version).toBe("llama.cpp v1.1.0");
  expect(AKODE_BINARY_RELEASE.bundleName).toBe("llama-server-android-arm64-v1.1.0.tar.gz");
  expect(AKODE_BINARY_RELEASE.tag).toBe("akode-binary-v1.1.0");
  expect(AKODE_BINARY_RELEASE.url).toBe(
    "https://github.com/ytsocinet/acode-ai-agent/releases/download/akode-binary-v1.1.0/llama-server-android-arm64-v1.1.0.tar.gz",
  );
  expect(AKODE_BINARY_RELEASE.tarballSizeBytes).toBe(13_757_372);
  expect(AKODE_BINARY_RELEASE.tarballSha256).toBe(
    "e30e06c84eb1bff2af36bb208020ceb300a49a6cf081530ab487499d4567c761",
  );
  expect(AKODE_BINARY_FILES).toHaveLength(14);
  expect(AKODE_BINARY_FILES[0]).toEqual({
    name: "llama-server",
    sizeBytes: 4_224,
    sha256: "4b094dddb400dfe151559ea690e5d226728ac78f0016b8bdd86103a858d53c06",
  });
  expect(AKODE_BINARY_TOTAL_BYTES).toBe(32_130_584);
  for (const file of AKODE_BINARY_FILES) {
    expect(file.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(file.sizeBytes).toBeGreaterThan(0);
  }
});

test("binary path helpers", () => {
  expect(binaryAlpinePath(`${BIN_DIR}/`)).toBe(`${BIN_DIR}/llama-server`);
  expect(binaryBundleAlpinePath(BIN_DIR)).toBe(
    `${BIN_DIR}/llama-server-android-arm64-v1.1.0.tar.gz`,
  );
  expect(isTarballPath("bundle.tar.gz")).toBe(true);
  expect(isTarballPath("bundle.TAR.GZ")).toBe(true);
  expect(isTarballPath("llama-server")).toBe(false);
  expect(isLauncherPath("/x/llama-server")).toBe(true);
  expect(isLauncherPath("/x/bundle.tar.gz")).toBe(false);
  expect(sideloadBinaryFolderLabel()).toBe("Download/ACODE/bin");
});

test("parseStatSizes reads name → size lines", () => {
  const sizes = parseStatSizes("4224 /x/bin/llama-server\n670152 /x/bin/libggml.so\n");
  expect(sizes.get("llama-server")).toBe(4_224);
  expect(sizes.get("libggml.so")).toBe(670_152);
  expect(sizes.get("nope")).toBeUndefined();
});

test("buildBinaryDownloadCommand resumes, moves into place, then verifies", () => {
  const command = buildBinaryDownloadCommand(AKODE_BINARY_RELEASE, BIN_DIR);
  expect(command).toContain("curl -L -C - --retry 3");
  expect(command).toContain("wget -c -O");
  expect(command).toContain(AKODE_BINARY_RELEASE.url);
  expect(command).toContain("llama-server-android-arm64-v1.1.0.tar.gz.part");
  expect(command).toContain("mv ");
  expect(command).toContain("stat -c %s");
  expect(command).toContain("sha256sum");
  expect(command).not.toContain("Authorization");
});

test("verifyBinaryBundle passes a complete bundle", async () => {
  const { executor } = scriptedExecutor({ present: ALL_FILES });
  const result = await verifyBinaryBundle(executor, BIN_DIR);
  expect(result.ok).toBe(true);
  expect(result.missing).toEqual([]);
  expect(result.launcherSha256).toBe(LAUNCHER.sha256);
});

test("verifyBinaryBundle names missing files and reports an empty bin dir plainly", async () => {
  const { executor } = scriptedExecutor({ present: ["llama-server"] });
  const partial = await verifyBinaryBundle(executor, BIN_DIR);
  expect(partial.ok).toBe(false);
  expect(partial.missing).toContain("libllama.so");
  expect(partial.missing).not.toContain("llama-server");
  expect(partial.error).toContain("Incomplete llama-server bundle");

  const empty = scriptedExecutor({ present: [] });
  const absent = await verifyBinaryBundle(empty.executor, BIN_DIR);
  expect(absent.ok).toBe(false);
  expect(absent.missing).toHaveLength(14);
  expect(absent.error).toContain("No llama-server bundle");
});

test("verifyBinaryBundle rejects a launcher with the wrong SHA-256", async () => {
  const { executor } = scriptedExecutor({
    present: ALL_FILES,
    launcherSha256: "0".repeat(64),
  });
  const result = await verifyBinaryBundle(executor, BIN_DIR);
  expect(result.ok).toBe(false);
  expect(result.error).toContain("SHA-256 mismatch");
});

test("detectSideloadedBinary returns the launcher path, or undefined when absent", async () => {
  const { executor } = scriptedExecutor({ present: ALL_FILES });
  expect(await detectSideloadedBinary(executor, BIN_DIR)).toBe(`${BIN_DIR}/llama-server`);

  const empty = scriptedExecutor({ present: [] });
  expect(await detectSideloadedBinary(empty.executor, BIN_DIR)).toBeUndefined();
});

test("detectSideloadedBinary throws on a corrupt sideloaded bundle", async () => {
  const { executor } = scriptedExecutor({ present: ["llama-server"] });
  await expect(detectSideloadedBinary(executor, BIN_DIR)).rejects.toThrow(
    "Incomplete llama-server bundle",
  );
});

test("downloadBinaryBundle downloads the release tarball and verifies it", async () => {
  const { executor, started } = scriptedExecutor({});
  const percents: Array<number | undefined> = [];
  const result = await downloadBinaryBundle(
    { executor, binDir: BIN_DIR },
    AKODE_BINARY_RELEASE,
    (progress) => percents.push(progress.percent),
  );
  expect(result.path).toBe(`${BIN_DIR}/llama-server-android-arm64-v1.1.0.tar.gz`);
  expect(result.bytes).toBe(13_757_372);
  expect(result.sha256).toBe(AKODE_BINARY_RELEASE.tarballSha256);
  expect(percents).toContain(50);
  expect(started[0]).toContain("curl -L -C -");
});

test("downloadBinaryBundle rejects a size mismatch", async () => {
  const { executor } = scriptedExecutor({ downloadSize: 123 });
  await expect(
    downloadBinaryBundle({ executor, binDir: BIN_DIR }, AKODE_BINARY_RELEASE),
  ).rejects.toThrow("size mismatch");
});

test("installBinaryFromArchive extracts and verifies", async () => {
  const { executor, started } = scriptedExecutor({ present: [] });
  const result = await installBinaryFromArchive(
    executor,
    `${BIN_DIR}/llama-server-android-arm64-v1.1.0.tar.gz`,
    BIN_DIR,
  );
  expect(result.binaryPath).toBe(`${BIN_DIR}/llama-server`);
  expect(started[0]).toContain("tar -xzf");
  expect(started[0]).toContain("chmod +x");
});

test("installBinaryFromFile accepts a tarball or a launcher with its siblings", async () => {
  const tarball = scriptedExecutor({ present: [] });
  await expect(
    installBinaryFromFile(
      tarball.executor,
      `${BIN_DIR}/llama-server-android-arm64-v1.1.0.tar.gz`,
      BIN_DIR,
    ),
  ).resolves.toEqual({ binaryPath: `${BIN_DIR}/llama-server` });

  const launcher = scriptedExecutor({ present: ALL_FILES });
  await expect(
    installBinaryFromFile(launcher.executor, "/sdcard/Download/llama-server", BIN_DIR),
  ).resolves.toEqual({ binaryPath: `${BIN_DIR}/llama-server` });
});

test("installBinaryFromFile rejects a lone launcher without its .so files", async () => {
  const { executor } = scriptedExecutor({ present: ["llama-server"] });
  await expect(
    installBinaryFromFile(executor, "/sdcard/Download/llama-server", BIN_DIR),
  ).rejects.toThrow("Incomplete llama-server bundle");
});

test("installBinaryFromFile rejects anything that is neither bundle nor launcher", async () => {
  const { executor } = scriptedExecutor({});
  await expect(
    installBinaryFromFile(executor, "/sdcard/Download/readme.txt", BIN_DIR),
  ).rejects.toThrow(
    "Pick the llama-server-android-arm64-v1.1.0.tar.gz bundle or the llama-server file",
  );
});
