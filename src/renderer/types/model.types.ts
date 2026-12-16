export interface ModelEntry {
  id: string;
  label?: string;
}

export interface ProviderEntry {
  id: string;
  available?: boolean;
  models?: ModelEntry[];
}

export interface Selection {
  provider: string;
  model: string;
  changed: boolean;
}
