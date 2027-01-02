'use client';

import { createReactInlineContentSpec } from '@blocknote/react';
import {
  HocuspocusProviderWebsocketComponent,
  HocuspocusRoom,
  useHocuspocusProvider,
} from '@hocuspocus/provider-react';
import { useGetNoteQuery } from '@notopia-uit/api-gen';
import { ReferenceConfig, ReferenceInlineContentSpec } from '@notopia-uit/lib/block-note';
import { EditorCore } from '@notopia-uit/ui/components/editor-core';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from '@notopia-uit/ui/components/shadcn/dialog';
import { Spinner } from '@notopia-uit/ui/components/shadcn/spinner';
import { getAuthClient } from '@notopia-uit/ui/lib/auth-client';
import { fetchAccessTokenClientSide } from '@notopia-uit/ui/lib/get-access-token-client-side';
import { getDeterministicColor } from '@notopia-uit/ui/lib/utils/color';
import { useMemo, useState } from 'react';

function ReferencePreview({ noteId }: { noteId: string }) {
  const { websocketProvider } = useHocuspocusProvider().configuration;
  const { data: sessionData } = getAuthClient().useSession();
  const [synced, setSynced] = useState(false);
  const [error, setError] = useState<string>();

  const sessionUser = useMemo(
    () => ({
      name: sessionData?.user?.name ?? 'Anonymous',
      color: getDeterministicColor(sessionData?.user?.id ?? 'anonymous'),
      avatar: sessionData?.user?.image ?? 'https://placehold.net/default.svg',
    }),
    [sessionData?.user?.name, sessionData?.user?.id, sessionData?.user?.image]
  );

  return (
    <HocuspocusProviderWebsocketComponent url={websocketProvider.url}>
      <HocuspocusRoom
        name={noteId}
        token={fetchAccessTokenClientSide}
        onAuthenticationFailed={() => setError('Could not access the referenced note.')}
        onClose={() => setError('Lost connection to the referenced note.')}
        onSynced={() => {
          setSynced(true);
          setError(undefined);
        }}
      >
        {error ? (
          <p role="alert" className="text-muted-foreground p-6">
            {error}
          </p>
        ) : synced ? (
          <EditorCore sessionUser={sessionUser} noteId={noteId} isViewer />
        ) : (
          <div className="flex min-h-75 items-center justify-center">
            <Spinner aria-label="Loading referenced note" />
          </div>
        )}
      </HocuspocusRoom>
    </HocuspocusProviderWebsocketComponent>
  );
}

function ReferenceLink({ noteId }: { noteId: string }) {
  const {
    data: note,
    isPending,
    isError,
  } = useGetNoteQuery({
    path: { noteId },
  });
  const [showPreview, setShowPreview] = useState(false);

  const displayName = isPending
    ? 'Loading note'
    : isError
      ? 'Unknown Note'
      : note?.name || 'Untitled Note';

  return (
    <Dialog open={showPreview} onOpenChange={setShowPreview}>
      <DialogTrigger asChild>
        <button
          type="button"
          className="notopia-reference bg-primary/10 text-primary hover:bg-primary/20 cursor-pointer rounded-sm px-1"
          data-notopia-ref={noteId}
        >
          @{displayName}
        </button>
      </DialogTrigger>
      <DialogContent
        aria-describedby={undefined}
        className="flex max-h-[80vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-4xl"
      >
        <DialogTitle className="sr-only">{displayName}</DialogTitle>
        <div className="min-h-75 flex-1 overflow-auto">
          {showPreview && <ReferencePreview key={noteId} noteId={noteId} />}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function createBlockNoteReferenceSpec(): ReferenceInlineContentSpec {
  return createReactInlineContentSpec(ReferenceConfig, {
    render: (props) => <ReferenceLink noteId={props.inlineContent.props.noteId} />,
    toExternalHTML: (props) => {
      const id = props.inlineContent.props.noteId;
      return (
        <a href={`@${id}`} data-notopia-ref={id}>
          @{props.inlineContent.props.noteId}
        </a>
      );
    },

    parse: (element) => {
      const noteId = element.getAttribute('data-notopia-ref');
      if (!noteId) {
        return undefined;
      } else {
        return {
          noteId,
        };
      }
    },
  });
}
