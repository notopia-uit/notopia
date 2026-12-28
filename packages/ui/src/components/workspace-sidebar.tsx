'use client';

import { getMyWorkspacesOptions, useCreateWorkspaceMutation } from '@notopia-uit/api-gen';
import { Button } from '@notopia-uit/ui/components/shadcn/button';
import { Input } from '@notopia-uit/ui/components/shadcn/input';
import { Spinner } from '@notopia-uit/ui/components/shadcn/spinner';
import { QueryErrorFallback } from '@notopia-uit/ui/hooks/query-error-fallback';
import { useLogout } from '@notopia-uit/ui/hooks/use-logout';
import { useQueryErrorHandler } from '@notopia-uit/ui/hooks/use-query-error-handler';
import { getAuthClient } from '@notopia-uit/ui/lib/auth-client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BotMessageSquare,
  GalleryVerticalEnd,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Save,
  Settings2,
  Sparkles,
} from 'lucide-react';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';

import { Avatar, AvatarFallback, AvatarImage } from './shadcn/avatar';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from './shadcn/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './shadcn/dropdown-menu';
import { Label } from './shadcn/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './shadcn/select';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from './shadcn/sidebar';
import { SidebarResizeHandle } from './sidebar-resize-handle';
import TreeView from './tree-view';

const generateSlug = (name: string) => {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)+/g, '');
};

export function CreateWorkspaceDialog() {
  const queryClient = useQueryClient();

  const [isOpen, setIsOpen] = useState(false);
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [userRole, setUserRole] = useState('owner');

  const { mutate: createWorkspace, isPending: isCreating } = useCreateWorkspaceMutation({
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: getMyWorkspacesOptions({}).queryKey,
      });

      setName('');
      setSlug('');
      setUserRole('owner');

      setIsOpen(false);
    },
  });

  const handleSubmit = (e: React.SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!name || !slug) return;

    createWorkspace({
      body: {
        name: name,
        slug: slug,
      },
    });
  };

  return (
    <Dialog open={isOpen} onOpenChange={setIsOpen}>
      <DialogTrigger asChild>
        <DropdownMenuItem className="gap-2 p-2" onSelect={(e) => e.preventDefault()}>
          <div className="bg-background flex size-6 items-center justify-center rounded-md border">
            <Plus className="size-4" />
          </div>
          <span className="text-muted-foreground font-medium">Add workspace</span>
        </DropdownMenuItem>
      </DialogTrigger>
      <DialogContent className="sm:max-w-106.25">
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>Create New Workspace</DialogTitle>
            <DialogDescription>
              Set up a new workspace to organize your notes and graphs.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="grid gap-2">
              <Label htmlFor="name">Workspace Name</Label>
              <Input
                id="name"
                placeholder="e.g. My Awesome Project"
                value={name}
                onChange={(e) => {
                  const newName = e.target.value;
                  setName(newName);
                  setSlug(generateSlug(newName));
                }}
                disabled={isCreating}
                required
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="slug">Slug URL</Label>
              <Input
                id="slug"
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                disabled={isCreating}
                required
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="role">Initial Role</Label>
              <Select value={userRole} onValueChange={setUserRole} disabled={isCreating}>
                <SelectTrigger id="role">
                  <SelectValue placeholder="Select a role" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="owner">Owner</SelectItem>
                  <SelectItem value="admin">Admin</SelectItem>
                  <SelectItem value="member">Member</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsOpen(false)}
              disabled={isCreating}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={isCreating}>
              {isCreating ? (
                <Spinner className="mr-2 size-4 animate-spin" />
              ) : (
                <Save className="mr-2 size-4" />
              )}
              Create
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const data = [
  {
    name: 'Graph',
    url: (workspaceId: string) => `/workspace/${workspaceId}/graph`,
    icon: Sparkles,
  },
  {
    name: 'Assistant',
    url: (workspaceId: string) => `/workspace/${workspaceId}/assistant`,
    icon: BotMessageSquare,
  },
];

function SidebarCollapseTrigger() {
  const { state, toggleSidebar } = useSidebar();
  const Icon = state === 'expanded' ? PanelLeftClose : PanelLeftOpen;

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      onClick={toggleSidebar}
      aria-label="Toggle sidebar"
      className="text-muted-foreground hover:text-foreground size-7 shrink-0"
    >
      <Icon className="size-4" />
    </Button>
  );
}

