/**
 * Curated answers for the support chat (#570). The chat matches questions
 * against these articles first, and gives them to the AI model as the only
 * source of truth so it does not invent platform rules.
 */
export interface SupportArticle {
  id: string;
  title: string;
  keywords: string[];
  answer: string;
  /** Pages the user can open to act on the answer. */
  links?: Array<{ label: string; href: string }>;
}

export const SUPPORT_ARTICLES: SupportArticle[] = [
  {
    id: 'escrow-how-it-works',
    title: 'How escrow works',
    keywords: [
      'escrow',
      'deposit',
      'held',
      'hold',
      'release',
      'funds',
      'smart contract',
      'locked',
    ],
    answer:
      'When you start an agreement, the payment is locked in a Soroban smart contract on Stellar instead of going straight to the other party. ' +
      'The funds stay there until the agreed conditions are met: both parties confirm, a milestone is approved, or the escrow timeout passes. ' +
      'Then the contract releases them automatically. If something goes wrong, either party can open a dispute and the funds stay locked until an arbiter decides.',
    links: [
      { label: 'Your escrows', href: '/user/escrow' },
      { label: 'Create an escrow', href: '/user/escrow/new' },
    ],
  },
  {
    id: 'escrow-timeout',
    title: 'Escrow timeouts and refunds',
    keywords: ['timeout', 'expire', 'expired', 'refund', 'deadline', 'cancel'],
    answer:
      'Every escrow has a timeout. If the agreement is not completed or disputed before it, the depositor can reclaim the funds from the escrow page. ' +
      'An escrow cannot be cancelled one-sidedly once the other party has accepted; ask them to agree to the cancellation or open a dispute.',
    links: [{ label: 'Your escrows', href: '/user/escrow' }],
  },
  {
    id: 'dispute-process',
    title: 'The dispute process',
    keywords: [
      'dispute',
      'arbiter',
      'arbitration',
      'disagree',
      'complaint',
      'evidence',
      'appeal',
      'vote',
    ],
    answer:
      'To open a dispute, go to Disputes → New dispute, choose the agreement and describe the issue. ' +
      'Upload evidence such as photos, receipts and messages. Independent arbiters review the case and vote; the escrowed funds are then released according to the decision. ' +
      'You can follow every step on the dispute page, and you can appeal a decision within the appeal window shown there.',
    links: [
      { label: 'Your disputes', href: '/user/disputes' },
      { label: 'Open a dispute', href: '/user/disputes/new' },
    ],
  },
  {
    id: 'dispute-timeline',
    title: 'How long disputes take',
    keywords: ['how long', 'duration', 'when', 'timeline', 'waiting', 'slow'],
    answer:
      'Most disputes are decided within a few days once both parties have submitted evidence. ' +
      'Each stage has a timeout, so a dispute cannot stay open forever: if a party does not respond in time the case moves on without them. ' +
      'The current stage and its deadline are shown on the dispute page.',
    links: [{ label: 'Your disputes', href: '/user/disputes' }],
  },
  {
    id: 'payments',
    title: 'Payments and rent',
    keywords: [
      'payment',
      'pay',
      'rent',
      'invoice',
      'transaction',
      'usdc',
      'xlm',
      'paid',
      'receipt',
    ],
    answer:
      'Payments are made in USDC or XLM through your connected Stellar wallet. ' +
      'Each payment is recorded on-chain, and you can see its status and receipt under Transactions. ' +
      'Rent can be paid per period; you get reminders before each due date if notifications are on.',
    links: [{ label: 'Transactions', href: '/user/transactions' }],
  },
  {
    id: 'fees',
    title: 'Fees',
    keywords: ['fee', 'fees', 'cost', 'charge', 'commission', 'price'],
    answer:
      'Arbitra charges a small platform fee on escrowed amounts, shown before you confirm any payment. ' +
      'Stellar network fees are a fraction of a cent. Arbiters are paid from the dispute fee, which is only charged when a dispute is opened.',
  },
  {
    id: 'wallet',
    title: 'Connecting a wallet',
    keywords: ['wallet', 'freighter', 'connect', 'stellar', 'address', 'sign'],
    answer:
      'Arbitra works with Stellar wallets such as Freighter. Use the Connect wallet button in the header, approve the connection in your wallet, and sign transactions when asked. ' +
      'We never see or store your secret key.',
    links: [{ label: 'Wallet', href: '/user/wallet' }],
  },
  {
    id: 'cosigner',
    title: 'Co-signers (guarantors)',
    keywords: ['co-signer', 'cosigner', 'guarantor', 'co signer', 'guarantee'],
    answer:
      'If a landlord asks for a guarantor, add your co-signer’s email on the agreement page. ' +
      'They get an email invite, review the same agreement and sign it with the e-signature tool. ' +
      'Everyone on the agreement can see whether the co-signature is pending or signed.',
    links: [{ label: 'Agreements', href: '/user/agreements' }],
  },
  {
    id: 'account-security',
    title: 'Account security',
    keywords: [
      'password',
      'mfa',
      '2fa',
      'two-factor',
      'login',
      'locked out',
      'security',
    ],
    answer:
      'You can change your password and turn on two-factor authentication under Settings → Security. ' +
      'If you cannot sign in, use “Forgot password” on the login page.',
    links: [{ label: 'Security settings', href: '/settings#security' }],
  },
  {
    id: 'notifications',
    title: 'Notification settings',
    keywords: ['notification', 'email', 'sms', 'push', 'quiet', 'digest'],
    answer:
      'Under Settings → Notifications you choose, for each event type, which channels (email, SMS, push) notify you at each urgency level. ' +
      'You can also set quiet hours and get non-critical emails as an hourly or daily digest.',
    links: [
      { label: 'Notification settings', href: '/settings#notifications' },
    ],
  },
];

/**
 * Questions that always go to a human: account-specific money problems,
 * security incidents and legal matters.
 */
export const ESCALATION_PATTERNS: RegExp[] = [
  /\b(talk|speak|chat|connect)\b.*\b(human|person|agent|someone|representative|support)\b/i,
  /\b(human|real person|representative)\b/i,
  /\b(hack(ed)?|stolen|scam(med)?|fraud|phish(ing)?|compromised)\b/i,
  /\b(lawyer|legal action|lawsuit|sue|court|police)\b/i,
  /\b(missing|lost|disappeared|wrong)\b.*\b(funds?|money|payment|deposit)\b/i,
  /\b(funds?|money|payment|deposit)\b.*\b(missing|lost|disappeared|stuck)\b/i,
  /\b(delete|close) my account\b/i,
];

function normalize(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9\s-]/g, ' ');
}

export interface ArticleMatch {
  article: SupportArticle;
  /** 0–1 share of matched keywords, boosted for multiple hits. */
  score: number;
}

/** Best-matching articles for a question, highest score first. */
export function searchArticles(question: string, limit = 3): ArticleMatch[] {
  const text = ` ${normalize(question)} `;
  return SUPPORT_ARTICLES.map((article) => {
    const hits = article.keywords.filter((keyword) =>
      text.includes(` ${keyword}`),
    ).length;
    const score = hits === 0 ? 0 : Math.min(1, 0.45 + hits * 0.2);
    return { article, score };
  })
    .filter((match) => match.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

export function needsHuman(question: string): boolean {
  return ESCALATION_PATTERNS.some((pattern) => pattern.test(question));
}
