import { COPY } from "@/lib/copy";
import { pageMeta } from "@/lib/pageMeta";

const { title, description } = COPY.app.sell;

// The page itself is a client component, which can't export metadata.
export const metadata = pageMeta({ path: "/sell", title, description });

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
