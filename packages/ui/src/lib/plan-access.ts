export function planRestriction(error: unknown): { title: string; message: string } | null {
  if (typeof error !== 'object' || error === null || !('code' in error)) return null;
  if (error.code !== 'featureNotInPlan' && error.code !== 'planLimitExceeded') return null;
  const details =
    'details' in error && typeof error.details === 'object' && error.details !== null
      ? error.details
      : {};
  const key = 'key' in details ? details.key : undefined;
  const requiredPlan =
    'requiredPlan' in details && typeof details.requiredPlan === 'string'
      ? details.requiredPlan
      : undefined;
  const labels: Record<string, string> = {
    workspace_graph: 'Workspace graph',
    members: 'Workspace members',
    published_notes: 'Published notes',
    ai_credits_monthly: 'AI credits',
    auto_commit: 'Automatic commits',
  };
  const label = typeof key === 'string' ? (labels[key] ?? 'This feature') : 'This feature';
  const max = 'max' in details ? details.max : undefined;
  const current = 'current' in details ? details.current : undefined;
  const count = (value: unknown) =>
    (typeof value === 'number' && Number.isFinite(value)) || typeof value === 'bigint'
      ? String(value)
      : undefined;
  const limit = count(max);
  const used = count(current);
  return {
    title:
      error.code === 'featureNotInPlan' ? `${label} is not in your plan` : `${label} limit reached`,
    message: [
      limit !== undefined
        ? `Your workspace plan allows ${limit}.${used !== undefined ? ` Requested: ${used}.` : ''}`
        : 'Your current workspace plan does not include this feature.',
      requiredPlan
        ? `Available with ${requiredPlan.charAt(0).toUpperCase() + requiredPlan.slice(1)} or a qualifying plan.`
        : 'Compare workspace plans for more access.',
    ].join(' '),
  };
}
