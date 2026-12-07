import { expect, test } from "vitest";
import {
  buildDownloadCommand,
  parseDownloadPercent,
  parseFileSize,
  parseSha256sum,
} from "../../src/localEngine/downloads";
import { DEFAULT_LOCAL_MODEL } from "../../src/localEngine/models";

test("parseDownloadPercent reads curl and wget progress lines", () => {
  expect(parseDownloadPercent(" 45.2% of 1.88G")).toBe(45.2);
  expect(parseDownloadPercent("Llama-3.2-3B  1234567  78%  1.2MB/s")).toBe(78);
  expect(parseDownloadPercent("100%")).toBe(100);
  expect(parseDownloadPercent("2019377696")).toBeUndefined();
  expect(parseDownloadPercent("")).toBeUndefined();
  expect(parseDownloadPercent("150%")).toBeUndefined();
});

test("parseSha256sum reads a sha256sum line", () => {
  expect(
    parseSha256sum(
      "6c1a2b41161032677be168d354123594c0e6e67d2b9227c84f296ad037c728ff  /x/model.gguf\n",
    ),
  ).toBe("6c1a2b41161032677be168d354123594c0e6e67d2b9227c84f296ad037c728ff");
  expect(parseSha256sum("not a hash")).toBeUndefined();
});

test("parseFileSize reads a stat line", () => {
  expect(parseFileSize("2019377696\n")).toBe(2_019_377_696);
  expect(parseFileSize("abc")).toBeUndefined();
});

test("buildDownloadCommand resumes, moves into place, then verifies", () => {
  const command = buildDownloadCommand(
    DEFAULT_LOCAL_MODEL,
    "/storage/emulated/0/Download/ACODE/models",
  );
  // Resume-safe download: curl -C - with a wget fallback (Alpine minirootfs has busybox wget, not curl).
  expect(command).toContain("curl -L -C - --retry 3");
  expect(command).toContain("wget -c -O");
  expect(command).toContain("huggingface.co/bartowski/Llama-3.2-3B-Instruct-GGUF");
  // Atomic-ish: download to .part, then move.
  expect(command).toContain("Llama-3.2-3B-Instruct-Q4_K_M.gguf.part");
  expect(command).toContain("mv ");
  // Verification output for the caller to parse.
  expect(command).toContain("stat -c %s");
  expect(command).toContain("sha256sum");
  // Nothing in the command leaks credentials; the URL is a public HF file.
  expect(command).not.toContain("Authorization");
});
