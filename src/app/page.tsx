import { Suspense } from "react";
import { Dashboard } from "@/components/dashboard";

export default function HomePage() {
  return (
    <Suspense fallback={<p className="px-6 py-10 text-sm text-muted-foreground">正在打开持仓页…</p>}>
      <Dashboard />
    </Suspense>
  );
}
