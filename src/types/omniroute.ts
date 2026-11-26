export interface Model {
  id: string;
  owned_by?: string;
  [key: string]: unknown;
}

export interface Connection {
  baseUrl: string;
  apiKey: string;
}

export type ModelPricingTier = 'free' | 'free_tier' | 'paid' | 'unverified';

export interface ModelPricingInfo {
  prompt: number | null;
  completion: number | null;
  currency: string;
}

export interface EnrichedModel {
  id: string;
  owned_by?: string;
  provider: string;
  tier: ModelPricingTier;
  isFree: boolean;
  pricingVerified: boolean;
  hasQuotaLimits: boolean;
  pricing: ModelPricingInfo | null;
  isCombo: boolean;
  comboMembers?: string[];
  contextLength: number | null;
  status: 'available' | 'unknown';
  reason: string;
}

export interface AutoRouteOption {
  id: 'auto:free' | 'auto' | 'auto:best-coding';
  label: string;
  description: string;
  available: boolean;
  resolvedModel: string | null;
  source: 'native_alias' | 'verified_combo' | 'verified_free_model' | 'unavailable';
  tier: ModelPricingTier;
  strictFreeSafe: boolean;
  mappingNote: string;
}

export interface ProviderSummary {
  name: string;
  modelCount: number;
  freeCount: number;
  freeTierCount: number;
  paidCount: number;
  unverifiedCount: number;
  status: 'online' | 'unknown';
}

export interface ModelCatalogResponse {
  models: EnrichedModel[];
  freeModels: EnrichedModel[];
  autoRoutes: AutoRouteOption[];
  providers: ProviderSummary[];
  fetchedAt: string;
  strictFreeReady: boolean;
  strictFreeReason: string;
}
