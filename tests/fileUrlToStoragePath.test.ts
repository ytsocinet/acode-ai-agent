import { expect, test } from "vitest";
import { fileUrlToStoragePath } from "../src/app/agentController.ts";

test("fileUrlToStoragePath converts picker URLs to storage paths", () => {
  expect(fileUrlToStoragePath("file:///storage/emulated/0/Download/bundle.tar.gz")).toBe(
    "/storage/emulated/0/Download/bundle.tar.gz",
  );
  expect(fileUrlToStoragePath("file:///storage/emulated/0/Download/my%20bundle.tar.gz")).toBe(
    "/storage/emulated/0/Download/my bundle.tar.gz",
  );
  expect(fileUrlToStoragePath("/storage/emulated/0/Download/bundle.tar.gz")).toBe(
    "/storage/emulated/0/Download/bundle.tar.gz",
  );
  expect(
    fileUrlToStoragePath("content://com.android.providers.downloads.documents/document/12"),
  ).toBeUndefined();
  expect(fileUrlToStoragePath("")).toBeUndefined();
  expect(fileUrlToStoragePath("file://%zz")).toBeUndefined();
});
