import { AiTextPart } from './ai-text-part';
import { AiAttachedNotePart } from './ai-attached-note-part';
import { AiAttachedNotePartData } from './ai-attached-note-part-data';


/**
 * @type SendAiSessionMessageMessagePartsInner
 * @export
 */
export type SendAiSessionMessageMessagePartsInner = AiAttachedNotePart | AiTextPart;

