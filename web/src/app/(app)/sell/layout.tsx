import { COPY } from "@/lib/copy";
import { pageMeta } from "@/lib/pageMeta";

// The page itself is a client component, which can't export metadata.
export const metadata = pageMeta({ path: "/sell", ...COPY.app.sell.meta });

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
