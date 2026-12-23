'use client';

import { useEffect } from 'react';
import {
  REFERRAL_CHANNEL_PARAM,
  REFERRAL_CODE_PARAM,
  REFERRAL_CODE_STORAGE_KEY,
  isReferralChannel,
  recordReferralClick,
} from '@/lib/referrals';

const TRACKED_PREFIX = 'arbitra_referral_click_';

/**
 * Records a click when the app is opened from a referral link
 * (`?ref=CODE&ch=channel`) and keeps the code for signup.
 * Each code is counted once per browser session.
 */
export function ReferralClickTracker() {
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get(REFERRAL_CODE_PARAM)?.trim();
    if (!code || !/^[A-Za-z0-9]{4,32}$/.test(code)) return;

    const channelParam = params.get(REFERRAL_CHANNEL_PARAM);
    const channel = isReferralChannel(channelParam) ? channelParam : 'link';

    try {
      window.localStorage.setItem(REFERRAL_CODE_STORAGE_KEY, code);
      const trackedKey = `${TRACKED_PREFIX}${code}`;
      if (window.sessionStorage.getItem(trackedKey)) return;
      window.sessionStorage.setItem(trackedKey, '1');
    } catch {
      // Storage can be unavailable (private mode); still count the click.
    }

    void recordReferralClick(code, channel);
  }, []);

  return null;
}
