import type { BillingEntitlements } from '@notopia-uit/api-gen';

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

export type PlanInfoArea = 'members' | 'note-graph' | 'history' | 'trash' | 'auto-commit';

export function planInfo(entitlements: BillingEntitlements, area: PlanInfoArea): string | null {
  const { limits, features } = entitlements;
  const days = (value: bigint | undefined, label: string) =>
    value === undefined
      ? null
      : value === -1n
        ? `Your workspace plan has unlimited ${label} retention.`
        : `Your workspace plan retains ${label} for ${value} days.`;
  switch (area) {
    case 'members':
      return limits.members === undefined
        ? null
        : limits.members === -1n
          ? 'Your workspace plan allows unlimited members.'
          : `Your workspace plan allows up to ${limits.members} members. Removing members or changing roles is still allowed when over the limit.`;
    case 'note-graph':
      return limits.note_graph_max_depth === undefined
        ? null
        : limits.note_graph_max_depth === -1n
          ? 'Your workspace plan has no note-graph depth limit.'
          : `Your workspace plan loads note connections up to ${limits.note_graph_max_depth} ${limits.note_graph_max_depth === 1n ? 'level' : 'levels'} deep. Display settings cannot load connections beyond this limit.`;
    case 'history':
      return (
        days(limits.revision_history_days, 'version history')?.concat(
          ' The latest version is kept. Upgrading cannot restore versions already removed.'
        ) ?? null
      );
    case 'trash':
      if (limits.trash_retention_days === -1n) return days(limits.trash_retention_days, 'trash');
      return (
        days(limits.trash_retention_days, 'trash')?.concat(
          ' Automatic cleanup never removes items trashed less than 24 hours ago. Older items are permanently removed; upgrading cannot restore items already removed.'
        ) ?? null
      );
    case 'auto-commit':
      if (features.auto_commit === false)
        return 'Automatic commits are not included in your workspace plan. Your live edits still sync; use Commit changes to create a searchable version.';
      if (features.auto_commit !== true) return null;
      return `Automatic commits are enabled${limits.auto_commit_min_interval_seconds !== undefined ? `, at least ${limits.auto_commit_min_interval_seconds} seconds apart` : ''}. Manual Commit changes remains available.`;
  }
}
