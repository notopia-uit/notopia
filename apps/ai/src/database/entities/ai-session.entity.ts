import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity('ai_sessions')
@Index('IDX_ai_sessions_workspace_activity', { synchronize: false })
@Check('CHK_ai_sessions_title', `"title" ~ '[^[:space:]]'`)
@Check('CHK_ai_sessions_creator', `length("createdBy") > 0`)
@Check('CHK_ai_sessions_version', `"version" >= 1`)
export class AiSessionEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column('uuid')
  workspaceId!: string;

  @Column({ type: 'varchar', length: 200 })
  title!: string;

  @Column({ type: 'varchar', length: 200 })
  createdBy!: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;

  @Column({ type: 'timestamptz', default: () => 'now()' })
  lastActivityAt!: Date;

  @Column({ type: 'integer', default: 1 })
  version!: number;
}
