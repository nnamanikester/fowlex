"use client";

import * as React from "react";

type Crumbs = { child: string | null; setChild: (label: string | null) => void };

export const CrumbContext = React.createContext<Crumbs>({ child: null, setChild: () => undefined });

/** The deeper page's name in the console's breadcrumb (Businesses › Harbour Birds), while it's shown. */
export function useCrumb(label: string | null | undefined) {
  const { setChild } = React.useContext(CrumbContext);
  React.useEffect(() => {
    setChild(label || null);
    return () => setChild(null);
  }, [label, setChild]);
}

/** Names the deeper page in the breadcrumb, from a server page: `<Crumb label={business.name} />`. */
export function Crumb({ label }: { label: string }) {
  useCrumb(label);
  return null;
}
