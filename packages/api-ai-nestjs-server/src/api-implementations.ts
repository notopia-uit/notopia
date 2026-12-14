import { Type } from '@nestjs/common';
import { AiApi } from './api';
import { AiEditorStreamApi } from './api';
import { AiRunApi } from './api';
import { AiRunStreamApi } from './api';
import { AiSessionApi } from './api';
import { AiSessionStreamApi } from './api';

/**
 * Provide this type to {@link ApiModule} to provide your API implementations
**/
export type ApiImplementations = {
  aiApi: Type<AiApi>
  aiEditorStreamApi: Type<AiEditorStreamApi>
  aiRunApi: Type<AiRunApi>
  aiRunStreamApi: Type<AiRunStreamApi>
  aiSessionApi: Type<AiSessionApi>
  aiSessionStreamApi: Type<AiSessionStreamApi>
};
