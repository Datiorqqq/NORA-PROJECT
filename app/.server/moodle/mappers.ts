export function dueDateToUTC(duedate: number | null | undefined): string | null {
  if (!duedate) {
    return null;
  }
  return new Date(duedate * 1000).toISOString();
}
