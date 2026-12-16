import { createHook, getWritable } from 'workflow';

export async function foundationWorkflow(id: string) {
  'use workflow';
  using decision = createHook<{ approved: boolean }>({ token: `foundation:${id}` });
  await decision.getConflict();
  await recordFoundation('waiting');
  const result = await decision;
  await recordFoundation(result.approved ? 'approved' : 'denied', true);
  return result;
}

async function recordFoundation(phase: string, close = false) {
  'use step';
  const writer = getWritable<{ phase: string }>().getWriter();
  try {
    await writer.write({ phase });
    if (close) await writer.close();
  } finally {
    writer.releaseLock();
  }
}
