import type { ReactNode } from "react";
import { Workspace } from "../_components/workspace";
import { Wordmark } from "../_components/wordmark";

export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  return <Workspace brand={<Wordmark />}>{children}</Workspace>;
}
