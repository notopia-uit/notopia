import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  ForeignKey,
  PrimaryColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';

import { AiRunEntity } from './ai-run.entity';
import { AiSessionEntity } from './ai-session.entity';

export enum AiMessageRole {
  User = 'user',
  Assistant = 'assistant',
}

@Entity('ai_messages')
@ForeignKey(() => AiSessionEntity, ['sessionId'], ['id'], {
  name: 'FK_ai_messages_session',
  onDelete: 'CASCADE',
})
@ForeignKey(() => AiRunEntity, ['sessionId', 'runId'], ['sessionId', 'id'], {
  name: 'FK_ai_messages_run',
  onDelete: 'CASCADE',
})
@Unique('UQ_ai_messages_sequence', ['sessionId', 'sequence'])
@Unique('UQ_ai_messages_message_id', ['sessionId', 'messageId'])
@Check('CHK_ai_messages_message_id', `length("messageId") > 0`)
@Check('CHK_ai_messages_sequence', `"sequence" BETWEEN 1 AND 9007199254740991`)
@Check(
  'CHK_ai_messages_author',
  `("role" = 'user' AND "authorId" IS NOT NULL AND length("authorId") > 0) OR ("role" = 'assistant' AND "authorId" IS NULL)`
)
@Check('CHK_ai_messages_parts', `jsonb_typeof("parts") = 'array'`)
@Check('CHK_ai_messages_schema', `"schemaVersion" = 1`)
export class AiMessageEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column('uuid')
  sessionId!: string;

  @Column({ type: 'varchar', length: 200 })
  messageId!: string;

  @Column({
    type: 'bigint',
    transformer: {
      to: (value: number) => value,
      from: (value: string) => Number(value),
    },
  })
  sequence!: number;

  @Column({ type: 'varchar', length: 20 })
  role!: AiMessageRole;

  @Column({ type: 'varchar', length: 200, nullable: true })
  authorId!: string | null;

  @Column('jsonb')
  parts!: Record<string, unknown>[];

  @Column({ type: 'integer', default: 1 })
  schemaVersion!: number;

  @Column('uuid')
  runId!: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}
