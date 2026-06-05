export type Status = "pass" | "warn" | "fail";

export interface FieldResult {
  field: string;
  label: string;
  dimension: "match" | "regulatory";
  status: Status;
  extracted?: string | null;
  expected?: string | null;
  confidence?: number;
  reason: string;
  similarity?: number;
  judged?: boolean;
}

export interface VerifyResult {
  overall: Status | "unreadable";
  unreadable?: boolean;
  message?: string;
  beverageType: string | null;
  imageCount?: number;
  fieldSources?: Record<string, number>;
  imageQuality: { legible: boolean; issues: string[] };
  fields: FieldResult[];
  dimensions: { match: FieldResult[]; regulatory: FieldResult[] };
  extraction: { fields: Record<string, unknown>; model: string };
  escalations: Array<{ field: string; equivalent: boolean; reason: string }>;
  usage: {
    extract: { model: string; inputTokens: number; outputTokens: number; costUsd: number };
    escalation: { tokens: { inputTokens: number; outputTokens: number }; costUsd: number; latencyMs?: number };
    totalCostUsd: number;
  };
  latencyMs: number;
}

export interface Application {
  beverageType?: string;
  // Whether the product is imported. Drives whether country of origin is shown
  // and required, and how the responsible party is framed (importer vs bottler).
  // Form-state only — not part of the wire payload (see cleanApplication).
  imported?: boolean;
  brandName?: string;
  classType?: string;
  alcoholContent?: string;
  netContents?: string;
  producerName?: string;
  producerAddress?: string;
  countryOfOrigin?: string;
}

export interface PreparedImage {
  base64: string;
  mimeType: string;
  previewUrl: string;
  fileName: string;
}
