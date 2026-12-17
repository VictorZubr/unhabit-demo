export function deviceTimezone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}
