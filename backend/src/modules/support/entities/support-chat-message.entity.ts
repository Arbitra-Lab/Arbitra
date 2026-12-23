import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

export enum SupportChatRole {
  USER = 'user',
  ASSISTANT = 'assistant',
}

export enum SupportAnswerSource {
  KNOWLEDGE_BASE = 'knowledge_base',
  AI = 'ai',
  FALLBACK = 'fallback',
  ESCALATION = 'escalation',
}

/**
 * Every message of the support chat widget (#570), logged so conversations
 * can be reviewed and used to improve answers (training data).
 */
@Entity('support_chat_messages')
export class SupportChatMessage {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ type: 'varchar', length: 64 })
  sessionId: string;

  @Column({ type: 'uuid', nullable: true })
  userId: string | null;

  @Column({ type: 'varchar', length: 20 })
  role: SupportChatRole;

  @Column({ type: 'text' })
  content: string;

  @Column({ type: 'varchar', length: 30, nullable: true })
  source: SupportAnswerSource | null;

  /** Knowledge-base article the answer was grounded in, if any. */
  @Column({ type: 'varchar', length: 64, nullable: true })
  topic: string | null;

  /** 0–1 confidence of the answer; null for user messages. */
  @Column({ type: 'float', nullable: true })
  confidence: number | null;

  /** True when the assistant suggested handing over to a human. */
  @Column({ type: 'boolean', default: false })
  suggestedEscalation: boolean;

  /** User rating of an assistant answer: true helpful, false not helpful. */
  @Column({ type: 'boolean', nullable: true })
  helpful: boolean | null;

  @CreateDateColumn()
  createdAt: Date;
}
