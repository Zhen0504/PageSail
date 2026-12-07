export type InsightTreeNodeItem = {
  id: string;
  label: string;
  doc_ids: string[];
};

export type InsightTreeEdgeItem = {
  source: string;
  target: string;
  weight: number;
};

export type InsightTreeGenerateResponse = {
  nodes: InsightTreeNodeItem[];
  edges: InsightTreeEdgeItem[];
};

export type InsightTreeGeneratePayload = {
  max_nodes?: number;
};

export type InsightTreeEvidenceItem = {
  doc_id: string;
  title: string;
  snippet: string;
  relevance: string;
  score: number;
  paragraph_id?: string | null;
  paragraph_index?: number | null;
};

export type InsightTreeEvidencePayload = {
  label: string;
  doc_ids: string[];
};

export type InsightTreeEvidenceResponse = {
  label: string;
  evidence: InsightTreeEvidenceItem[];
};
