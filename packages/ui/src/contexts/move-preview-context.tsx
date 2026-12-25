'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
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
  clearPreview: (expected?: MovePreviewProposal) => void;
  decision: 'confirmed' | 'declined' | null;
  choosePreview: (decision: 'confirmed' | 'declined', expected: MovePreviewProposal) => void;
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
  const active = useRef<{
    input: MovePreviewProposal;
    proposal: MovePreviewProposal;
    decided: boolean;
  } | null>(null);
  const pending = useRef<{
    resolve(choice: 'confirmed' | 'declined'): void;
    reject(error: unknown): void;
  } | null>(null);
  const showPreview = useCallback((input: MovePreviewProposal) => {
    if (pending.current) throw new Error('A move preview is already waiting for a decision.');
    const proposal = { noteId: input.noteId, destinationFolderId: input.destinationFolderId };
    active.current = { input, proposal, decided: false };
    setDecision(null);
    setProposal(proposal);
  }, []);
  const clearPreview = useCallback((expected?: MovePreviewProposal) => {
    if (expected && active.current?.input !== expected && active.current?.proposal !== expected)
      return;
    pending.current?.reject(new Error('The move preview was dismissed.'));
    pending.current = null;
    active.current = null;
    setProposal(null);
    setDecision(null);
  }, []);
  const choosePreview = useCallback(
    (choice: 'confirmed' | 'declined', expected: MovePreviewProposal) => {
      if (active.current?.proposal !== expected || active.current.decided) return;
      active.current.decided = true;
      setDecision(choice);
      pending.current?.resolve(choice);
    },
    []
  );
  const waitForDecision = useCallback(
    async (input: MovePreviewProposal, signal: AbortSignal) => {
      signal.throwIfAborted();
      showPreview(input);
      const aborted = () => {
        clearPreview(input);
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
    [showPreview, clearPreview]
  );
  useEffect(
    () => () => {
      pending.current?.reject(new Error('The workspace move preview was closed.'));
      pending.current = null;
      active.current = null;
    },
    []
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
