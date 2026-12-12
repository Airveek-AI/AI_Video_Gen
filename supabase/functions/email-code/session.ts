import type { Dependencies, Mode } from "./handler.ts";

type Account = { id: string; blocked: boolean };
type InternalLink = { userId: string; tokenHash: string };
type IssuedSession = { userId: string; access_token: string; refresh_token: string };

type SessionOperations = {
  findAccount(email: string): Promise<Account | null>;
  createVerifiedAccount(email: string): Promise<void>;
  generateExistingAccountLink(email: string): Promise<InternalLink>;
  exchangeLink(tokenHash: string): Promise<IssuedSession>;
};

export function createSessionIssuer(ops: SessionOperations): Dependencies["makeSession"] {
  return async (email: string, mode: Mode) => {
    let account = await ops.findAccount(email);
    if (!account && mode === "signup") {
      await ops.createVerifiedAccount(email);
      account = await ops.findAccount(email);
      if (!account) throw new Error("Account creation failed");
    }
    if (!account || account.blocked) return null;

    const link = await ops.generateExistingAccountLink(email);
    if (!link.tokenHash || link.userId !== account.id) throw new Error("Session handoff failed");
    const session = await ops.exchangeLink(link.tokenHash);
    if (session.userId !== account.id) throw new Error("Session identity mismatch");
    return { access_token: session.access_token, refresh_token: session.refresh_token };
  };
}
