import {
  HP_OLLAMA_BASE_URL,
  isLoopbackUrl,
  type CustomEndpoint,
  type CustomEndpointDraft,
} from "./customEndpoints";
import { LOCAL_ENGINE_BASE_URL, LOCAL_ENGINE_NAME } from "../localEngine/constants";

/** Which family of models the agent runs on. Local = on-phone GGUF engine
 * (Phase 2, loopback llama-server). HP = Aaron's Ollama server on Tailscale.
 * Cloud = built-in providers (Gemini, OpenRouter, …). */
export const BACKEND_IDS = ["local", "hp", "cloud"] as const;
export type BackendId = (typeof BACKEND_IDS)[number];

export const BACKENDS: Array<{ id: BackendId; label: string; hint: string }> = [
  { id: "local", label: "Local", hint: "On this phone" },
  { id: "hp", label: "HP", hint: "Your Ollama server" },
  { id: "cloud", label: "Cloud", hint: "Gemini / OpenRouter" },
];

export { HP_OLLAMA_MODELS } from "./customEndpoints";

/**
 * Which backend family a provider belongs to, from the active provider and
 * the saved custom endpoints. Returns undefined for a custom endpoint that
 * is neither the on-phone engine nor the HP server — the pill leaves those
 * unclassified rather than guessing.
 */
export function backendForProvider(
  providerId: string,
  customEndpoints: readonly CustomEndpoint[],
): BackendId | undefined {
  const endpoint = customEndpoints.find((item) => item.id === providerId);
  if (!endpoint) return "cloud";
  if (isLoopbackUrl(endpoint.baseUrl)) return "local";
  if (endpoint.baseUrl === HP_OLLAMA_BASE_URL) return "hp";
  return undefined;
}

/** The HP Ollama custom endpoint, if one has been saved. */
export function hpEndpoint(customEndpoints: readonly CustomEndpoint[]): CustomEndpoint | undefined {
  return customEndpoints.find((item) => item.baseUrl === HP_OLLAMA_BASE_URL);
}

/** The on-phone local engine endpoint, if one has been saved (Phase 2). */
export function localEndpoint(
  customEndpoints: readonly CustomEndpoint[],
): CustomEndpoint | undefined {
  return customEndpoints.find((item) => isLoopbackUrl(item.baseUrl));
}

/**
 * Draft for the auto-created Local Engine endpoint: loopback llama-server,
 * keyless, localCompat (no developer role, no reasoning effort — the
 * effort picker hides for local models). Finalized by
 * AgentController.ensureLocalEndpoint once the server is up, so /models
 * probing can fill the list live.
 */
export function localEngineEndpointDraft(modelId: string): CustomEndpointDraft {
  return {
    name: LOCAL_ENGINE_NAME,
    baseUrl: LOCAL_ENGINE_BASE_URL,
    models: [modelId],
    fetchModels: true,
    localCompat: true,
    vision: false,
    reasoning: false,
  };
}
