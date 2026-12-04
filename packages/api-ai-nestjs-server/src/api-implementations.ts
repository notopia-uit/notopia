import { Type } from '@nestjs/common';
import { AiApi } from './api';
import { AiSessionApi } from './api';
import { AiSessionStreamApi } from './api';

/**
 * Provide this type to {@link ApiModule} to provide your API implementations
**/
export type ApiImplementations = {
  aiApi: Type<AiApi>
  aiSessionApi: Type<AiSessionApi>
  aiSessionStreamApi: Type<AiSessionStreamApi>
};
