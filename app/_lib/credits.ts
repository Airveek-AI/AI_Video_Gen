import { getEmailAuth } from "./email-auth";

export async function readCreditBalance(userId: string, signal: AbortSignal): Promise<number> {
  const client = getEmailAuth();
  if (!client) throw new Error("Credit balance is unavailable.");

  const { data, error } = await client.rpc("airveek_credit_balance", { p_expected_user: userId }).abortSignal(signal);
  if (error || typeof data !== "number" || !Number.isSafeInteger(data)) {
    throw new Error("Couldn’t load your credit balance.");
  }
  return data;
}
