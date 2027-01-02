'use client';

import {
  NoteWorkspaceTreeFolder,
  NoteWorkspaceTreeNote,
  getNoteOptions,
  getWorkspaceTreeOptions,
  showTrashOptions,
  useChangeFolderIconMutation,
  useChangeNoteIconMutation,
  useCreateFolderMutation,
  useCreateNoteMutation,
  useMoveWorkspaceItemsMutation,
  useTrashWorkspaceItemsMutation,
} from '@notopia-uit/api-gen';
import { useRenameFolderMutation, useRenameNoteMutation } from '@notopia-uit/api-gen';
import { Button } from '@notopia-uit/ui/components/shadcn/button';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@notopia-uit/ui/components/shadcn/context-menu';
import { Input } from '@notopia-uit/ui/components/shadcn/input';
import { Popover, PopoverContent, PopoverTrigger } from '@notopia-uit/ui/components/shadcn/popover';
import { Spinner } from '@notopia-uit/ui/components/shadcn/spinner';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@notopia-uit/ui/components/shadcn/tooltip';
import { useWorkspaceEvents } from '@notopia-uit/ui/contexts/workspace-events-context';
import { QueryErrorFallback } from '@notopia-uit/ui/hooks/query-error-fallback';
import { useAlert } from '@notopia-uit/ui/hooks/use-alert';
import { useQueryErrorHandler } from '@notopia-uit/ui/hooks/use-query-error-handler';
import { cn } from '@notopia-uit/ui/lib/shadcn/utils';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  ChevronRight,
  CircleMinus,
  CirclePlus,
  FilePlus,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  Palette,
  Pencil,
  Trash2,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ControlledTreeEnvironment,
  DraggingPosition,
  Tree,
  type TreeItem,
  type TreeItemIndex,
  type TreeRef,
  type TreeViewState,
} from 'react-complex-tree';

import { useMovePreview } from '../contexts/move-preview-context';
import { useMovePreviewDetails } from '../hooks/use-move-preview-details';
import { getTreeRowIndentation } from '../lib/tree-row-indentation';
import { IconPicker } from './icon-picker';
import { MovePreview } from './move-preview';
type TreeData = Record<TreeItemIndex, TreeItem<string> & { icon: string | null }>;

const MOVE_PREVIEW_ITEM_ID = '__move-preview__';

const isMovePreviewItem = (index: TreeItemIndex) => index === MOVE_PREVIEW_ITEM_ID;

const mapDtoTreeData = (rootFolder: NoteWorkspaceTreeFolder) => {
  const tree: TreeData = {};

  const traverse = (node: NoteWorkspaceTreeFolder | NoteWorkspaceTreeNote, isFolder: boolean) => {
    const { id, name, icon } = node;

    const treeItem: TreeData[TreeItemIndex] = {
      index: id,
      data: name,
      icon,
      isFolder: isFolder,
    };

    if (isFolder) {
      const folderNode = node as NoteWorkspaceTreeFolder;

      const childrenIds: TreeItemIndex[] = [
        ...(folderNode.children || []).map((f) => f.id),
        ...(folderNode.notes || []).map((n) => n.id),
      ];

      if (childrenIds.length > 0) {
        treeItem.children = childrenIds;
      }

      folderNode.children?.forEach((childFolder) => traverse(childFolder, true));

      folderNode.notes?.forEach((note) => traverse(note, false));
    }

    tree[id] = treeItem;
  };

  traverse(rootFolder, true);

  return {
    treeData: tree,
    rootId: rootFolder.id,
  };
};

type DisposableType = {
  dispose: () => void;
};

type EventEmitterOptionsType<T> = {
  logger?: (log: string, payload?: T) => void;
};

type EventHandlerType<T> = ((payload: T) => Promise<void> | void) | null | undefined;

type TreeDataProviderType<T> = {
  getTreeItem: (itemId: TreeItemIndex) => Promise<TreeItem<T>>;
  getTreeItems?: (itemIds: TreeItemIndex[]) => Promise<TreeItem<T>[]>;
  onRenameItem?: (item: TreeItem<T>, name: string) => Promise<void>;
  onDidChangeTreeData?: (listener: (changedItemIds: TreeItemIndex[]) => void) => DisposableType;
  onChangeItemChildren?: (itemId: TreeItemIndex, newChildren: TreeItemIndex[]) => Promise<void>;
};

