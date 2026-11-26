export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  model?: string;
  createdAt: string;
  usage?: {
    promptTokens: number | null;
    completionTokens: number | null;
    totalTokens: number | null;
  };
  error?: string;
}

export interface Conversation {
  id: string;
  title: string;
  model: string;
  createdAt: string;
  updatedAt: string;
  messages: ChatMessage[];
}

export interface ConversationSummary {
  id: string;
  title: string;
  model: string;
  messageCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface OpenClawAgentInfo {
  id: string;
  workspace: string | null;
  model: string | null;
  bindings: number;
  isDefault: boolean;
  status: 'available' | 'unknown';
}

export interface OpenClawCronInfo {
  id: string;
  name: string;
  schedule: string | null;
  enabled: boolean | null;
  lastStatus: string | null;
}

export type AgentTaskStatus = 'running' | 'completed' | 'failed' | 'stopped';

export interface AgentTaskRecord {
  id: string;
  agentId: string;
  prompt: string;
  model: string | null;
  status: AgentTaskStatus;
  requiresConfirmation: boolean;
  riskFlags: string[];
  createdAt: string;
  startedAt: string;
  finishedAt: string | null;
  output: string;
  logs: string[];
  errorCode: string | null;
  errorMessage: string | null;
}

export interface UsageRecord {
  id: string;
  source: 'chat' | 'model_test' | 'agent';
  provider: string;
  model: string;
  tier: 'free' | 'free_tier' | 'paid' | 'unverified';
  success: boolean;
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
  estimatedCostUsd: number | null;
  timestamp: string;
  errorCode?: string;
}

export interface BridgeSettings {
  strictFreeMode: boolean;
  autoRefreshHealth: boolean;
  confirmSensitiveActions: boolean;
  defaultBaseUrl: string;
}
