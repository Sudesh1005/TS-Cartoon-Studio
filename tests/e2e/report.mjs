/** Prints the checks and returns 1 if any check is exactly false or any browser error was recorded. */
export function report(checks, errors) {
  console.log(JSON.stringify({ checks, errors }, null, 1));
  const failed = Object.entries(checks).filter(([, v]) => v === false).map(([k]) => k);
  if (failed.length) console.log("FAILED CHECKS:", failed.join(", "));
  if (errors.length) console.log("BROWSER ERRORS:", errors.length);
  return failed.length || errors.length ? 1 : 0;
}
