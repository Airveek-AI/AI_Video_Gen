/** Accept a code or a partial numeric entry, preserving leading zeroes. */
export function applyCodeInput(current: readonly string[], raw: string, index: number) {
  const digits = [...current];
  if (raw === "") {
    digits[index] = "";
    return { digits, focus: index };
  }
  const input = raw.replace(/[\s-]/g, "");
  if (!/^[0-9]+$/.test(input) || input.length > digits.length) return null;
  const start = input.length === digits.length ? 0 : index;
  if (start + input.length > digits.length) return null;
  for (const [offset, digit] of Array.from(input).entries()) digits[start + offset] = digit;
  return { digits, focus: Math.min(start + input.length, digits.length - 1) };
}
