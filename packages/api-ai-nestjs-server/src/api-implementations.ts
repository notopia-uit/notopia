import { Type } from '@nestjs/common';
import { AiEditorStreamApi } from './api';
import { AiRunApi } from './api';
import { AiRunStreamApi } from './api';
import { AiSessionApi } from './api';

/**
 * Provide this type to {@link ApiModule} to provide your API implementations
**/
export type ApiImplementations = {
  aiEditorStreamApi: Type<AiEditorStreamApi>
  aiRunApi: Type<AiRunApi>
  aiRunStreamApi: Type<AiRunStreamApi>
  aiSessionApi: Type<AiSessionApi>
};
