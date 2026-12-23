import { COPY } from "@/lib/copy";
import { pageMeta } from "@/lib/pageMeta";

const { title, description } = COPY.app.status;

// The page itself is a client component, which can't export metadata.
export const metadata = pageMeta({ path: "/status", title, description });

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
