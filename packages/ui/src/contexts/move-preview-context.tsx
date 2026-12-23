'use client';

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

export interface MovePreviewProposal {
  noteId: string;
  destinationFolderId: string;
}

interface MovePreviewContextValue {
  workspaceId: string;
  proposal: MovePreviewProposal | null;
  showPreview: (proposal: MovePreviewProposal) => void;
  clearPreview: () => void;
}

const MovePreviewContext = createContext<MovePreviewContextValue | null>(null);

export function MovePreviewProvider({
  workspaceId,
  children,
}: {
  workspaceId: string;
  children: ReactNode;
}) {
  const [proposal, setProposal] = useState<MovePreviewProposal | null>(null);
  const showPreview = useCallback((input: MovePreviewProposal) => {
    setProposal({
      noteId: input.noteId,
      destinationFolderId: input.destinationFolderId,
    });
  }, []);
  const clearPreview = useCallback(() => setProposal(null), []);
  const value = useMemo(
    () => ({ workspaceId, proposal, showPreview, clearPreview }),
    [workspaceId, proposal, showPreview, clearPreview]
  );

  return <MovePreviewContext.Provider value={value}>{children}</MovePreviewContext.Provider>;
}

export function useMovePreview() {
  const context = useContext(MovePreviewContext);
  if (!context) throw new Error('Move preview components require a MovePreviewProvider.');
  return context;
}
