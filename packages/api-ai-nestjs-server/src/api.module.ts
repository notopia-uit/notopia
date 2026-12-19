import { DynamicModule, Module, Provider } from '@nestjs/common';
import { ApiImplementations } from './api-implementations'
import { AiEditorStreamApi } from './api';
import { AiEditorStreamApiController } from './controllers';
import { AiRunApi } from './api';
import { AiRunApiController } from './controllers';
import { AiRunStreamApi } from './api';
import { AiRunStreamApiController } from './controllers';
import { AiSessionApi } from './api';
import { AiSessionApiController } from './controllers';

export type ApiModuleConfiguration = {
  /**
  * your Api implementations
  */
  apiImplementations: ApiImplementations,
  /**
  * additional Providers that may be used by your implementations
  */
  providers?: Provider[],
}

@Module({})
export class ApiModule {
  static forRoot(configuration: ApiModuleConfiguration): DynamicModule {
      const providers: Provider[] = [
        {
          provide: AiEditorStreamApi,
          useClass: configuration.apiImplementations.aiEditorStreamApi
        },
        {
          provide: AiRunApi,
          useClass: configuration.apiImplementations.aiRunApi
        },
        {
          provide: AiRunStreamApi,
          useClass: configuration.apiImplementations.aiRunStreamApi
        },
        {
          provide: AiSessionApi,
          useClass: configuration.apiImplementations.aiSessionApi
        },
        ...(configuration.providers || []),
      ];

      return {
        module: ApiModule,
        controllers: [
          AiEditorStreamApiController,
          AiRunApiController,
          AiRunStreamApiController,
          AiSessionApiController,
        ],
        providers: [...providers],
        exports: [...providers]
      }
    }
}