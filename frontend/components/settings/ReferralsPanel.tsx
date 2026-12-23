'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { SettingsCard } from './SettingsCard';
import { apiClient } from '@/lib/api-client';
import { notify } from '@/components/ui/toast';
import { QrCode, qrCodeDataUrl } from '@/components/ui/QrCode';
import {
  REFERRAL_SHARE_MESSAGE,
  SOCIAL_SHARE_TARGETS,
  buildReferralLink,
  recordReferralShare,
  type ReferralChannel,
} from '@/lib/referrals';

interface ReferralRow {
  id: string;
  referredName: string;
  status: string;
  createdAt: string;
  rewardAmount: number;
}

interface ReferralStats {
  totalReferrals: number;
  completedReferrals: number;
  totalRewards: number;
  referrals: ReferralRow[];
}

interface ChannelAnalytics {
  channel: string;
  shares: number;
  clicks: number;
  clickThroughRate: number;
}

interface ShareAnalytics {
  shares: number;
  clicks: number;
  signups: number;
  clickThroughRate: number;
  conversionRate: number;
  byChannel: ChannelAnalytics[];
}

interface LeaderboardEntry {
  rank: number;
  displayName: string;
  completedReferrals: number;
  totalEarnings: number;
  isCurrentUser: boolean;
}

interface Leaderboard {
  optedIn: boolean;
  displayName: string | null;
  entries: LeaderboardEntry[];
}

const CHANNEL_LABELS: Record<string, string> = {
  link: 'Copied link',
  qr: 'QR code',
  native: 'Share sheet',
  email: 'Email',
  x: 'X',
  facebook: 'Facebook',
  linkedin: 'LinkedIn',
  whatsapp: 'WhatsApp',
  telegram: 'Telegram',
};

function asRecord(raw: unknown): Record<string, unknown> {
  return (raw && typeof raw === 'object' ? raw : {}) as Record<
    string,
    unknown
  >;
}

function toStats(raw: unknown): ReferralStats {
  const data = asRecord(raw);
  const rows = Array.isArray(data.referrals) ? data.referrals : [];
  return {
    totalReferrals: Number(data.totalReferrals) || 0,
    completedReferrals: Number(data.completedReferrals) || 0,
    totalRewards: Number(data.totalRewards) || 0,
    referrals: rows
      .filter(
        (row): row is Record<string, unknown> =>
          Boolean(row) && typeof row === 'object',
      )
      .map((row) => ({
        id: String(row.id ?? ''),
        referredName: String(row.referredName ?? 'Someone'),
        status: String(row.status ?? 'pending'),
        createdAt: String(row.createdAt ?? ''),
        rewardAmount: Number(row.rewardAmount) || 0,
      }))
      .filter((row) => row.id),
  };
}

function toAnalytics(raw: unknown): ShareAnalytics {
  const data = asRecord(raw);
  const channels = Array.isArray(data.byChannel) ? data.byChannel : [];
  return {
    shares: Number(data.shares) || 0,
    clicks: Number(data.clicks) || 0,
    signups: Number(data.signups) || 0,
    clickThroughRate: Number(data.clickThroughRate) || 0,
    conversionRate: Number(data.conversionRate) || 0,
    byChannel: channels.map((row) => {
      const item = asRecord(row);
      return {
        channel: String(item.channel ?? 'link'),
        shares: Number(item.shares) || 0,
        clicks: Number(item.clicks) || 0,
        clickThroughRate: Number(item.clickThroughRate) || 0,
      };
    }),
  };
}

function toLeaderboard(raw: unknown): Leaderboard {
  const data = asRecord(raw);
  const entries = Array.isArray(data.entries) ? data.entries : [];
  return {
    optedIn: Boolean(data.optedIn),
    displayName:
      typeof data.displayName === 'string' ? data.displayName : null,
    entries: entries.map((row, index) => {
      const item = asRecord(row);
      return {
        rank: Number(item.rank) || index + 1,
        displayName: String(item.displayName ?? 'Anonymous'),
        completedReferrals: Number(item.completedReferrals) || 0,
        totalEarnings: Number(item.totalEarnings) || 0,
        isCurrentUser: Boolean(item.isCurrentUser),
      };
    }),
  };
}

