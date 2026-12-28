import { getMyWorkspaces, getNote, getAiSession } from '@notopia-uit/api-gen';
import { cache } from 'react';

import { getApiUrl } from './api-url';
import { fetchAccessTokenServerSide } from './get-access-token';

export const workspaceName = cache(async (workspaceId: string) => {
  try {
    const { data } = await getMyWorkspaces({
      baseUrl: getApiUrl(),
      auth: await fetchAccessTokenServerSide(),
      throwOnError: true,
    });
    return data.find(({ workspace }) => workspace.id === workspaceId)?.workspace.name;
  } catch (error) {
    console.error('Could not load workspace metadata.', error);
    return undefined;
  }
});

export async function noteName(noteId: string) {
  try {
    const { data } = await getNote({
      baseUrl: getApiUrl(),
      auth: await fetchAccessTokenServerSide(),
      path: { noteId },
      throwOnError: true,
    });
    return data.name;
  } catch (error) {
    console.error('Could not load note metadata.', error);
    return undefined;
  }
}

export async function conversationName(workspaceId: string, sessionId: string) {
  try {
    const { data } = await getAiSession({
      baseUrl: getApiUrl(),
      auth: await fetchAccessTokenServerSide(),
      path: { workspaceId, sessionId },
      throwOnError: true,
    });
    return data.title;
  } catch (error) {
    console.error('Could not load conversation metadata.', error);
    return undefined;
  }
}
