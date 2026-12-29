// Supabase reports a request that never got a response (dropped or reset
// connection) as status 0. Retry those once. Only use this for reads: a write
// may have gone through even though the response was lost.
export async function retryReadOnce(runQuery) {
  const first = await runQuery();
  if (!first.error || first.status !== 0) return first;
  return runQuery();
}

// "TypeError: fetch failed" hides the reason; Supabase puts it in details.
export function describeReadError(error) {
  const cause = String(error?.details || "").match(/Caused by: (.*)/)?.[1];
  return cause ? `${error.message} (${cause})` : error?.message;
}
