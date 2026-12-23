import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import axios from 'axios';
import {
  SupportAnswerSource,
  SupportChatMessage,
  SupportChatRole,
} from './entities/support-chat-message.entity';
import { SupportTicket } from './entities/support-ticket.entity';
import {
  ArticleMatch,
  needsHuman,
  searchArticles,
  SUPPORT_ARTICLES,
  SupportArticle,
} from './support-knowledge-base';
import {
  SupportChatHistoryItemDto,
  SupportChatMessageDto,
  SupportEscalationDto,
  SupportFeedbackDto,
} from './dto/support-chat.dto';
import { EmailService } from '../notifications/email.service';

/** Minimum knowledge-base match score to answer without the AI model. */
const MIN_ARTICLE_SCORE = 0.45;

export interface SupportChatReply {
  messageId: string;
  answer: string;
  source: SupportAnswerSource;
  topic: string | null;
  confidence: number;
  links: Array<{ label: string; href: string }>;
  suggestEscalation: boolean;
}

interface AiAnswer {
  answer: string;
  confident: boolean;
  topic: string | null;
}

const ESCALATION_REPLY =
  'This sounds like something our support team should look at personally. ' +
  'Tap “Talk to a human” and we will pick up this conversation, usually within one business day.';

const FALLBACK_REPLY =
  'I’m not sure about that one. I can help with escrow, disputes, payments, fees, wallets, co-signers and account settings. ' +
  'You can rephrase your question, or tap “Talk to a human” to reach our support team.';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Support chat assistant (#570). Answers platform questions from a curated
 * knowledge base, optionally phrased by an AI model grounded in that base,
 * logs every turn for training, and hands complex cases to the support team.
 */
@Injectable()
export class SupportChatService {
  private readonly logger = new Logger(SupportChatService.name);

  constructor(
    @InjectRepository(SupportChatMessage)
    private readonly messageRepository: Repository<SupportChatMessage>,
    @InjectRepository(SupportTicket)
    private readonly ticketRepository: Repository<SupportTicket>,
    private readonly emailService: EmailService,
  ) {}

  async reply(
    dto: SupportChatMessageDto,
    userId?: string,
  ): Promise<SupportChatReply> {
    const question = dto.message.trim();
    await this.log(dto.sessionId, userId, {
      role: SupportChatRole.USER,
      content: question,
    });

    let result: Omit<SupportChatReply, 'messageId'>;
    const matches = searchArticles(question);

    if (needsHuman(question)) {
      result = {
        answer: ESCALATION_REPLY,
        source: SupportAnswerSource.ESCALATION,
        topic: matches[0]?.article.id ?? null,
        confidence: 1,
        links: [],
        suggestEscalation: true,
      };
    } else {
      result =
        (await this.answerWithAi(question, dto.history ?? [], matches)) ??
        this.answerFromKnowledgeBase(matches);
    }

    const saved = await this.log(dto.sessionId, userId, {
      role: SupportChatRole.ASSISTANT,
      content: result.answer,
      source: result.source,
      topic: result.topic,
      confidence: result.confidence,
      suggestedEscalation: result.suggestEscalation,
    });

    return { messageId: saved.id, ...result };
  }

  async rate(dto: SupportFeedbackDto): Promise<{ ok: true }> {
    const message = await this.messageRepository.findOne({
      where: {
        id: dto.messageId,
        sessionId: dto.sessionId,
        role: SupportChatRole.ASSISTANT,
      },
    });
    if (!message) throw new NotFoundException('Message not found');
    message.helpful = dto.helpful;
    await this.messageRepository.save(message);
    return { ok: true };
  }

  async escalate(
    dto: SupportEscalationDto,
    userId?: string,
  ): Promise<{ ticketId: string; message: string }> {
    const ticket = await this.ticketRepository.save(
      this.ticketRepository.create({
        sessionId: dto.sessionId,
        userId: userId ?? null,
        email: dto.email ?? null,
        question: dto.question.trim(),
        pageUrl: dto.pageUrl ?? null,
      }),
    );

    const message = dto.email
      ? `Thanks — a member of our support team will reply to ${dto.email}. Your reference is ${ticket.id.slice(0, 8)}.`
      : `Thanks — your request was sent to our support team. Your reference is ${ticket.id.slice(0, 8)}.`;

    await this.log(dto.sessionId, userId, {
      role: SupportChatRole.ASSISTANT,
      content: message,
      source: SupportAnswerSource.ESCALATION,
      suggestedEscalation: true,
    });

    void this.notifySupportTeam(ticket);
    return { ticketId: ticket.id, message };
  }

  private answerFromKnowledgeBase(
    matches: ArticleMatch[],
  ): Omit<SupportChatReply, 'messageId'> {
    const best = matches[0];
    if (!best || best.score < MIN_ARTICLE_SCORE) {
      return {
        answer: FALLBACK_REPLY,
        source: SupportAnswerSource.FALLBACK,
        topic: null,
        confidence: 0,
        links: [],
        suggestEscalation: true,
      };
    }
    return {
      answer: best.article.answer,
      source: SupportAnswerSource.KNOWLEDGE_BASE,
      topic: best.article.id,
      confidence: best.score,
      links: best.article.links ?? [],
      suggestEscalation: false,
    };
  }

  /**
   * Asks the AI model for an answer grounded in the knowledge base. Returns
   * null when no model is configured or the call fails, so the knowledge base
   * answers instead.
   */
  private async answerWithAi(
    question: string,
    history: SupportChatHistoryItemDto[],
    matches: ArticleMatch[],
  ): Promise<Omit<SupportChatReply, 'messageId'> | null> {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) return null;

    const articles: SupportArticle[] = matches.length
      ? matches.map((match) => match.article)
      : SUPPORT_ARTICLES;
    const knowledge = articles
      .map((article) => `[${article.id}] ${article.title}\n${article.answer}`)
      .join('\n\n');

    const system =
      'You are the support assistant of Arbitra, a platform for rental agreements with on-chain escrow, payments and dispute resolution on Stellar. ' +
      'Answer ONLY using the knowledge below. Be brief (at most 4 sentences) and friendly. ' +
      'Never ask for passwords, secret keys or seed phrases. ' +
      'If the knowledge does not answer the question, or the question is about a specific account, transaction or dispute, set "confident" to false. ' +
      'Reply with JSON only: {"answer": string, "confident": boolean, "topic": string | null} where topic is the id of the article you used.\n\n' +
      `Knowledge:\n${knowledge}`;

    try {
      const response = await axios.post(
        'https://api.openai.com/v1/chat/completions',
        {
          model: process.env.SUPPORT_AI_MODEL || 'gpt-4o',
          temperature: 0.2,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: system },
            ...history.slice(-6).map((item) => ({
              role: item.role,
              content: item.content.slice(0, 2000),
            })),
            { role: 'user', content: question },
          ],
        },
        {
          headers: { Authorization: `Bearer ${apiKey}` },
          timeout: 15000,
        },
      );

      const parsed = JSON.parse(
        response.data.choices[0].message.content,
      ) as Partial<AiAnswer>;
      if (typeof parsed.answer !== 'string' || !parsed.answer.trim()) {
        return null;
      }

      const confident = parsed.confident === true;
      const article =
        SUPPORT_ARTICLES.find((item) => item.id === parsed.topic) ??
        matches[0]?.article;

      return {
        answer: parsed.answer.trim(),
        source: SupportAnswerSource.AI,
        topic: article?.id ?? null,
        confidence: confident ? Math.max(0.6, matches[0]?.score ?? 0.6) : 0.3,
        links: confident ? (article?.links ?? []) : [],
        suggestEscalation: !confident,
      };
    } catch (error) {
      this.logger.warn(
        `Support AI unavailable, using knowledge base: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return null;
    }
  }

  private async notifySupportTeam(ticket: SupportTicket): Promise<void> {
    const supportEmail = process.env.SUPPORT_EMAIL;
    if (!supportEmail) return;

    try {
      const transcript = await this.messageRepository.find({
        where: { sessionId: ticket.sessionId },
        order: { createdAt: 'ASC' },
        take: 30,
      });
      await this.emailService.sendNotificationEmail(
        supportEmail,
        `Support request ${ticket.id.slice(0, 8)}`,
        'support-escalation',
        {
          title: 'New support request from the chat widget',
          message: escapeHtml(
            `${ticket.question} — contact: ${ticket.email ?? 'not provided'}${
              ticket.pageUrl ? ` — page: ${ticket.pageUrl}` : ''
            }`,
          ),
          items: transcript.map((entry) =>
            escapeHtml(`${entry.role}: ${entry.content}`),
          ),
        },
      );
    } catch (error) {
      this.logger.error(
        `Failed to notify support about ticket ${ticket.id}`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  private log(
    sessionId: string,
    userId: string | undefined,
    entry: Partial<SupportChatMessage> & {
      role: SupportChatRole;
      content: string;
    },
  ): Promise<SupportChatMessage> {
    return this.messageRepository.save(
      this.messageRepository.create({
        sessionId,
        userId: userId ?? null,
        ...entry,
      }),
    );
  }
}
