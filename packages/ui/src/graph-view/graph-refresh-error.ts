import { planRestriction } from '../lib/plan-access';

export function isTransientGraphError(error: unknown): boolean {
  if (planRestriction(error)) return false;
  if (typeof error !== 'object' || error === null) return false;

  const status =
    'statusCode' in error ? error.statusCode : 'status' in error ? error.status : undefined;
  if (typeof status === 'number') return status === 408 || status === 429 || status >= 500;
  if ('code' in error) {
    return (
      error.code === 'internal' ||
      error.code === 'internalGenerateId' ||
      error.code === 'billingServiceUnavailable'
    );
  }
  return error instanceof TypeError;
}
