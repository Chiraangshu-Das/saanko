"use client";

import { ViewTransition } from "react";

type Props = {
  children: React.ReactNode;
  name?: string;
  default?: "auto" | "none";
};

/**
 * Keep React's ViewTransition import isolated from ordinary React hooks.
 * Vinext's dev canary shim can otherwise rewrite the whole React import in a
 * module and omit exports such as useEffect from its virtual module.
 */
export default function ProductViewTransition({
  children,
  name,
  default: defaultMode = "auto",
}: Props) {
  return (
    <ViewTransition name={name} default={defaultMode}>
      {children}
    </ViewTransition>
  );
}
