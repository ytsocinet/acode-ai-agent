import { DEFAULT_COMPACTION_POLICY } from "@earendil-works/pi-durable";
import { DEFAULT_LOCAL_ENGINE_SETTINGS } from "../localEngine/constants";
import { hpOllamaEndpoint, sanitizeCustomEndpoints } from "../providers/customEndpoints";
import { parseSettings } from "./schema";
import type { AgentSettings } from "./types";

const STORAGE_KEY = "akode.agent-swarm.settings.v1";

export const DEFAULT_SETTINGS: AgentSettings = {
  providerId: "openrouter",
  modelId: "qwen/qwen3.7-flash",
  thinkingLevel: "medium",
  backend: "cloud",
  localEngine: { ...DEFAULT_LOCAL_ENGINE_SETTINGS },
  permissionMode: "ask",
  includeSelection: true,
  hideThinkingBlock: false,
  autoCompaction: DEFAULT_COMPACTION_POLICY.enabled,
  compactionReserveTokens: DEFAULT_COMPACTION_POLICY.reserveTokens,
  compactionKeepRecentTokens: DEFAULT_COMPACTION_POLICY.keepRecentTokens,
  retryEnabled: true,
  retryMaxRetries: 3,
  retryBaseDelayMs: 2_000,
  providerTimeoutMs: 300_000,
  providerMaxRetries: 0,
  providerMaxRetryDelayMs: 60_000,
  transport: "auto",
  steeringMode: "one-at-a-time",
  followUpMode: "one-at-a-time",
  enableSkillCommands: true,
  autocompleteMaxVisible: 10,
  imageAutoResize: true,
  codemode: true,
  blockImages: false,
  globalSkillRoots: [],
  maxHistoryMessages: 80,
  maxTurns: 0,
  maxWalkFiles: 200,
  showTaskTray: true,
  activeWorkspaceId: "",
  activeChatId: "",
  customModels: {},
  // Fresh installs start with Aaron's HP Ollama endpoint already there —
  // the preset picker stays for adding more. Existing stored settings are
  // never clobbered: see #read, which seeds only when the stored record
  // never had any custom endpoints.
  customEndpoints: [hpOllamaEndpoint()],
};

export class SettingsStore {
  #value: AgentSettings;
  #listeners = new Set<(settings: AgentSettings) => void>();

  constructor() {
    this.#value = this.#read();
  }

  get value(): AgentSettings {
    return {
      ...this.#value,
      customModels: { ...this.#value.customModels },
      customEndpoints: this.#value.customEndpoints.map((endpoint) => ({
        ...endpoint,
        models: [...endpoint.models],
      })),
      globalSkillRoots: [...this.#value.globalSkillRoots],
    };
  }

  update(patch: Partial<AgentSettings>): AgentSettings {
    const next = this.#sanitize({ ...this.#value, ...patch });
    this.#value = next;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch (error) {
      console.warn("AI settings could not be persisted", error);
    }
    for (const listener of this.#listeners) listener(this.value);
    return this.value;
  }

  subscribe(listener: (settings: AgentSettings) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #read(): AgentSettings {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...DEFAULT_SETTINGS };
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (parsed.autoApproveEdits === true && parsed.permissionMode === undefined)
        parsed.permissionMode = "allow-edits";
      // Seed the HP endpoint only when the stored record never had any
      // custom endpoints (fresh install, or settings from before endpoints
      // existed). A stored empty list means the user cleared them — leave
      // it empty; a stored list of any kind is never injected into.
      const hadEndpointsKey = Array.isArray(parsed.customEndpoints);
      const sanitized = this.#sanitize({ ...DEFAULT_SETTINGS, ...parsed });
      if (!hadEndpointsKey) sanitized.customEndpoints = [hpOllamaEndpoint()];
      return sanitized;
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  #sanitize(value: AgentSettings): AgentSettings {
    const parsed = parseSettings(value);
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      customEndpoints: sanitizeCustomEndpoints(parsed.customEndpoints),
    };
  }
}
