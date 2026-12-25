import { AppError } from './errors';

export class MovePreviewNoteUnresolvedError extends AppError {
  override readonly name = 'MovePreviewNoteUnresolvedError';

  constructor() {
    super('The note could not be found in the current workspace tree.', {
      code: 'MOVE_PREVIEW_NOTE_UNRESOLVED',
    });
  }
}

export class MovePreviewDestinationUnresolvedError extends AppError {
  override readonly name = 'MovePreviewDestinationUnresolvedError';

  constructor() {
    super('The destination could not be found in the current workspace tree.', {
      code: 'MOVE_PREVIEW_DESTINATION_UNRESOLVED',
    });
  }
}

export class MovePreviewAlreadyInDestinationError extends AppError {
  override readonly name = 'MovePreviewAlreadyInDestinationError';

  constructor() {
    super('This note is already in the destination folder.', {
      code: 'MOVE_PREVIEW_ALREADY_IN_DESTINATION',
    });
  }
}
