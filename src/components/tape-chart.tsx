"use client";

import type { MinutePoint } from "@/lib/types";

export function TapeChart({
  today,
  yesterday,
}: {
  today: MinutePoint[];
  yesterday: MinutePoint[];
}) {
  if (today.length === 0 && yesterday.length === 0) {
    return <p className="text-sm text-muted-foreground">分时曲线暂时取不到。</p>;
  }
  const prices = [...today, ...yesterday].map((point) => point.price);
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  const span = max - min || 1;
  const width = 640;
  const height = 180;
  const volumeHeight = 56;
  const maxVolume = Math.max(1, ...today.map((point) => point.volume), ...yesterday.map((point) => point.volume));

  return (
    <div className="space-y-2">
      <svg viewBox={`0 0 ${width} ${height + volumeHeight}`} className="h-56 w-full" role="img" aria-label="今日和昨日分时">
        <path d={linePath(yesterday, width, height, min, span)} fill="none" stroke="#94a3b8" strokeWidth="1.5" />
        <path d={linePath(today, width, height, min, span)} fill="none" stroke="#0f766e" strokeWidth="2" />
        {today.map((point, index) => {
          const x = today.length <= 1 ? 0 : (index / (today.length - 1)) * width;
          const bar = (point.volume / maxVolume) * (volumeHeight - 8);
          return (
            <rect
              key={`${point.time}-${index}`}
              x={x}
              y={height + volumeHeight - bar}
              width={Math.max(1, width / Math.max(today.length, 1) - 0.4)}
              height={bar}
              fill="#99f6e4"
            />
          );
        })}
      </svg>
      <div className="flex flex-wrap gap-4 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1"><i className="inline-block h-0.5 w-4 bg-teal-700" />今日价格</span>
        <span className="inline-flex items-center gap-1"><i className="inline-block h-0.5 w-4 bg-slate-400" />昨日价格</span>
        <span>下方柱是今日每分钟成交量</span>
      </div>
    </div>
  );
}

function linePath(points: MinutePoint[], width: number, height: number, min: number, span: number): string {
  if (points.length === 0) return "";
  return points
    .map((point, index) => {
      const x = points.length <= 1 ? 0 : (index / (points.length - 1)) * width;
      const y = height - ((point.price - min) / span) * (height - 8) - 4;
      return `${index === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(" ");
}
