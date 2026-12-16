// Reads the open issues and merge requests of the projects in agenda.json. Read-only.
async function list({ url, token }, project, kind, filter) {
  const query = new URLSearchParams({ state: 'opened', scope: 'all', per_page: '100', order_by: 'updated_at', ...filter });
  const response = await fetch(`${url}/api/v4/projects/${encodeURIComponent(project)}/${kind}?${query}`, {
    headers: { 'PRIVATE-TOKEN': token },
    redirect: 'error',
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`GitLab ${kind}: ${response.status}`);
  const items = await response.json();
  return { items, total: Number(response.headers.get('x-total') ?? items.length) };
}

// `server` is { url, token }. Returns undefined when GitLab is not set up.
async function readGitlab(settings, server) {
  if (!server.token || !settings?.gebruiker || !settings.projecten?.length) return undefined;
  const user = settings.gebruiker;
  const found = { issues: [], mergeRequests: [], reviews: [], openIssues: 0, openMergeRequests: 0 };
  for (const project of settings.projecten) {
    const [issues, mergeRequests, reviews, allIssues, allMergeRequests] = await Promise.all([
      list(server, project, 'issues', { assignee_username: user }),
      list(server, project, 'merge_requests', { assignee_username: user }),
      list(server, project, 'merge_requests', { reviewer_username: user }),
      list(server, project, 'issues', { per_page: '1' }),
      list(server, project, 'merge_requests', { per_page: '1' }),
    ]);
    found.issues.push(...issues.items);
    found.mergeRequests.push(...mergeRequests.items);
    found.reviews.push(...reviews.items);
    found.openIssues += allIssues.total;
    found.openMergeRequests += allMergeRequests.total;
  }
  return found;
}

module.exports = { readGitlab };
