type BoardQuote = {
  code: string;
  name: string;
  changePct: number;
  leaderSymbol: string | null;
  leaderName: string | null;
  leaderChangePct: number | null;
};

type Membership = {
  industryName: string | null;
  names: string[];
};

export type SectorView = {
  industryName: string | null;
  followBoard: string | null;
  followBoardChangePct: number | null;
  boardLeader: string | null;
  boardLeaderChangePct: number | null;
  resonance: string | null;
};

const SINA_HEADERS = { Referer: "https://finance.sina.com.cn/", "User-Agent": "Mozilla/5.0" };
const NOISE = /沪股通|深股通|融资融券|MSCI|富时|标准普尔|证金|基金|社保|券商金股|昨日|趋势股|风格|大盘股|权重股|行业龙头|热股|百元股|茅指数|上证|央视|机构重仓|HS300|创业板综|科创板/;

const cache = globalThis as unknown as {
  sectorBoards?: { at: number; boards: BoardQuote[] };
  sectorMembers?: Map<string, { date: string; value: Membership }>;
};

export async function analyzeSectors(
  items: { symbol: string; code: string; changePct: number; vsShanghai: number | null; shanghaiChangePct: number | null }[],
  tradeDate: string,
): Promise<Map<string, SectorView>> {
  const boards = await loadBoards();
  const result = new Map<string, SectorView>();
  await mapPool(items, 3, async (item) => {
    const membership = await loadMembership(item.code, tradeDate);
    const matched = membership.names
      .map((name) => matchBoard(name, boards))
      .filter((board): board is BoardQuote => board !== null);
    const unique = [...new Map(matched.map((board) => [board.code, board])).values()];
    const follow = pickFollow(item.changePct, unique);
    result.set(item.symbol, {
      industryName: membership.industryName,
      followBoard: follow?.name ?? null,
      followBoardChangePct: follow?.changePct ?? null,
      boardLeader: follow?.leaderName ?? null,
      boardLeaderChangePct: follow?.leaderChangePct ?? null,
      resonance: describeResonance(item.changePct, item.shanghaiChangePct, follow),
    });
  });
  return result;
}

function describeResonance(stockPct: number, shanghaiPct: number | null, board: BoardQuote | null): string {
  const market = shanghaiPct === null ? "上证暂缺" : relate("上证", stockPct, shanghaiPct);
  if (!board) return `${market}。跟随板块暂缺。`;
  const sector = relate(board.name, stockPct, board.changePct);
  const leader =
    board.leaderName && board.leaderChangePct !== null
      ? relate(`龙头${board.leaderName}`, stockPct, board.leaderChangePct)
      : "板块龙头暂缺";
  return `${market}。${sector}。${leader}。`;
}

function relate(label: string, stockPct: number, otherPct: number): string {
  const gap = Math.abs(stockPct - otherPct);
  const sameSide = stockPct === 0 || otherPct === 0 || Math.sign(stockPct) === Math.sign(otherPct);
  if (sameSide && gap <= 1.2) return `与${label}共振`;
  if (!sameSide && Math.abs(stockPct) >= 0.3 && Math.abs(otherPct) >= 0.3) return `与${label}背离`;
  return `与${label}分化`;
}

function pickFollow(stockPct: number, boards: BoardQuote[]): BoardQuote | null {
  if (boards.length === 0) return null;
  return [...boards].sort((a, b) => Math.abs(a.changePct - stockPct) - Math.abs(b.changePct - stockPct))[0] ?? null;
}

function matchBoard(name: string, boards: BoardQuote[]): BoardQuote | null {
  const target = normalize(name);
  if (target.length < 2) return null;
  const exact = boards.find((board) => normalize(board.name) === target);
  if (exact) return exact;
  const partial = boards
    .filter((board) => {
      const current = normalize(board.name);
      return current.length >= 2 && (current.includes(target) || target.includes(current));
    })
    .sort((a, b) => normalize(a.name).length - normalize(b.name).length);
  return partial[0] ?? null;
}

