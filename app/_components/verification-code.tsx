import { useEffect, useRef, type ClipboardEvent, type KeyboardEvent } from "react";
import { applyCodeInput } from "../_lib/verification-code";

type VerificationCodeProps = {
  id: string;
  digits: readonly string[];
  focusVersion: number;
  pending: boolean;
  invalid: boolean;
  descriptionId: string;
  errorId?: string;
  onChange: (digits: string[]) => void;
  onComplete: (code: string) => void;
};

export function VerificationCode({
  id, digits, focusVersion, pending, invalid, descriptionId, errorId, onChange, onComplete,
}: VerificationCodeProps) {
  const inputs = useRef<(HTMLInputElement | null)[]>([]);

  useEffect(() => { inputs.current[0]?.focus({ preventScroll: true }); }, [focusVersion]);

  function focus(index: number) {
    inputs.current[index]?.focus({ preventScroll: true });
  }

  function enter(raw: string, index: number) {
    const result = applyCodeInput(digits, raw, index);
    if (!result) return;
    onChange(result.digits);
    focus(result.focus);
    if (result.digits.every(Boolean)) onComplete(result.digits.join(""));
  }

  function paste(event: ClipboardEvent<HTMLInputElement>, index: number) {
    event.preventDefault();
    const text = event.clipboardData.getData("text");
    if (!pending && text) enter(text, index);
  }

  function keyDown(event: KeyboardEvent<HTMLInputElement>, index: number) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || pending) return;
    const previous = Math.max(index - 1, 0);
    if (event.key === "Backspace" || event.key === "Delete") {
      event.preventDefault();
      const target = event.key === "Backspace" && !digits[index] ? previous : index;
      enter("", target);
      focus(target);
    } else if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
      event.preventDefault();
      focus(event.key === "Home" ? 0 : event.key === "End" ? digits.length - 1 :
        event.key === "ArrowLeft" ? previous : Math.min(index + 1, digits.length - 1));
    }
  }

  return (
    <div id={id} role="group" aria-label="Verification code"
      aria-describedby={errorId ? `${descriptionId} ${errorId}` : descriptionId}
      className="mx-auto flex w-full justify-center gap-1">
      {digits.map((digit, index) => (
        <input id={`${id}-digit-${index + 1}`} key={index} ref={(element) => { inputs.current[index] = element; }}
          aria-label={`Digit ${index + 1} of ${digits.length}`} aria-invalid={invalid || undefined}
          type="text" inputMode="numeric" autoComplete={index === 0 ? "one-time-code" : "off"}
          spellCheck={false} value={digit} readOnly={pending}
          onFocus={(event) => event.currentTarget.select()}
          onChange={(event) => { if (!pending) enter(event.currentTarget.value, index); }}
          onPaste={(event) => paste(event, index)}
          onKeyDown={(event) => keyDown(event, index)}
          className="h-12 w-full max-w-12 min-w-0 rounded-lg border-2 border-transparent bg-[#f3f3f3] px-0 text-center text-base font-medium caret-muted outline-none focus:border-[#4a4a4a] aria-invalid:border-red-600"
        />
      ))}
    </div>
  );
}
