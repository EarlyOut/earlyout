import { COPY } from "@/lib/copy";
import { pageMeta } from "@/lib/pageMeta";

const { title, description } = COPY.app.sales;

// The page itself is a client component, which can't export metadata.
export const metadata = pageMeta({ path: "/sales", title, description, index: false });

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
