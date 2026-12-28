import { assistantId } from '@lib/assistant-route';
import { notFound } from 'next/navigation';

export default async function AssistantSessionPage({
  params,
}: {
  params: Promise<{ sessionId: string }>;
}) {
  const { sessionId } = await params;
  if (!assistantId.test(sessionId)) notFound();
  // The persistent layout loads authorized history directly from the AI service.
  return null;
}
import { conversationName } from '@lib/page-metadata';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ workspaceId: string; sessionId: string }>;
}) {
  const { workspaceId, sessionId } = await params;
  return { title: (await conversationName(workspaceId, sessionId)) || 'Workspace assistant' };
}
