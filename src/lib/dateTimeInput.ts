export function toLocalDateTimeInput(value?: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

export function dateTimeInputValue(value: string, original?: string | null): string | null {
  if (!value) return null;
  // The input only shows minutes. Keep the original offset and seconds if the displayed value stayed the same.
  if (original && value === toLocalDateTimeInput(original)) return original;
  return new Date(value).toISOString();
}

export function isInvalidPeriod(startAt: string | null, endAt: string | null): boolean {
  return Boolean(startAt && endAt && Date.parse(startAt) >= Date.parse(endAt));
}
