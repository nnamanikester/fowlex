"use client";

import { FormAlert } from "@/components/auth";
import { TableSkeleton } from "@/components/kit/skeletons";
import { type AuthError } from "@/lib/auth/client";

export function Loading({ failure }: { failure: AuthError | null }) {
  return failure ? <FormAlert title={failure.message} /> : <TableSkeleton rows={6} columns={4} />;
}

// ---------------------------------------------------------------------------------------------
