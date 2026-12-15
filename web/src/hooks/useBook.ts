"use client";

import { useQuery } from "@tanstack/react-query";
import { mockEmpty } from "@/lib/demo";
import type { BookClaim } from "@/lib/book";

export type Book = { claims: BookClaim[] };

async function fetchBook(): Promise<Book> {
  const res = await fetch("/api/book");
  const body = await res.json();
  if (!res.ok) throw new Error(body.error ?? "Could not read the book");
  return mockEmpty() ? { ...body, claims: [] } : body;
}

/// Claims the Vault holds, read from Arc through /api/book.
export function useBook() {
  return useQuery({ queryKey: ["book", mockEmpty()], queryFn: fetchBook, refetchInterval: 10_000 });
}
