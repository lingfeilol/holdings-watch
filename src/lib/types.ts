export type HoldingSource = "sample" | "manual" | "tzzb";

export type Holding = {
  id: string;
  source: HoldingSource;
  accountName: string | null;
  code: string;
  name: string;
  market: "sh" | "sz" | "bj";
  shares: number;
  costPrice: number | null;
};

export type Quote = {
  symbol: string;
  code: string;
  name: string;
  price: number;
  prevClose: number;
  change: number;
  changePct: number;
  high: number;
  low: number;
  open: number;
  volume: number;
  amount: number;
  quotedAt: string;
};

export type Settings = {
  monitorEnabled: boolean;
  monitorIntervalMinutes: number;
  tradingHoursOnly: boolean;
  dailyReportEnabled: boolean;
  dailyReportTime: string;
  alertChangePct: number;
  sendQuietDigest: boolean;
  feishuWebhook: string;
  wecomWebhook: string;
  dingtalkWebhook: string;
  dingtalkSecret: string;
  pushplusToken: string;
  llmBaseUrl: string;
  llmModel: string;
  updatedAt: string;
};

export type PublicSettings = Omit<
  Settings,
  "feishuWebhook" | "wecomWebhook" | "dingtalkWebhook" | "dingtalkSecret" | "pushplusToken"
> & {
  feishuConfigured: boolean;
  wecomConfigured: boolean;
  dingtalkConfigured: boolean;
  pushplusConfigured: boolean;
  feishuHint: string;
  wecomHint: string;
  dingtalkHint: string;
  llmConfigured: boolean;
};

export type AlertRecord = {
  id: string;
  createdAt: string;
  kind: string;
  title: string;
  body: string;
  delivered: string;
};

export type ReportRecord = {
  id: string;
  createdAt: string;
  reportDate: string;
  title: string;
  body: string;
  source: string;
};
