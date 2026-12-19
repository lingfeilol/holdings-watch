import type { Holding } from "./types";

export function redactHoldings(text: string, holdings: Holding[]): { text: string; restore: (value: string) => string } {
  const pairs = holdings
    .map((holding, index) => ({
      name: holding.name.trim(),
      code: holding.code.trim(),
      label: `持仓${index + 1}`,
    }))
    .sort((left, right) => right.name.length - left.name.length);

  let next = text;
  for (const pair of pairs) {
    if (pair.name && pair.code) next = next.split(`${pair.name} ${pair.code}`).join(pair.label);
    if (pair.name) next = next.split(pair.name).join(pair.label);
    if (pair.code) next = next.split(pair.code).join(pair.label);
  }

  return {
    text: next,
    restore(value: string) {
      let restored = value;
      for (const pair of pairs) {
        restored = restored.split(pair.label).join(`${pair.name} ${pair.code}`.trim());
      }
      return restored;
    },
  };
}
