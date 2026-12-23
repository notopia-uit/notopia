'use client';

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

export interface MovePreviewProposal {
  noteId: string;
  destinationFolderId: string;
}

interface MovePreviewContextValue {
  workspaceId: string;
  proposal: MovePreviewProposal | null;
  showPreview: (proposal: MovePreviewProposal) => void;
  clearPreview: () => void;
  decision: 'confirmed' | 'declined' | null;
  choosePreview: (decision: 'confirmed' | 'declined') => void;
  waitForDecision: (
    proposal: MovePreviewProposal,
    signal: AbortSignal
  ) => Promise<'confirmed' | 'declined'>;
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
  const [decision, setDecision] = useState<'confirmed' | 'declined' | null>(null);
  const pending = useRef<{
    resolve(choice: 'confirmed' | 'declined'): void;
    reject(error: unknown): void;
  } | null>(null);
  const showPreview = useCallback((input: MovePreviewProposal) => {
    if (pending.current) throw new Error('A move preview is already waiting for a decision.');
    setDecision(null);
    setProposal({
      noteId: input.noteId,
      destinationFolderId: input.destinationFolderId,
    });
  }, []);
  const clearPreview = useCallback(() => {
    pending.current?.reject(new Error('The move preview was dismissed.'));
    pending.current = null;
    setProposal(null);
    setDecision(null);
  }, []);
  const choosePreview = useCallback((choice: 'confirmed' | 'declined') => {
    setDecision((current) => current ?? choice);
    pending.current?.resolve(choice);
  }, []);
  const waitForDecision = useCallback(
    async (input: MovePreviewProposal, signal: AbortSignal) => {
      signal.throwIfAborted();
      showPreview(input);
      const aborted = () => {
        pending.current?.reject(signal.reason);
        pending.current = null;
      };
      try {
        return await new Promise<'confirmed' | 'declined'>((resolve, reject) => {
          pending.current = { resolve, reject };
          signal.addEventListener('abort', aborted, { once: true });
          if (signal.aborted) aborted();
        });
      } finally {
        signal.removeEventListener('abort', aborted);
      }
    },
    [showPreview]
  );
  const value = useMemo(
    () => ({
      workspaceId,
      proposal,
      showPreview,
      clearPreview,
      decision,
      choosePreview,
      waitForDecision,
    }),
    [workspaceId, proposal, showPreview, clearPreview, decision, choosePreview, waitForDecision]
  );

  return <MovePreviewContext.Provider value={value}>{children}</MovePreviewContext.Provider>;
}

export function useMovePreview() {
  const context = useContext(MovePreviewContext);
  if (!context) throw new Error('Move preview components require a MovePreviewProvider.');
  return context;
}

export function useOptionalMovePreview() {
  return useContext(MovePreviewContext);
}