class EventEmitter<EventPayload> {
  private handlerCount = 0;

  private handlers: Array<EventHandlerType<EventPayload>> = [];

  private options?: EventEmitterOptionsType<EventPayload>;

  constructor(options?: EventEmitterOptionsType<EventPayload>) {
    this.options = options;
  }

  public get numberOfHandlers() {
    return this.handlers.filter((h) => !!h).length;
  }

  public async emit(payload: EventPayload): Promise<void> {
    const promises: Array<Promise<void>> = [];

    this.options?.logger?.('emit', payload);

    for (const handler of this.handlers) {
      if (handler) {
        const res = handler(payload) as Promise<void>;
        if (typeof res?.then === 'function') {
          promises.push(res);
        }
      }
    }

    await Promise.all(promises);
  }

  public on(handler: EventHandlerType<EventPayload>): number {
    this.options?.logger?.('on');
    this.handlers.push(handler);

    return this.handlerCount++;
  }

  public off(handlerId: number) {
    this.delete(handlerId);
  }

  public delete(handlerId: number) {
    this.options?.logger?.('off');
    this.handlers[handlerId] = null;
  }
}

class TreeDataProvider<T> implements TreeDataProviderType<T> {
  private items: Record<TreeItemIndex, TreeItem<T>>;
  private setItemName?: (item: TreeItem<T>, newName: string) => TreeItem<T>;

  public readonly onDidChangeTreeDataEmitter = new EventEmitter<TreeItemIndex[]>();

  constructor(
    items: Record<TreeItemIndex, TreeItem<T>>,
    setItemName?: (item: TreeItem<T>, newName: string) => TreeItem<T>
  ) {
    this.items = items;
    this.setItemName = setItemName;
  }

  public async getTreeItem(itemId: TreeItemIndex) {
    const item = this.items[itemId];
    if (!item) {
      return {
        index: itemId,
        isFolder: false,
        data: `Unknown Item: ${itemId}` as T,
      };
    }
    return Promise.resolve(item);
  }

  public async onChangeItemChildren(itemId: TreeItemIndex, newChildren: TreeItemIndex[]) {
    if (this.items[itemId]) {
      this.items[itemId].children = newChildren;
      await this.onDidChangeTreeDataEmitter.emit([itemId]);
    }
  }

  public onDidChangeTreeData(listener: (changedItemIds: TreeItemIndex[]) => void) {
    const handlerId = this.onDidChangeTreeDataEmitter.on((payload) => listener(payload));
    return { dispose: () => this.onDidChangeTreeDataEmitter.off(handlerId) };
  }

  public async onRenameItem(item: TreeItem<T>, name: string) {
    if (this.setItemName) {
      this.items[item.index] = this.setItemName(item, name);
    }
    return Promise.resolve();
  }
}

const viewStateInitial: TreeViewState = {
  'tree-sample': {},
};

