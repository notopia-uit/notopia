package app

import (
	"github.com/goforj/wire"
)

var ProviderSetCommand = wire.NewSet(
	ProvideCmds,

	ProvideChangeWorkspaceSlugHandler,
	ProvideChangeFolderIconHandler,
	ProvideChangeNoteIconHandler,
	ProvideCreateFolderHandler,
	ProvideCreateNoteHandler,
	ProvideCreateWorkspaceHandler,
	ProvideDeleteWorkspaceHandler,
	ProvideEmptyTrashHandler,
	ProvideGetNoteHandler,
	ProvideLeaveWorkspaceHandler,
	ProvideMoveWorkspaceItemsHandler,
	ProvidePermanentlyDeleteFolderHandler,
	ProvidePermanentlyDeleteNoteHandler,
	ProvidePermanentlyDeleteWorkspaceItemsHandler,
	ProvidePublishNoteHandler,
	ProvidePurgeExpiredTrashHandler,
	ProvidePublishWorkspaceHandler,
	ProvideRenameFolderHandler,
	ProvideRenameNoteHandler,
	ProvideRenameWorkspaceHandler,
	ProvideSetTemplateFolderHandler,
	ProvideRestoreTrashedWorkspaceItemsHandler,
	ProvideTrashWorkspaceItemsHandler,
	ProvideUnpublishNoteHandler,
	ProvideUnpublishWorkspaceHandler,
	ProvideUpdateWorkspaceMembersHandler,
)

var ProviderSetEvent = wire.NewSet(
	ProvideBillingChangedHandler,
	ProvideDocumentCommittedHandler,
	ProvideNoteCreatedDomainToIntegrationEventHandler,
	ProvideNoteDeletedDomainToIntegrationEventHandler,
	ProvideNoteUpdatedDomainToIntegrationEventHandler,
	ProvideNotifyWorkspaceItemsUpdatedHandler,
	ProvideNotifyWorkspaceRenamedHandler,
	ProvideNotifyWorkspaceSlugChangedHandler,
	ProvideWorkspaceDeletedDomainToIntegrationEventHandler,
	wire.Struct(new(Events), "*"),
)

var ProviderSetQuery = wire.NewSet(
	ProvideQueries,

	ProvideBatchGetNoteWorkspacesHandler,
	ProvideCheckWorkspaceSlugExistsHandler,
	ProvideCheckTemplateInsertionHandler,
	ProvideGetMyWorkspacesHandler,
	ProvideGetNoteGraphHandler,
	ProvideGetNoteLinksHandler,
	ProvideGetWorkspaceByNoteHandler,
	ProvideGetWorkspaceBySlugHandler,
	ProvideGetWorkspaceGraphHandler,
	ProvideGetWorkspaceMembersHandler,
	ProvideGetWorkspaceSearchTokenHandler,
	ProvideGetWorkspaceTreeHandler,
	ProvideGetWorkspaceTemplatesHandler,
	ProvideSearchUsersHandler,
	ProvideShowTrashHandler,
)

var ProviderSet = wire.NewSet(
	ProviderSetCommand,
	ProviderSetEvent,
	ProviderSetQuery,
	wire.Struct(new(Server), "*"),
)