export default function WorkspaceSideBar({
  currentWorkspaceId,
  onNavigate,
}: {
  currentWorkspaceId: string;
  onNavigate: (href: string) => void;
}) {
  const { data: sessionData } = getAuthClient().useSession();
  const { logOut, isLoggingOut } = useLogout();
  const { retry } = useQueryErrorHandler();
  const pathname = usePathname();
  const { isMobile, setOpenMobile } = useSidebar();

  useEffect(() => {
    if (isMobile) setOpenMobile(false);
  }, [pathname, isMobile, setOpenMobile]);

  const {
    data: allWorkspaceData,
    isError,
    error,
    isPending,
  } = useQuery({
    ...getMyWorkspacesOptions({}),
  });
  const currentWorkspace = allWorkspaceData?.find((ws) => ws.workspace.id === currentWorkspaceId);

  if (!sessionData) {
    return;
  }
  if (isPending) {
    return <Spinner />;
  }
  if (isError) {
    return (
      <div className="p-4">
        <QueryErrorFallback
          error={error}
          onRetry={retry}
          title="Failed to Load Workspaces"
          description="Unable to load your workspaces. Please try again."
          compact
        />
      </div>
    );
  }
  if (!allWorkspaceData || !currentWorkspace) {
    return;
  }

  return (
    <Sidebar collapsible="icon">
      <div className="flex h-8 shrink-0 items-center px-2 pt-1">
        <span className="text-muted-foreground truncate px-1 text-xs font-medium group-data-[collapsible=icon]:hidden">
          Notes
        </span>
        <SidebarCollapseTrigger />
      </div>
      <SidebarContent className="flex flex-col overflow-x-hidden overflow-y-auto">
        <SidebarGroup className="flex flex-col group-data-[collapsible=icon]:hidden">
          <SidebarMenu className="flex flex-col">
            <TreeView currentWorkspaceId={currentWorkspaceId} onNavigate={onNavigate} />
          </SidebarMenu>
        </SidebarGroup>
        <SidebarGroup className="shrink-0 group-data-[collapsible=icon]:hidden">
          <SidebarGroupLabel>Workspace</SidebarGroupLabel>
          <SidebarMenu>
            {data.map((item) => (
              <SidebarMenuItem key={item.name}>
                <SidebarMenuButton onClick={() => onNavigate(item.url(currentWorkspaceId))}>
                  <item.icon />
                  <span>{item.name}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <SidebarMenuButton
                  size="lg"
                  aria-label={`Workspace: ${currentWorkspace.workspace.name}`}
                  title={`Workspace: ${currentWorkspace.workspace.name}`}
                  className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
                >
                  <div className="bg-sidebar-primary text-sidebar-primary-foreground flex aspect-square size-8 shrink-0 items-center justify-center rounded-lg">
                    <GalleryVerticalEnd className="size-4" />
                  </div>
                  <span className="truncate font-semibold group-data-[collapsible=icon]:hidden">
                    {currentWorkspace.workspace.name}
                  </span>
                </SidebarMenuButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                className="w-[--radix-dropdown-menu-trigger-width] min-w-56 rounded-lg"
                align="start"
                side="top"
                sideOffset={4}
              >
                <DropdownMenuLabel className="p-0 font-normal">
                  <div className="flex items-center gap-2 px-1 py-1.5 text-left text-sm">
                    <Avatar className="size-8 rounded-lg">
                      <AvatarImage src={sessionData.user.image || ''} alt={sessionData.user.name} />
                      <AvatarFallback className="rounded-lg">
                        {sessionData.user?.name?.slice(0, 2)}
                      </AvatarFallback>
                    </Avatar>
                    <div className="grid flex-1 text-left text-sm/tight">
                      <span className="truncate font-semibold">{sessionData.user.name}</span>
                      <span className="text-muted-foreground truncate text-xs">
                        {sessionData.user.email}
                      </span>
                    </div>
                  </div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuLabel className="text-muted-foreground truncate text-xs">
                  {currentWorkspace.workspace.name}
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                {allWorkspaceData.map((ws) => (
                  <DropdownMenuItem
                    key={ws.workspace.id}
                    onClick={() => {
                      onNavigate(`/workspace/${ws.workspace.id}`);
                    }}
                    className="gap-2 p-2"
                  >
                    <div className="flex size-6 items-center justify-center rounded-sm border">
                      <GalleryVerticalEnd className="size-4 shrink-0" />
                    </div>
                    {ws.workspace.name}
                  </DropdownMenuItem>
                ))}
                <DropdownMenuSeparator />
                <CreateWorkspaceDialog />
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onSelect={() => onNavigate(`/workspace/${currentWorkspaceId}/settings/general`)}
                >
                  <Settings2 />
                  Settings
                </DropdownMenuItem>
                <DropdownMenuItem disabled={isLoggingOut} onSelect={() => void logOut()}>
                  <LogOut />
                  Sign out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
      <SidebarResizeHandle />
      <SidebarRail />
    </Sidebar>
  );
}
