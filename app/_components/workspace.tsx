"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { PROFILE_PATH } from "../_lib/profile";
import { Editor } from "./editor";
import { AccountProvider } from "./account-provider";

export function Workspace({ brand, children }: { brand: ReactNode; children: ReactNode }) {
  const settings = usePathname().replace(/\/$/, "") === PROFILE_PATH;
  return (
    <AccountProvider>
      <div inert={settings}><Editor brand={brand} active={!settings} /></div>
      {children}
    </AccountProvider>
  );
}
