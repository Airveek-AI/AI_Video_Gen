import { useEffect, useState } from "react";
import { getRole, type TeamRole } from "../_lib/team-templates";

// The signed-in user's team role. Null while loading, signed out, or when the user is not on the team (or the check failed).
export function useTeamRole(userId: string | undefined): { role: TeamRole | null; ready: boolean } {
  const [state, setState] = useState<{ user: string; role: TeamRole | null } | null>(null);
  useEffect(() => {
    if (!userId) return;
    let current = true;
    getRole(userId).then(
      (role) => { if (current) setState({ user: userId, role }); },
      () => { if (current) setState({ user: userId, role: null }); },
    );
    return () => { current = false; };
  }, [userId]);
  const mine = userId && state?.user === userId ? state : null;
  return { role: mine?.role ?? null, ready: !userId || mine !== null };
}
