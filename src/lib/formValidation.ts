export const isDigitsOnly = (value: string) => /^\d*$/.test(value);

type IntegerInput = { kind: "empty" | "invalid" } | { kind: "valid"; value: number };

function parseInteger(value: string, minimum: number): IntegerInput {
  const trimmed = value.trim();
  if (!trimmed) return { kind: "empty" };
  if (!isDigitsOnly(trimmed)) return { kind: "invalid" };

  const parsed = Number(trimmed);
  if (!Number.isInteger(parsed) || parsed < minimum) return { kind: "invalid" };
  return { kind: "valid", value: parsed };
}

export const parsePositiveInteger = (value: string) => parseInteger(value, 1);
export const parseNonNegativeInteger = (value: string) => parseInteger(value, 0);

export function filterCodeInput(value: string): string {
  return value.replace(/[^A-Za-z0-9_-]/g, "");
}
