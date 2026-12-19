import type { Holding } from "./types";

export const SAMPLE_HOLDINGS: Holding[] = [
  {
    id: "sample-600519",
    source: "sample",
    accountName: "示例账户",
    code: "600519",
    name: "贵州茅台",
    market: "sh",
    shares: 100,
    costPrice: 1480,
  },
  {
    id: "sample-300750",
    source: "sample",
    accountName: "示例账户",
    code: "300750",
    name: "宁德时代",
    market: "sz",
    shares: 200,
    costPrice: 250,
  },
  {
    id: "sample-600036",
    source: "sample",
    accountName: "示例账户",
    code: "600036",
    name: "招商银行",
    market: "sh",
    shares: 1000,
    costPrice: 38,
  },
  {
    id: "sample-510300",
    source: "sample",
    accountName: "示例账户",
    code: "510300",
    name: "沪深300ETF",
    market: "sh",
    shares: 5000,
    costPrice: 4.2,
  },
];
