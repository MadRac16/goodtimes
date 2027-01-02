// Hourly trigger: presses GitHub's "Run workflow" for the collector. GitHub drops many scheduled runs,
// but not button-pressed (workflow_dispatch) ones. Secret GITHUB_TOKEN: fine-grained, this repo only, Actions: write.
export const DISPATCH_URL = "https://api.github.com/repos/MadRac16/goodtimes/actions/workflows/collect.yml/dispatches";

export async function dispatch(env, fetchFn = fetch) {
  if (!env.GITHUB_TOKEN) throw new Error("GITHUB_TOKEN secret is not set");
  const res = await fetchFn(DISPATCH_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.GITHUB_TOKEN}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "GoodTimesBot/1.0 (+https://goodtimes-9sm.pages.dev/about)",
    },
    body: JSON.stringify({ ref: "main" }),
  });
  if (res.status !== 204) throw new Error(`GitHub answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
}

export default {
  async scheduled(_controller, env) {
    await dispatch(env);
  },
};
