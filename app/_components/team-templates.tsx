import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { TEAM_HEADING_ID, type TeamRole } from "../_lib/team-templates";
import { useAccount } from "./account-provider";
import { TemplateDetail } from "./template-detail";
import { TemplateList } from "./template-list";

const headingId = TEAM_HEADING_ID;

function Shell({ children, active }: { children: React.ReactNode; active: boolean }) {
  return (
    <div id="team-templates" role={active ? "main" : undefined} aria-labelledby={headingId}
      className="mx-auto flex w-full max-w-[968px] shrink-0 flex-col px-4 pt-4 pb-16 md:pt-8 motion-safe:animate-[chat-enter_220ms_ease-out_both]">
      {children}
    </div>
  );
}

function Switch({ userId, role }: { userId: string; role: TeamRole }) {
  const id = useSearchParams().get("id");
  return id ? <TemplateDetail key={id} userId={userId} role={role} id={id} /> : <TemplateList userId={userId} />;
}

// The team's Templates screen. `role` is null when the user is signed out or not on the team.
export function TeamTemplates({ role, roleReady, active }: { role: TeamRole | null; roleReady: boolean; active: boolean }) {
  const { account, ready } = useAccount();
  if (!ready || !roleReady) {
    return <Shell active={active}><h1 id={headingId} className="sr-only">Templates</h1><div role="status" className="h-40 animate-pulse rounded-2xl bg-surface motion-reduce:animate-none"><span className="sr-only">Loading</span></div></Shell>;
  }
  if (!account || !role) {
    return (
      <Shell active={active}>
        <div id="team-templates-closed" className="mx-auto mt-16 flex max-w-sm flex-col items-center gap-3 text-center">
          <h1 id={headingId} className="text-xl font-medium tracking-[-0.02em]">This page is for the Airveek team</h1>
          <p className="text-sm text-muted">If you are on the team, log in with your team email to see the templates.</p>
          <Link id="team-templates-home" href="/" className="inline-flex h-10 items-center justify-center rounded-full bg-white px-4 text-[13px] font-medium whitespace-nowrap hover:bg-line">Back to Airveek</Link>
        </div>
      </Shell>
    );
  }
  return <Shell active={active}><Suspense fallback={<h1 id={headingId} className="sr-only">Templates</h1>}><Switch userId={account.id} role={role} /></Suspense></Shell>;
}