function normalize(name: string): string {
  return name.replace(/[ⅠⅡⅢIVX0-9]/g, "").replace(/行业|概念|板块|指数/g, "").trim();
}

async function loadMembership(code: string, tradeDate: string): Promise<Membership> {
  if (!/^\d{6}$/.test(code)) return { industryName: null, names: [] };
  cache.sectorMembers ??= new Map();
  const hit = cache.sectorMembers.get(code);
  if (hit && hit.date === tradeDate) return hit.value;
  const url =
    "https://datacenter.eastmoney.com/securities/api/data/v1/get?reportName=RPT_F10_CORETHEME_BOARDTYPE" +
    `&columns=BOARD_NAME,BOARD_TYPE,BOARD_LEVEL,SELECTED_BOARD_REASON&filter=(SECURITY_CODE%3D%22${code}%22)&pageSize=50`;
  const data = await getJson(url, {
    Referer: "https://emweb.securities.eastmoney.com/",
    "User-Agent": "Mozilla/5.0",
  });
  const rows = (((data as { result?: { data?: Record<string, unknown>[] } })?.result?.data ?? []) as Record<string, unknown>[]);
  const names: string[] = [];
  const industries = rows.filter((row) => String(row.BOARD_TYPE ?? "") === "行业");
  const preferred =
    industries.find((row) => String(row.BOARD_LEVEL ?? "") === "2") ??
    industries.find((row) => String(row.BOARD_LEVEL ?? "") === "1") ??
    industries[0];
  const industryName = preferred ? String(preferred.BOARD_NAME ?? "").trim() || null : null;
  for (const row of rows) {
    const name = String(row.BOARD_NAME ?? "").trim();
    if (!name || NOISE.test(name)) continue;
    if (String(row.BOARD_TYPE ?? "") === "行业" || row.SELECTED_BOARD_REASON) names.push(name);
  }
  const value = { industryName, names: [...new Set(names)] };
  cache.sectorMembers.set(code, { date: tradeDate, value });
  return value;
}

async function loadBoards(): Promise<BoardQuote[]> {
  if (cache.sectorBoards && Date.now() - cache.sectorBoards.at < 60_000) return cache.sectorBoards.boards;
  const [industry, concept] = await Promise.all([fetchBoardList(0), fetchBoardList(1)]);
  const boards = [...industry, ...concept];
  if (boards.length > 0) cache.sectorBoards = { at: Date.now(), boards };
  return boards;
}

async function fetchBoardList(fenlei: 0 | 1): Promise<BoardQuote[]> {
  const data = await getJson(
    `https://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/MoneyFlow.ssl_bkzj_bk?page=1&num=500&sort=name&asc=1&fenlei=${fenlei}`,
    SINA_HEADERS,
  );
  if (!Array.isArray(data)) return [];
  return data
    .map((row) => {
      if (!row || typeof row !== "object") return null;
      const record = row as Record<string, unknown>;
      const change = Number(record.avg_changeratio);
      const leaderChange = Number(record.ts_changeratio);
      const name = String(record.name ?? "").trim();
      const code = String(record.category ?? "").trim();
      if (!name || !code || !Number.isFinite(change)) return null;
      return {
        code,
        name,
        changePct: change * 100,
        leaderSymbol: record.ts_symbol ? String(record.ts_symbol) : null,
        leaderName: record.ts_name ? String(record.ts_name) : null,
        leaderChangePct: Number.isFinite(leaderChange) ? leaderChange * 100 : null,
      };
    })
    .filter((row): row is BoardQuote => row !== null);
}

async function getJson(url: string, headers: Record<string, string>): Promise<unknown> {
  try {
    const response = await fetch(url, { headers, cache: "no-store", signal: AbortSignal.timeout(10000) });
    if (!response.ok) return null;
    return JSON.parse(await response.text());
  } catch {
    return null;
  }
}

async function mapPool<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let index = 0;
  async function worker() {
    while (index < items.length) {
      const current = index;
      index += 1;
      await fn(items[current]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
}
