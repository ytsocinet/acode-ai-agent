import { expect, test } from "vitest";
import {
  DEFAULT_LOCAL_MODEL,
  formatBytes,
  isGgufPath,
  isStartableModelFile,
  LOCAL_MODEL_ALTERNATIVES,
  LOCAL_MODEL_FAMILIES,
  LOCAL_MODELS,
  localModelByFile,
  localModelById,
  localModelsByFamily,
  modelAlpinePath,
  modelIdFromFile,
} from "../../src/localEngine/models";
import { LOCAL_ENGINE_MAX_MODEL_BYTES } from "../../src/localEngine/constants";

test("default model is Llama-3.2-3B Q4_K_M with verified size and SHA-256", () => {
  expect(DEFAULT_LOCAL_MODEL.repo).toBe("bartowski/Llama-3.2-3B-Instruct-GGUF");
  expect(DEFAULT_LOCAL_MODEL.file).toBe("Llama-3.2-3B-Instruct-Q4_K_M.gguf");
  expect(DEFAULT_LOCAL_MODEL.family).toBe("llama");
  expect(DEFAULT_LOCAL_MODEL.sizeBytes).toBe(2_019_377_696);
  expect(DEFAULT_LOCAL_MODEL.sha256).toBe(
    "6c1a2b41161032677be168d354123594c0e6e67d2b9227c84f296ad037c728ff",
  );
  expect(DEFAULT_LOCAL_MODEL.url).toContain("huggingface.co/bartowski/Llama-3.2-3B-Instruct-GGUF");
});

test("alternatives are one verified coder per family: Qwen + Mistral (no trading, no Qwen3.5 guess)", () => {
  expect(LOCAL_MODEL_ALTERNATIVES).toHaveLength(2);
  expect(LOCAL_MODEL_ALTERNATIVES[0].id).toBe("qwen2.5-coder-3b-instruct-q4_k_m");
  expect(LOCAL_MODEL_ALTERNATIVES[0].family).toBe("qwen");
  expect(LOCAL_MODEL_ALTERNATIVES[0].sizeBytes).toBe(1_929_903_360);
  expect(LOCAL_MODEL_ALTERNATIVES[0].sha256).toBe(
    "3da3afe6cf5c674ac195803ea0dd6fee7e1c228c2105c1ce8c66890d1d4ab460",
  );
  expect(LOCAL_MODEL_ALTERNATIVES[1].id).toBe("ministral-3-3b-instruct-2512-q4_k_m");
  expect(LOCAL_MODEL_ALTERNATIVES[1].family).toBe("mistral");
  expect(LOCAL_MODEL_ALTERNATIVES[1].repo).toBe(
    "bartowski/mistralai_Ministral-3-3B-Instruct-2512-GGUF",
  );
  expect(LOCAL_MODEL_ALTERNATIVES[1].file).toBe(
    "mistralai_Ministral-3-3B-Instruct-2512-Q4_K_M.gguf",
  );
  expect(LOCAL_MODEL_ALTERNATIVES[1].sizeBytes).toBe(2_146_498_528);
  expect(LOCAL_MODEL_ALTERNATIVES[1].sha256).toBe(
    "fec9d28c7f8dab7c6857d54b56c8264cce57d6f6d9003bd4110f6457f071c65a",
  );
  expect(LOCAL_MODELS[0]).toBe(DEFAULT_LOCAL_MODEL);
});

test("catalog holds exactly one model per family", () => {
  expect(LOCAL_MODEL_FAMILIES).toEqual(["llama", "qwen", "mistral"]);
  const byFamily = localModelsByFamily();
  expect(byFamily).toHaveLength(3);
  expect(byFamily.map((model) => model.family)).toEqual(["llama", "qwen", "mistral"]);
  expect(byFamily[0]).toBe(DEFAULT_LOCAL_MODEL);
  expect(new Set(LOCAL_MODELS.map((model) => model.family)).size).toBe(LOCAL_MODELS.length);
});

test("model lookup by id and by filename", () => {
  expect(localModelById("llama-3.2-3b-instruct-q4_k_m")).toBe(DEFAULT_LOCAL_MODEL);
  expect(localModelById("nope")).toBeUndefined();
  expect(localModelByFile("Llama-3.2-3B-Instruct-Q4_K_M.gguf")).toBe(DEFAULT_LOCAL_MODEL);
  expect(localModelByFile("/some/dir/Qwen2.5-Coder-3B-Instruct-Q4_K_M.gguf")).toBe(
    LOCAL_MODEL_ALTERNATIVES[0],
  );
  expect(localModelByFile("unknown.gguf")).toBeUndefined();
});

test("modelIdFromFile strips the extension", () => {
  expect(modelIdFromFile("/a/b/Llama-3.2-3B-Instruct-Q4_K_M.gguf")).toBe(
    "Llama-3.2-3B-Instruct-Q4_K_M",
  );
  expect(modelIdFromFile("model.GGUF")).toBe("model");
});

test("modelAlpinePath joins the models dir and filename", () => {
  expect(modelAlpinePath("/storage/emulated/0/Download/ACODE/models/", DEFAULT_LOCAL_MODEL)).toBe(
    "/storage/emulated/0/Download/ACODE/models/Llama-3.2-3B-Instruct-Q4_K_M.gguf",
  );
});

test("RAM guard refuses non-GGUF and oversized files", () => {
  expect(isGgufPath("model.gguf")).toBe(true);
  expect(isGgufPath("model.GGUF")).toBe(true);
  expect(isGgufPath("model.bin")).toBe(false);
  expect(isStartableModelFile("m.gguf", 2_019_377_696)).toBe(true);
  expect(isStartableModelFile("m.gguf", LOCAL_ENGINE_MAX_MODEL_BYTES + 1)).toBe(false);
  expect(isStartableModelFile("m.bin", 100)).toBe(false);
  expect(isStartableModelFile("m.gguf")).toBe(true); // unknown size: allowed, verified at load
});

test("formatBytes renders GB for models", () => {
  expect(formatBytes(2_019_377_696)).toBe("1.88 GB");
  expect(formatBytes(512)).toBe("512 B");
});
