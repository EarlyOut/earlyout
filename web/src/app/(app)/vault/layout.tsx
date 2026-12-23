import { COPY } from "@/lib/copy";
import { pageMeta } from "@/lib/pageMeta";

// The page itself is a client component, which can't export metadata.
export const metadata = pageMeta({ path: "/vault", ...COPY.app.vault.meta });

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
