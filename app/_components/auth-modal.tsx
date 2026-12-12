import { ArrowLeft, ClipboardList, LoaderCircle, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { AuthMode } from "../_lib/email-auth";
import { confirmEmailChallenge, requestEmailChallenge, verificationDigits } from "../_lib/email-challenge";
import { OTP_COOLDOWN_SECONDS, otpCooldowns } from "../_lib/otp-cooldown";
import { applyCodeInput } from "../_lib/verification-code";
import { ModalSurface } from "./dialog";
import { VerificationCode } from "./verification-code";

const action = "inline-flex h-10 items-center justify-center gap-2 rounded-full px-4 text-[13px]/4 font-medium transition-colors";
const primary = `${action} w-full bg-stone-900 text-white enabled:hover:bg-stone-800 disabled:cursor-not-allowed disabled:opacity-40`;
const field = "h-10 w-full rounded-lg border border-transparent bg-surface px-3 text-base leading-4 font-medium outline-none placeholder:text-muted focus:outline-solid focus:outline-2 focus:outline-ink aria-invalid:border-red-600 md:text-[13px]";

function Spinner({ label }: { label: string }) {
  return <span role="status"><span className="sr-only">{label}</span><LoaderCircle size={18} aria-hidden="true" className="motion-safe:animate-spin" /></span>;
}

const blankCode = () => Array<string>(verificationDigits).fill("");

type Step = "start" | "email" | "code";

export function AuthModal({ mode, fixedEmail, onClose, onVerified }: { mode: AuthMode; fixedEmail?: string; onClose: () => void; onVerified: () => void }) {
  const [step, setStep] = useState<Step>(fixedEmail ? "email" : "start");
  const [email, setEmail] = useState(fixedEmail ?? "");
  const [emailValid, setEmailValid] = useState(!!fixedEmail);
  const [digits, setDigits] = useState(blankCode);
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [focusVersion, setFocusVersion] = useState(0);
  const [invalid, setInvalid] = useState(false);
  const [clipboardHint, setClipboardHint] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [resent, setResent] = useState(false);
  const [sendStatus, setSendStatus] = useState(() => otpCooldowns.read(fixedEmail ?? ""));
  const submitLock = useRef(false);
  const id = fixedEmail ? "reauth-dialog" : mode === "signup" ? "signup-dialog" : "login-dialog";
  const titleId = `${id}-title`;
  const emailId = `${id}-email-input`;
  const instructionId = `${id}-code-instructions`;
  const errorId = `${id}-error`;
  const firstAction = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const title = fixedEmail ? "Verify your email" : `${mode === "signup" ? "Sign up" : "Log in"} to create your video`;

  useEffect(() => {
    if (step === "start") firstAction.current?.focus({ preventScroll: true });
    else if (step === "email") input.current?.focus({ preventScroll: true });
  }, [step]);

  const cooldown = sendStatus.remaining;
  const coolingDown = cooldown > 0;
  const sending = sendStatus.pending;
  const trackCooldown = sending || coolingDown;

  useEffect(() => {
    if (step === "start" || !emailValid || !trackCooldown) return;
    function update() {
      const next = otpCooldowns.read(email);
      setSendStatus((previous) =>
        previous.pending === next.pending && previous.remaining === next.remaining ? previous : next,
      );
    }
    const timer = window.setInterval(update, 250);
    return () => window.clearInterval(timer);
  }, [email, emailValid, step, trackCooldown]);

  function move(next: Step) {
    setError("");
    setInvalid(false);
    setClipboardHint("");
    setResent(false);
    setStep(next);
    if (next !== "code") setChallengeId(null);
  }

  async function sendCode(resend = false) {
    const address = email.trim();
    if (submitLock.current || !emailValid) return;
    if (!otpCooldowns.begin(address)) {
      setSendStatus(otpCooldowns.read(address));
      return;
    }
    const startedAt = Date.now();
    submitLock.current = true;
    setPending(true);
    setSendStatus(otpCooldowns.read(address));
    setError("");
    setResent(false);
    let seconds = 0;
    let since = startedAt;
    try {
      const response = await requestEmailChallenge(address, mode);
      if ("error" in response) {
        const result = response.error;
        if (result.retryAfterSeconds !== undefined) {
          seconds = result.retryAfterSeconds;
          since = Date.now();
        } else setError(result.message);
        return;
      }
      seconds = OTP_COOLDOWN_SECONDS;
      setChallengeId(response.challengeId);
      setDigits(blankCode());
      setInvalid(false);
      setClipboardHint("");
      setStep("code");
      setResent(resend);
      if (resend) setFocusVersion((value) => value + 1);
    } catch {
      setError("Couldn’t send a code. Check your connection and try again.");
    } finally {
      otpCooldowns.finish(address, seconds, since);
      setSendStatus(otpCooldowns.read(address));
      submitLock.current = false;
      setPending(false);
    }
  }

  async function verify(code: string) {
    if (submitLock.current || !new RegExp(`^[0-9]{${verificationDigits}}$`).test(code)) return;
    submitLock.current = true;
    setPending(true);
    setError("");
    setResent(false);
    try {
      const result = await confirmEmailChallenge(email.trim(), code, challengeId);
      if (result) {
        setError(result.message);
        setInvalid(result.invalid);
        setFocusVersion((value) => value + 1);
      } else onVerified();
    } catch {
      setError("Couldn’t verify the code. Check your connection and try again.");
    } finally {
      submitLock.current = false;
      setPending(false);
    }
  }

  function changeCode(next: string[]) {
    setDigits(next);
    setInvalid(false);
    setClipboardHint("");
    setError("");
  }

  async function pasteCode() {
    if (submitLock.current) return;
    try {
      const raw = await navigator.clipboard.readText();
      if (submitLock.current) return;
      const result = applyCodeInput(blankCode(), raw, 0);
      if (!result?.digits.every(Boolean)) {
        setClipboardHint(`Copy the ${verificationDigits}-digit code from your email, then try again.`);
      } else {
        changeCode(result.digits);
        void verify(result.digits.join(""));
      }
    } catch {
      setClipboardHint("Clipboard access isn’t available. Paste directly into the code boxes.");
    }
    setFocusVersion((value) => value + 1);
  }

  return (
    <ModalSurface id={id} labelledBy={titleId} onClose={onClose}
      className="max-h-[calc(100dvh-2rem)] w-[min(21rem,calc(100%-2rem))] text-[13px]/4 font-medium shadow-lg motion-safe:animate-[auth-appear_160ms_ease-out]">
      <button id={`${id}-close`} type="button" aria-label="Close" onClick={onClose}
        className="absolute top-2 right-2 grid size-8 place-items-center rounded-sm opacity-70 transition-opacity hover:opacity-100">
        <X size={16} aria-hidden="true" />
      </button>
      {step === "start" ? (
        <div className="px-10 pt-12 pb-6 text-center">
          <h2 id={titleId} className="mb-7 text-2xl leading-[1.1] font-medium">{title}</h2>
          <button id={`${id}-choose-email`} type="button" ref={firstAction}
            className={`${action} w-full bg-surface hover:bg-line`}
            onClick={() => move("email")}>Email Address</button>
          <p className="mx-auto mt-4 max-w-60 text-[11px]/[1.4] font-normal text-muted">Continue with a one-time code sent to your email. No password needed.</p>
        </div>
      ) : (
        <div className={step === "code" ? "min-h-[338px] px-[clamp(16px,7vw,40px)] pt-12 pb-10 text-center" : "px-10 pt-14 pb-12 text-center"}>
          <h2 id={titleId} className={step === "email" ? "sr-only" : "mb-2 text-2xl leading-7 font-medium"}>
            {step === "email" ? title : "Enter code"}
          </h2>
          {step === "email" ? (
            <form id={`${id}-email-form`} key="email" aria-label="Request verification code" className="grid gap-2" onSubmit={(event) => { event.preventDefault(); void sendCode(); }}>
              <label htmlFor={emailId} className="sr-only">Email address</label>
              <input id={emailId} ref={input} className={field} type="email" name="email" autoComplete="email"
                autoCapitalize="none" spellCheck={false} maxLength={254} required readOnly={pending || !!fixedEmail}
                placeholder="Enter your email address…" value={email} aria-invalid={!!error || undefined} aria-describedby={error ? errorId : undefined}
                onChange={(event) => {
                  setEmail(event.currentTarget.value);
                  setSendStatus(otpCooldowns.read(event.currentTarget.value));
                  setEmailValid(event.currentTarget.validity.valid);
                  setError("");
                }} />
              <button id={`${id}-request-code`} type="submit" aria-label="Continue" aria-busy={sending || pending} disabled={!emailValid || pending || sending || coolingDown} className={primary}>
                {sending || pending ? <Spinner label="Requesting a verification code" /> : coolingDown ? `Try again in ${cooldown}s` : "Continue"}
              </button>
            </form>
          ) : (
            <form id={`${id}-verify`} key="code" aria-label="Verify email code" onSubmit={(event) => { event.preventDefault(); void verify(digits.join("")); }}>
              <p id={instructionId} className="mb-5 break-words">Enter the one-time code sent to<br />
                <span className="text-muted">{email.trim()}</span>
              </p>
              <VerificationCode id={`${id}-otp`} digits={digits} pending={pending} invalid={invalid} focusVersion={focusVersion}
                descriptionId={instructionId} errorId={error ? errorId : undefined}
                onChange={changeCode} onComplete={(code) => void verify(code)} />
              <div className="mt-2 flex items-center justify-between gap-1">
                <button id={`${id}-paste-code`} type="button" onClick={() => void pasteCode()} disabled={pending}
                  className={`${action} shrink-0 bg-[#f3f3f3] hover:bg-line disabled:opacity-50`}>
                  <ClipboardList size={16} aria-hidden="true" /> Paste code
                </button>
                <button id={`${id}-resend-code`} type="button" onClick={() => void sendCode(true)} disabled={coolingDown || pending || sending}
                  aria-label="Resend code" className="min-h-10 text-right hover:underline disabled:text-muted disabled:no-underline">
                  {sending ? <Spinner label="Requesting a new code" /> : coolingDown ? `Resend in ${cooldown}s` : "Resend code"}
                </button>
              </div>
              {pending && !sending && <span className="mt-2 inline-flex text-muted"><Spinner label="Verifying code" /></span>}
              {resent && !error && !clipboardHint && <p role="status" className="mt-2 text-muted">A new code was sent.</p>}
              {clipboardHint && <p role="status" className="mt-2 text-muted">{clipboardHint}</p>}
            </form>
          )}
          {error && <p id={errorId} role="alert" className="mt-3 text-red-700">{error}</p>}
          <button id={`${id}-back`} type="button" disabled={pending} onClick={() => { if (fixedEmail && step === "email") onClose(); else move(step === "code" ? "email" : "start"); }}
            className={`${action} mx-auto ${step === "code" ? "mt-5" : "mt-2"} hover:bg-surface disabled:opacity-40`}>
            <ArrowLeft size={16} aria-hidden="true" />Back
          </button>
        </div>
      )}
    </ModalSurface>
  );
}