function formatAmount(value: number): string {
  return value.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

/** Referral link sharing (copy, QR, social, share sheet), analytics and leaderboard. */
export function ReferralsPanel() {
  const [code, setCode] = useState<string | null>(null);
  const [stats, setStats] = useState<ReferralStats | null>(null);
  const [analytics, setAnalytics] = useState<ShareAnalytics | null>(null);
  const [leaderboard, setLeaderboard] = useState<Leaderboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [canNativeShare, setCanNativeShare] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [savingOptIn, setSavingOptIn] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [codeResponse, statsResponse] = await Promise.all([
        apiClient.get<{ referralCode?: string | null }>('/referrals/code'),
        apiClient.get<unknown>('/referrals/stats'),
      ]);
      setCode(codeResponse.data?.referralCode ?? null);
      setStats(toStats(statsResponse.data));
    } catch {
      setError('We could not load your referral details.');
      setLoading(false);
      return;
    }

    // Analytics and leaderboard are secondary: show the panel without them.
    const [analyticsResult, leaderboardResult] = await Promise.allSettled([
      apiClient.get<unknown>('/referrals/analytics'),
      apiClient.get<unknown>('/referrals/leaderboard'),
    ]);
    if (analyticsResult.status === 'fulfilled') {
      setAnalytics(toAnalytics(analyticsResult.value.data));
    }
    if (leaderboardResult.status === 'fulfilled') {
      const board = toLeaderboard(leaderboardResult.value.data);
      setLeaderboard(board);
      setDisplayName(board.displayName ?? '');
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    setCanNativeShare(
      typeof navigator !== 'undefined' && typeof navigator.share === 'function',
    );
  }, []);

  const link = useMemo(() => (code ? buildReferralLink(code) : ''), [code]);
  const qrLink = useMemo(
    () => (code ? buildReferralLink(code, 'qr') : ''),
    [code],
  );

  const trackShare = (channel: ReferralChannel) => {
    void recordReferralShare(channel);
    setAnalytics((prev) => (prev ? { ...prev, shares: prev.shares + 1 } : prev));
  };

  const copyLink = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      trackShare('link');
      notify.success('Referral link copied');
    } catch {
      notify.error('Could not copy. Select the link and copy it manually.');
    }
  };

  const shareNative = async () => {
    if (!code || typeof navigator.share !== 'function') return;
    try {
      await navigator.share({
        title: 'Join me on Arbitra',
        text: REFERRAL_SHARE_MESSAGE,
        url: buildReferralLink(code, 'native'),
      });
      trackShare('native');
    } catch {
      // The user closed the share sheet.
    }
  };

  const downloadQr = () => {
    const url = qrCodeDataUrl(qrLink);
    if (!url) return;
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'arbitra-referral-qr.svg';
    anchor.click();
    trackShare('qr');
  };

  const saveOptIn = async (optedIn: boolean) => {
    setSavingOptIn(true);
    try {
      await apiClient.put('/referrals/leaderboard/opt-in', {
        optedIn,
        displayName: displayName.trim(),
      });
      notify.success(
        optedIn ? 'You joined the leaderboard' : 'You left the leaderboard',
      );
      const response = await apiClient.get<unknown>('/referrals/leaderboard');
      setLeaderboard(toLeaderboard(response.data));
    } catch {
      notify.error('Could not update your leaderboard preference.');
    } finally {
      setSavingOptIn(false);
    }
  };

  return (
    <SettingsCard
      title="Referrals"
      description="Share your link. You earn a reward when someone you refer completes their first rental."
    >
      {loading ? (
        <p role="status" className="text-sm text-neutral-200/60">
          Loading referral details…
        </p>
      ) : error ? (
        <div role="alert" className="text-sm text-red-300">
          {error}{' '}
          <button
            type="button"
            onClick={() => void load()}
            className="font-semibold underline"
          >
            Try again
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          {code ? (
            <section aria-labelledby="referral-share-heading" className="space-y-4">
              <h3
                id="referral-share-heading"
                className="text-sm font-medium text-white"
              >
                Your referral link
              </h3>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <input
                  readOnly
                  value={link}
                  aria-label="Referral link"
                  data-testid="referral-link"
                  onFocus={(e) => e.currentTarget.select()}
                  className="min-w-0 flex-1 rounded-xl border border-white/10 bg-white/5 px-4 py-2 font-mono text-sm text-white"
                />
                <button
                  type="button"
                  onClick={() => void copyLink()}
                  className="rounded-xl bg-brand-blue px-4 py-2 text-sm font-semibold text-white hover:bg-brand-blue-dark"
                >
                  Copy link
                </button>
              </div>
              <p className="text-xs text-neutral-200/60">
                Code:{' '}
                <code
                  data-testid="referral-code"
                  className="font-mono text-white"
                >
                  {code}
                </code>
              </p>

              <div className="flex flex-col gap-5 md:flex-row">
                <div className="flex flex-col items-center gap-2">
                  <div className="rounded-2xl bg-white p-3">
                    <QrCode
                      value={qrLink}
                      size={176}
                      label="QR code for your referral link"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={downloadQr}
                    className="text-xs font-semibold text-brand-accent underline"
                  >
                    Download QR code
                  </button>
                </div>

                <div className="flex-1 space-y-3">
                  <p className="text-sm text-neutral-200/80">
                    Scan the code with a phone camera, or share your link:
                  </p>
                  {canNativeShare && (
                    <button
                      type="button"
                      onClick={() => void shareNative()}
                      className="w-full rounded-xl bg-white/10 px-4 py-2 text-sm font-semibold text-white hover:bg-white/15 sm:w-auto"
                    >
                      Share…
                    </button>
                  )}
                  <div className="flex flex-wrap gap-2">
                    {SOCIAL_SHARE_TARGETS.map((target) => (
                      <a
                        key={target.channel}
                        href={target.href(
                          buildReferralLink(code, target.channel),
                        )}
                        target={target.channel === 'email' ? undefined : '_blank'}
                        rel="noopener noreferrer"
                        onClick={() => trackShare(target.channel)}
                        className="rounded-xl border border-white/10 px-3 py-2 text-sm font-semibold text-white hover:bg-white/5"
                      >
                        {target.label}
                      </a>
                    ))}
                  </div>
                </div>
              </div>
            </section>
          ) : (
            <p className="text-sm text-neutral-200/60">
              You do not have a referral code yet.
            </p>
          )}

          <dl className="grid gap-3 sm:grid-cols-3">
            {[
              ['Referrals', String(stats?.totalReferrals ?? 0)],
              ['Completed', String(stats?.completedReferrals ?? 0)],
              ['Earnings', formatAmount(stats?.totalRewards ?? 0)],
            ].map(([label, value]) => (
              <div
                key={label}
                className="rounded-xl border border-white/10 bg-white/5 px-4 py-3"
              >
                <dt className="text-xs text-neutral-200/60">{label}</dt>
                <dd className="mt-1 text-xl font-bold text-white">{value}</dd>
              </div>
            ))}
          </dl>

          {analytics && (
            <section aria-labelledby="referral-analytics-heading">
              <h3
                id="referral-analytics-heading"
                className="mb-2 text-sm font-medium text-white"
              >
                Share performance
              </h3>
              <dl className="grid gap-3 sm:grid-cols-4">
                {[
                  ['Shares', String(analytics.shares)],
                  ['Link clicks', String(analytics.clicks)],
                  ['Click-through rate', `${analytics.clickThroughRate}%`],
                  ['Click → signup', `${analytics.conversionRate}%`],
                ].map(([label, value]) => (
                  <div
                    key={label}
                    className="rounded-xl border border-white/10 bg-white/5 px-4 py-3"
                  >
                    <dt className="text-xs text-neutral-200/60">{label}</dt>
                    <dd className="mt-1 text-lg font-bold text-white">
                      {value}
                    </dd>
                  </div>
                ))}
              </dl>
              {analytics.byChannel.length > 0 && (
                <table className="mt-3 w-full text-left text-sm text-white">
                  <thead className="text-xs text-neutral-200/60">
                    <tr>
                      <th className="py-1 font-medium">Channel</th>
                      <th className="py-1 font-medium">Shares</th>
                      <th className="py-1 font-medium">Clicks</th>
                      <th className="py-1 font-medium">CTR</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/10">
                    {analytics.byChannel.map((row) => (
                      <tr key={row.channel}>
                        <td className="py-1.5">
                          {CHANNEL_LABELS[row.channel] ?? row.channel}
                        </td>
                        <td className="py-1.5">{row.shares}</td>
                        <td className="py-1.5">{row.clicks}</td>
                        <td className="py-1.5">{row.clickThroughRate}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          )}

          <section aria-labelledby="referral-list-heading">
            <h3
              id="referral-list-heading"
              className="mb-2 text-sm font-medium text-white"
            >
              People you referred
            </h3>
            {stats && stats.referrals.length > 0 ? (
              <ul className="divide-y divide-white/10">
                {stats.referrals.map((row) => (
                  <li
                    key={row.id}
                    className="flex items-center justify-between py-2 text-sm text-white"
                  >
                    <span>{row.referredName}</span>
                    <span className="flex items-center gap-2">
                      {row.rewardAmount > 0 && (
                        <span className="text-xs text-emerald-300">
                          +{formatAmount(row.rewardAmount)}
                        </span>
                      )}
                      <span className="rounded-full bg-white/10 px-2 py-0.5 text-xs capitalize">
                        {row.status.toLowerCase()}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-neutral-200/60">No referrals yet.</p>
            )}
          </section>

          {leaderboard && (
            <section aria-labelledby="referral-leaderboard-heading">
              <h3
                id="referral-leaderboard-heading"
                className="mb-2 text-sm font-medium text-white"
              >
                Top referrers
              </h3>
              <div className="mb-3 flex flex-col gap-2 rounded-xl border border-white/10 bg-white/5 p-3 sm:flex-row sm:items-center">
                <input
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  maxLength={80}
                  placeholder="Display name (optional)"
                  aria-label="Leaderboard display name"
                  className="min-w-0 flex-1 rounded-lg border border-white/10 bg-transparent px-3 py-1.5 text-sm text-white"
                />
                <button
                  type="button"
                  disabled={savingOptIn}
                  onClick={() => void saveOptIn(!leaderboard.optedIn)}
                  className="rounded-lg border border-white/10 px-3 py-1.5 text-sm font-semibold text-white hover:bg-white/5 disabled:opacity-60"
                >
                  {leaderboard.optedIn
                    ? 'Leave leaderboard'
                    : 'Show me on the leaderboard'}
                </button>
              </div>
              <p className="mb-2 text-xs text-neutral-200/60">
                Only people who opt in are listed. Your name and earnings stay
                private unless you join.
              </p>
              {leaderboard.entries.length > 0 ? (
                <ol className="divide-y divide-white/10">
                  {leaderboard.entries.map((entry) => (
                    <li
                      key={`${entry.rank}-${entry.displayName}`}
                      className={`flex items-center justify-between py-2 text-sm ${
                        entry.isCurrentUser ? 'text-brand-accent' : 'text-white'
                      }`}
                    >
                      <span>
                        <span className="mr-2 inline-block w-6 font-bold">
                          #{entry.rank}
                        </span>
                        {entry.displayName}
                        {entry.isCurrentUser ? ' (you)' : ''}
                      </span>
                      <span className="text-xs text-neutral-200/80">
                        {entry.completedReferrals} completed ·{' '}
                        {formatAmount(entry.totalEarnings)} earned
                      </span>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="text-sm text-neutral-200/60">
                  No one is on the leaderboard yet.
                </p>
              )}
            </section>
          )}
        </div>
      )}
    </SettingsCard>
  );
}
