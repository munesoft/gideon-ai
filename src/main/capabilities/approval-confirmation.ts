export function approvalConfirmationMatches(expected: string | undefined, actual: string | undefined): boolean {
  return expected === undefined || actual === expected;
}