const TreeView: React.FC<{ currentWorkspaceId: string; onNavigate: (href: string) => void }> = ({
  currentWorkspaceId,
  onNavigate,
}) => {
  const queryClient = useQueryClient();
  const preview = useMovePreviewDetails();
  const { proposal, decision, choosePreview } = useMovePreview();
  const activePreview = preview.status === 'ready' && !decision ? preview : undefined;
  const { retry } = useQueryErrorHandler();

  const {
    data,
    isError: isGetWorkSpaceTreeError,
    error: getWorkspaceTreeError,
    isPending: isGettingWorkspaceTree,
  } = useQuery({
    ...getWorkspaceTreeOptions({
      path: { workspaceId: currentWorkspaceId },
    }),
    select: (data) => mapDtoTreeData(data),
  });

  const workspaceTreeData = data?.treeData;
  const rootId = data?.rootId ?? '';
  const tree = useRef<TreeRef>(null);

  const { showAlert } = useAlert();

  const { subscribe } = useWorkspaceEvents();

  useEffect(() => {
    const unsubscribe = subscribe((event) => {
      if (event.event === 'WorkspaceItemsUpdatedEvent') {
        queryClient.invalidateQueries({
          queryKey: getWorkspaceTreeOptions({
            path: { workspaceId: currentWorkspaceId },
          }).queryKey,
        });
      }
    });
    return unsubscribe;
  }, [subscribe, queryClient, currentWorkspaceId]);

  const updateItemName = useCallback((itemId: TreeItemIndex, name: string) => {
    setItems((prevItems) => {
      const item = prevItems[itemId];
      if (!item) return prevItems;
      return { ...prevItems, [itemId]: { ...item, data: name } };
    });
  }, []);

  const { mutate: renameNote } = useRenameNoteMutation({
    onSuccess: (_, variables) => {
      updateItemName(variables.path.noteId, variables.body.name);
      queryClient.invalidateQueries({
        queryKey: getNoteOptions({ path: { noteId: variables.path.noteId } }).queryKey,
      });
      //TODO: ideally we should only update the specific item in the tree instead of refetching the whole tree, but since we don't have an API to get a single item, we have to invalidate the whole tree for now
      queryClient.invalidateQueries({
        queryKey: getWorkspaceTreeOptions({
          path: { workspaceId: currentWorkspaceId },
        }).queryKey,
      });
    },
    onError: (error) => {
      showAlert({
        type: 'error',
        title: 'Rename Note Failed',
        message: `${error instanceof Error ? error.message : 'Unknown error'}`,
      });
    },
  });
  const { mutate: renameFolder } = useRenameFolderMutation({
    onSuccess: (_, variables) => {
      updateItemName(variables.path.folderId, variables.body.name);
      queryClient.invalidateQueries({
        queryKey: getWorkspaceTreeOptions({
          path: { workspaceId: currentWorkspaceId },
        }).queryKey,
      });
    },
    onError: (error) => {
      showAlert({
        type: 'error',
        title: 'Rename Folder Failed',
        message: `${error instanceof Error ? error.message : 'Unknown error'}`,
      });
    },
  });
  //TODO:: call API to create new item and update tree data with response
  const { mutate: createNote } = useCreateNoteMutation({
    onSuccess: (responses, variables) => {
      const newNoteId = responses.id;
      const parentId = variables.body.folderId;
      setItems((prevItems) => {
        const newItems = { ...prevItems };
        const parentItem = newItems[parentId];
        if (parentItem && parentItem.isFolder) {
          newItems[parentId] = {
            ...parentItem,
            children: [...(parentItem.children ?? []), newNoteId],
          };
        }
        newItems[newNoteId] = {
          index: newNoteId,
          data: variables.body.name,
          icon: variables.body.icon ?? null,
          isFolder: false,
        };
        return newItems;
      });
    },
    onError: (error) => {
      showAlert({
        type: 'error',
        title: 'Create Note Failed',
        message: `${error instanceof Error ? error.message : 'Unknown error'}`,
      });
    },
  });
  const { mutate: createFolder } = useCreateFolderMutation({
    onError: (error) => {
      showAlert({
        type: 'error',
        title: 'Create Folder Failed',
        message: `${error instanceof Error ? error.message : 'Unknown error'}`,
      });
    },
    onSuccess: (responses, variables) => {
      const newFolderId = responses.id;
      const parentId = variables.body.parentId ? variables.body.parentId : rootId;
      setItems((prevItems) => {
        const newItems = { ...prevItems };
        const parentItem = newItems[parentId];
        if (parentItem && parentItem.isFolder) {
          newItems[parentId] = {
            ...parentItem,

            children: [...(parentItem.children ?? []), newFolderId],
          };
        }
        newItems[newFolderId] = {
          index: newFolderId,
          data: variables.body.name,
          icon: variables.body.icon ?? null,
          isFolder: true,
        };
        return newItems;
      });
    },
  });

  const [items, setItems] = useState<TreeData>({});

  const displayItems = useMemo(() => {
    if (!activePreview) return items;

    const nextItems = { ...items };
    const destination = nextItems[activePreview.destination.id];
    if (destination?.isFolder) {
      nextItems[activePreview.destination.id] = {
        ...destination,
        children: [...(destination.children ?? []), MOVE_PREVIEW_ITEM_ID],
      };
    }
    nextItems[MOVE_PREVIEW_ITEM_ID] = {
      index: MOVE_PREVIEW_ITEM_ID,
      data: activePreview.note.name,
      icon: null,
      isFolder: false,
      canMove: false,
      canRename: false,
    };
    return nextItems;
  }, [items, activePreview]);

  const updateItemIcon = useCallback((itemId: TreeItemIndex, icon: string | null) => {
    setItems((prevItems) => {
      const item = prevItems[itemId];
      if (!item) return prevItems;
      return { ...prevItems, [itemId]: { ...item, icon } };
    });
  }, []);

  const { mutate: changeFolderIcon } = useChangeFolderIconMutation({
    onError: (error) => {
      showAlert({
        type: 'error',
        title: 'Change Icon Failed',
        message: `${error instanceof Error ? error.message : 'Unknown error'}`,
      });
    },
    onSuccess: (responses, variables) => {
      updateItemIcon(variables.path.folderId, variables.body.icon);
    },
  });
  const { mutate: changeNoteIcon } = useChangeNoteIconMutation({
    onError: (error) => {
      showAlert({
        type: 'error',
        title: 'Change Icon Failed',
        message: `${error instanceof Error ? error.message : 'Unknown error'}`,
      });
    },
    onSuccess: (responses, variables) => {
      updateItemIcon(variables.path.noteId, variables.body.icon);
    },
  });

  const handleChangeIcon = useCallback(
    (itemId: TreeItemIndex, icon: string | null) => {
      setIconPickerItemId(null);
      const item = items[itemId];
      if (!item) return;
      if (item.isFolder) {
        changeFolderIcon({ path: { folderId: String(itemId) }, body: { icon } });
      } else {
        changeNoteIcon({ path: { noteId: String(itemId) }, body: { icon } });
      }
    },
    [items, changeFolderIcon, changeNoteIcon]
  );
  const [viewState, setViewState] = useState<TreeViewState>(viewStateInitial);
  const [search, setSearch] = useState<string | undefined>('');
  const [iconPickerItemId, setIconPickerItemId] = useState<TreeItemIndex | null>(null);
  useEffect(() => {
    if (workspaceTreeData) {
      setItems(workspaceTreeData);
    }
  }, [workspaceTreeData]);

  const dataProvider = useMemo(() => new TreeDataProvider<string>(displayItems), [displayItems]);
  const getTargetParentId = useCallback(
    (targetId: TreeItemIndex) => {
      const target = items[targetId];
      if (!target) return rootId;

      if (target.isFolder) {
        return targetId;
      }

      const parent = Object.values(items).find((p) => p.isFolder && p.children?.includes(targetId));
      return parent ? parent.index : rootId;
    },
    [items, rootId]
  );

  const { mutate: moveWorkspaceItems } = useMoveWorkspaceItemsMutation({
    onError: (error) => {
      showAlert({
        type: 'error',
        title: 'Move Items Failed',
        message: `${error instanceof Error ? error.message : 'Unknown error'}`,
      });
    },
    onSuccess: () => {
      showAlert({
        type: 'success',
        title: 'Items Moved',
        message: 'Items have been moved successfully',
      });
    },
  });

  const onDrop = useCallback(
    (draggedItems: TreeItem<string>[], target: DraggingPosition) => {
      if (draggedItems.some((item) => isMovePreviewItem(item.index))) return;

      let destinationFolderId: TreeItemIndex = rootId;

      if (target.targetType === 'item') {
        const targetItem = items[target.targetItem];
        destinationFolderId = targetItem?.isFolder ? target.targetItem : rootId;
      } else if (target.targetType === 'between-items') {
        destinationFolderId = target.parentItem;
      } else if (target.targetType === 'root') {
        destinationFolderId = rootId;
      }

      setItems((prevItems) => {
        const newItems = { ...prevItems };

        for (const item of draggedItems) {
          const parent = Object.values(newItems).find(
            (p) => p.isFolder && p.children?.includes(item.index)
          );
          if (parent && parent.children) {
            newItems[parent.index] = {
              ...parent,
              children: parent.children.filter((child) => child !== item.index),
            };
          }
        }

        if (target.targetType === 'item') {
          const targetItem = newItems[target.targetItem];
          if (targetItem && targetItem.isFolder) {
            newItems[target.targetItem] = {
              ...targetItem,
              children: [...(targetItem.children || []), ...draggedItems.map((i) => i.index)],
            };
          }
        } else if (target.targetType === 'between-items') {
          const parentItem = newItems[target.parentItem];
          if (parentItem && parentItem.isFolder) {
            const newChildren = [...(parentItem.children || [])];
            newChildren.splice(target.childIndex, 0, ...draggedItems.map((i) => i.index));
            newItems[target.parentItem] = {
              ...parentItem,
              children: newChildren,
            };
          }
        } else if (target.targetType === 'root') {
          const rootItem = newItems[rootId];
          if (rootItem) {
            newItems[rootId] = {
              ...rootItem,
              children: [...(rootItem.children || []), ...draggedItems.map((i) => i.index)],
            };
          }
        }

        return newItems;
      });

      for (const draggedItem of draggedItems) {
        const isFolder = items[draggedItem.index]?.isFolder ?? false;

        moveWorkspaceItems({
          path: {
            workspaceId: currentWorkspaceId,
          },
          body: {
            noteIds: isFolder ? [] : [String(draggedItem.index)],
            folderIds: isFolder ? [String(draggedItem.index)] : [],
            destinationFolderId: String(destinationFolderId),
          },
        });
      }
    },
    [rootId, items, currentWorkspaceId, moveWorkspaceItems]
  );

  const { mutate: trashItems } = useTrashWorkspaceItemsMutation({
    onError: (error) => {
      showAlert({
        type: 'error',
        title: 'Trash Items Failed',
        message: `${error instanceof Error ? error.message : 'Unknown error'}`,
      });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: showTrashOptions({ path: { workspaceId: currentWorkspaceId } }).queryKey,
      });
      showAlert({
        type: 'success',
        title: 'Items Trashed',
        message: 'Items have been moved to trash successfully',
      });
    },
  });

  const handleTrashItem = useCallback(
    (itemId: TreeItemIndex) => {
      const item = items[itemId];
      if (!item) return;

      const isFolder = item.isFolder;

      setItems((prevItems) => {
        const newItems = { ...prevItems };

        const parent = Object.values(newItems).find(
          (p) => p.isFolder && p.children?.includes(itemId)
        );
        if (parent && parent.children) {
          newItems[parent.index] = {
            ...parent,
            children: parent.children.filter((child) => child !== itemId),
          };
        }

        delete newItems[itemId];
        return newItems;
      });

      trashItems({
        path: {
          workspaceId: currentWorkspaceId,
        },
        body: {
          noteIds: isFolder ? [] : [String(itemId)],
          folderIds: isFolder ? [String(itemId)] : [],
        },
      });
    },
    [items, currentWorkspaceId, trashItems]
  );

  const handleCreateItem = useCallback(
    (targetId: TreeItemIndex, isFolder: boolean) => {
      const parentId = getTargetParentId(targetId);
      const defaultName = isFolder ? 'New Folder' : 'New Note';

      setViewState((prevViewState) => ({
        ...prevViewState,
        'tree-sample': {
          ...prevViewState['tree-sample'],
          expandedItems: [
            ...(prevViewState['tree-sample']?.expandedItems ?? []).filter((id) => id !== parentId),
            parentId,
          ],
        },
      }));

      if (isFolder) {
        createFolder({
          body: {
            workspaceId: currentWorkspaceId,
            name: defaultName,
            parentId: parentId as string,
          },
        });
      } else {
        createNote({
          body: {
            folderId: parentId as string,
            name: defaultName,
          },
        });
      }
    },
    [getTargetParentId, createFolder, createNote, currentWorkspaceId]
  );

  const getItemPath = useCallback(
    async (search: string, searchRoot: TreeItemIndex = rootId): Promise<TreeItemIndex[] | null> => {
      const searchTree = async (currentId: TreeItemIndex): Promise<TreeItemIndex[] | null> => {
        if (isMovePreviewItem(currentId)) return null;
        const item = await dataProvider.getTreeItem(currentId);

        if (item.data.toLowerCase().includes(search.toLowerCase())) {
          return [item.index];
        }

        if (item.children && item.children.length > 0) {
          const results = await Promise.all(item.children.map((childId) => searchTree(childId)));

          const foundPath = results.find((path): path is TreeItemIndex[] => path !== null);

          if (foundPath) {
            return [item.index, ...foundPath];
          }
        }

        return null;
      };

      return searchTree(searchRoot);
    },
    [dataProvider, rootId]
  );

  const onSubmit = useCallback(
    (e: React.SubmitEvent<HTMLFormElement>) => {
      e.preventDefault();
      if (search) {
        getItemPath(search)
          .then((path) => {
            if (path) {
              return tree.current?.expandSubsequently(path).then(() => {
                tree.current?.selectItems([path.at(-1) ?? '']);
                tree.current?.focusItem(path.at(-1) ?? '');
                tree.current?.toggleItemSelectStatus(path.at(-1) ?? '');
              });
            }
            return;
          })
          .catch((error) => {
            console.error('Error getting item:', error);
          });
      }
    },
    [getItemPath, search]
  );

  if (isGetWorkSpaceTreeError) {
    return (
      <div className="space-y-4 p-4">
        <MovePreview details={preview} />
        <QueryErrorFallback
          error={getWorkspaceTreeError}
          onRetry={retry}
          title="Failed to Load Workspace Tree"
          description="Unable to load your workspace folder and file structure. Please try again."
        />
      </div>
    );
  }

  //TODO: maybe use skeleton?
  return isGettingWorkspaceTree ? (
    <div className="space-y-4">
      <MovePreview details={preview} />
      <Spinner />
    </div>
  ) : (
    <div className="flex max-w-full min-w-0 flex-col gap-4">
      <MovePreview details={preview} />
      <div className="flex min-w-0 shrink-0 flex-col gap-2">
        <form onSubmit={onSubmit} className="flex min-w-0 items-center gap-2">
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search..."
            className="h-8 min-w-0 text-sm"
          />
          <Button type="submit" className="shrink-0">
            Search
          </Button>
        </form>
      </div>
      <div className="max-w-full min-w-0">
        <TooltipProvider delayDuration={300}>
          <ControlledTreeEnvironment<string>
            items={displayItems}
            getItemTitle={(item) => item.data}
            canSearch={false}
            canSearchByStartingTyping={false}
            canDragAndDrop={true}
            canReorderItems={true}
            canDropOnFolder={true}
            canDrag={(draggedItems) => draggedItems.every((item) => !isMovePreviewItem(item.index))}
            canDropAt={(_draggedItems, target) =>
              !('targetItem' in target && isMovePreviewItem(target.targetItem)) &&
              !('parentItem' in target && isMovePreviewItem(target.parentItem))
            }
            canRename={true}
            onRenameItem={(item, name) => {
              if (isMovePreviewItem(item.index)) return;
              if (item.isFolder) {
                renameFolder({
                  path: {
                    folderId: item.index as string,
                  },
                  body: {
                    name: name,
                  },
                });
                return;
              }
              renameNote({
                path: {
                  noteId: item.index as string,
                },
                body: {
                  name: name,
                },
              });
            }}
            viewState={{
              ...viewState,
              'tree-sample': {
                ...viewState['tree-sample'],
                expandedItems: [
                  ...new Set([
                    ...(viewState['tree-sample']?.expandedItems ?? []),
                    ...(activePreview?.source.path.map((folder) => folder.id) ?? []),
                    ...(activePreview?.destination.path.map((folder) => folder.id) ?? []),
                  ]),
                ],
              },
            }}
            onDrop={onDrop}
            onExpandItem={(item, treeId) => {
              setViewState((prevViewState) => ({
                ...prevViewState,
                [treeId]: {
                  ...prevViewState[treeId],
                  expandedItems: [...(prevViewState[treeId]?.expandedItems ?? []), item.index],
                },
              }));
            }}
            onCollapseItem={(item, treeId) => {
              setViewState((prevViewState) => ({
                ...prevViewState,
                [treeId]: {
                  ...prevViewState[treeId],
                  expandedItems:
                    prevViewState[treeId]?.expandedItems?.filter((id) => id !== item.index) ?? [],
                },
              }));
            }}
            onFocusItem={(item, treeId) => {
              setViewState((prevViewState) => ({
                ...prevViewState,
                [treeId]: {
                  ...prevViewState[treeId],
                  focusedItem: item.index,
                },
              }));
              tree.current?.focusTree();
            }}
            onSelectItems={(selectedItems, treeId) => {
              const selectedId = selectedItems.at(-1) ?? '';
              setViewState((prevViewState) => ({
                ...prevViewState,
                [treeId]: {
                  ...prevViewState[treeId],
                  selectedItems: [selectedId],
                },
              }));
            }}
            renderTreeContainer={({ children, containerProps }) => {
              return (
                <div {...containerProps} className="max-w-full min-w-0">
                  {children}
                </div>
              );
            }}
            renderLiveDescriptorContainer={({}) => <></>}
            renderItemsContainer={({ children, containerProps }) => {
              return (
                <ul {...containerProps} className="max-w-full min-w-0">
                  {children}
                </ul>
              );
            }}
            renderItem={({ title, item, arrow, context, depth, children }) => {
              const indentation = getTreeRowIndentation(depth, Boolean(item.isFolder));
              // Drag hit-testing uses the first row's height as the stride for every row.
              const rowClassName =
                'flex h-8 w-full min-w-0 max-w-full items-center justify-start gap-1.5 overflow-hidden text-start text-sm';
              const rowStyle = { paddingLeft: indentation };
              if (isMovePreviewItem(item.index)) {
                if (!activePreview || !proposal) return null;
                return (
                  <li
                    {...context.itemContainerWithChildrenProps}
                    aria-label="Proposed note move"
                    className="max-w-full min-w-0 list-none"
                  >
                    <div
                      className={cn(rowClassName, 'bg-accent/60 rounded-md pr-2')}
                      style={rowStyle}
                    >
                      <CirclePlus aria-hidden="true" className="text-primary size-4 shrink-0" />
                      <span
                        className="min-w-0 flex-1 truncate text-start"
                        title={activePreview.note.name}
                      >
                        {activePreview.note.name}
                      </span>
                      <span className="sr-only">Proposed</span>
                      <div className="ml-auto flex shrink-0 items-center gap-1">
                        <Button
                          type="button"
                          size="icon-xs"
                          aria-label="Confirm"
                          title="Confirm"
                          disabled={!activePreview || Boolean(decision)}
                          onClick={() => choosePreview('confirmed', proposal)}
                        >
                          <Check aria-hidden="true" />
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="icon-xs"
                          aria-label="Decline"
                          title="Decline"
                          disabled={!activePreview || Boolean(decision)}
                          onClick={() => choosePreview('declined', proposal)}
                        >
                          <X aria-hidden="true" />
                        </Button>
                      </div>
                    </div>
                  </li>
                );
              }
              const icon = items[item.index]?.icon?.trim();
              const ItemIcon = item.isFolder
                ? context.isExpanded
                  ? FolderOpen
                  : Folder
                : FileText;
              const rowContent = (
                <>
                  {item.isFolder && arrow}
                  <Popover
                    open={iconPickerItemId === item.index}
                    onOpenChange={(open) => setIconPickerItemId(open ? item.index : null)}
                  >
                    <PopoverTrigger asChild>
                      <span
                        role="button"
                        aria-label="Change icon"
                        className="flex size-4 shrink-0 cursor-pointer items-center justify-center"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {icon ? (
                          <span
                            aria-hidden="true"
                            className="size-4 overflow-hidden text-center leading-4"
                          >
                            {icon}
                          </span>
                        ) : (
                          <ItemIcon
                            aria-hidden="true"
                            className={cn(
                              'size-4',
                              item.isFolder ? 'text-muted-foreground' : 'text-muted-foreground/75'
                            )}
                          />
                        )}
                      </span>
                    </PopoverTrigger>
                    <PopoverContent
                      className="w-auto p-3"
                      align="start"
                      onFocusOutside={(e) => e.preventDefault()}
                    >
                      <IconPicker
                        onSelect={(emoji) => handleChangeIcon(item.index, emoji)}
                        onClear={() => handleChangeIcon(item.index, null)}
                      />
                    </PopoverContent>
                  </Popover>
                  {title}
                </>
              );
              if (context.isRenaming) {
                return (
                  <li {...context.itemContainerWithChildrenProps} className="max-w-full min-w-0">
                    <div
                      {...context.itemContainerWithoutChildrenProps}
                      {...context.interactiveElementProps}
                      className={rowClassName}
                      style={rowStyle}
                    >
                      {rowContent}
                    </div>
                    {children}
                  </li>
                );
              }
              return (
                <li
                  {...context.itemContainerWithChildrenProps}
                  className="max-w-full min-w-0"
                  onClick={() => {
                    if (!item.isFolder) {
                      onNavigate(`/workspace/${currentWorkspaceId}/note/${item.index}`);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !item.isFolder) {
                      onNavigate(`/workspace/${currentWorkspaceId}/note/${item.index}`);
                    }
                  }}
                >
                  <Tooltip>
                    <ContextMenu>
                      <ContextMenuTrigger asChild>
                        <TooltipTrigger asChild>
                          <Button
                            {...context.itemContainerWithoutChildrenProps}
                            {...context.interactiveElementProps}
                            type="button"
                            variant="ghost"
                            size="default"
                            className={cn(
                              rowClassName,
                              'hover:bg-sidebar-accent hover:text-sidebar-accent-foreground dark:hover:bg-sidebar-accent rounded-md border-none pr-2',
                              !item.isFolder && 'font-normal',
                              context.isSelected && 'bg-primary/15',
                              context.isDraggingOver &&
                                'bg-sidebar-accent ring-primary ring-1 ring-inset',
                              activePreview?.note.id === item.index &&
                                'bg-accent ring-primary ring-1',
                              activePreview?.destination.id === item.index &&
                                'bg-accent ring-primary ring-1'
                            )}
                            style={rowStyle}
                          >
                            {rowContent}
                            {activePreview?.note.id === item.index && (
                              <span className="text-muted-foreground flex shrink-0 items-center gap-1 text-xs">
                                <CircleMinus aria-hidden="true" className="size-3.5" />
                                Leaving
                              </span>
                            )}
                            {activePreview?.source.id === item.index && (
                              <span className="text-muted-foreground flex shrink-0 items-center gap-1 text-xs">
                                <CircleMinus aria-hidden="true" className="size-3.5" />
                                Source
                              </span>
                            )}
                            {activePreview?.destination.id === item.index && (
                              <span className="text-muted-foreground flex shrink-0 items-center gap-1 text-xs">
                                <CirclePlus aria-hidden="true" className="size-3.5" />
                                Destination
                              </span>
                            )}
                          </Button>
                        </TooltipTrigger>
                      </ContextMenuTrigger>
                      <ContextMenuContent>
                        <ContextMenuItem onClick={() => handleCreateItem(item.index, false)}>
                          <FilePlus className="mr-2 size-4" />
                          New Note
                        </ContextMenuItem>
                        <ContextMenuItem onClick={() => handleCreateItem(item.index, true)}>
                          <FolderPlus className="mr-2 size-4" />
                          New Folder
                        </ContextMenuItem>
                        <ContextMenuSeparator />
                        <ContextMenuItem
                          onClick={() => {
                            setTimeout(() => context.startRenamingItem(), 0);
                          }}
                        >
                          <Pencil className="mr-2 size-4" />
                          Rename
                        </ContextMenuItem>
                        <ContextMenuItem onClick={() => setIconPickerItemId(item.index)}>
                          <Palette className="mr-2 size-4" />
                          Change Icon
                        </ContextMenuItem>
                        <ContextMenuSeparator />
                        <ContextMenuItem
                          variant="destructive"
                          onClick={() => handleTrashItem(item.index)}
                        >
                          <Trash2 className="mr-2 size-4" />
                          Move to Trash
                        </ContextMenuItem>
                      </ContextMenuContent>
                    </ContextMenu>
                    <TooltipContent side="right" align="start" className="max-w-xs break-all">
                      {item.data}
                    </TooltipContent>
                  </Tooltip>
                  {children}
                </li>
              );
            }}
            renderItemArrow={({ context }) => {
              return (
                <ChevronRight
                  {...context.arrowProps}
                  className={cn(
                    'text-muted-foreground size-3.5 shrink-0',
                    context.isExpanded && 'rotate-90'
                  )}
                />
              );
            }}
            renderItemTitle={({ title }) => (
              <span className="max-w-full min-w-0 flex-1 truncate text-start">{title}</span>
            )}
          >
            <Tree ref={tree} treeId="tree-sample" rootItem={rootId} treeLabel="Sample Tree" />
          </ControlledTreeEnvironment>
        </TooltipProvider>
      </div>
    </div>
  );
};

export default TreeView;
