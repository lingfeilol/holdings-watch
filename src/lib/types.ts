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
  turnoverRate: number | null;
  volumeRatio: number | null;
  outerVolume: number | null;
  innerVolume: number | null;
  quotedAt: string;
};

export type MinutePoint = {
  time: string;
  price: number;
  volume: number;
};

export type TapeView = {
  symbol: string;
  todayVolume: number;
  yesterdayVolume: number | null;
  volumeRatio: number | null;
  paceRatio: number | null;
  quoteVolumeRatio: number | null;
  turnoverRate: number | null;
  yesterdayTurnover: number | null;
  changePct: number;
  yesterdayChangePct: number | null;
  changeDiff: number | null;
  vsIndex: number | null;
  volumeState: "放量" | "缩量" | "平量" | "未知";
  action: string;
  reasons: string[];
  alert: boolean;
  todayCurve: MinutePoint[];
  yesterdayCurve: MinutePoint[];
  dataNote: string | null;
  ma5: number | null;
  ma10: number | null;
  vsShanghai: number | null;
  marketIndexName: string;
  vsMarket: number | null;
  industryName: string | null;
  followBoard: string | null;
  followBoardChangePct: number | null;
  boardLeader: string | null;
  boardLeaderChangePct: number | null;
  resonance: string | null;
  signals: TapeSignal[];
};

export type TapeSignal = {
  key: string;
  severity: number;
  label: string;
};

export type Settings = {
  monitorEnabled: boolean;
  monitorIntervalMinutes: number;
  tradingHoursOnly: boolean;
  dailyReportEnabled: boolean;
  dailyReportTime: string;
  alertChangePct: number;
  sendQuietDigest: boolean;
  openAuctionEnabled: boolean;
  closeAuctionEnabled: boolean;
  llmShareHoldings: boolean;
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
