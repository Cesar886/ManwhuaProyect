"use client";

import { useEffect, useState } from 'react';
import Link from 'next/link';
import styles from './ReadingPremiumPrompt.module.css';

const FIRST_DELAY = 90_000;
const MAX_PROMPTS_PER_SESSION = 4;
const CLOSE_COOLDOWN = 24 * 60 * 60 * 1_000;

export default function ReadingPremiumPrompt({ lang = 'es', user, isAdmin = false, chapterKey }) {
  const [open, setOpen] = useState(false);

  const isPremium = Boolean(user?.isPremium || user?.is_premium || user?.premium || user?.vip || user?.isVip);

  useEffect(() => {
    if (isPremium || isAdmin || !chapterKey || typeof window === 'undefined') return undefined;

    let eligibilityTimer;
    let idleTimer;
    let mounted = true;
    let eligible = false;
    let lastScrollAt = Date.now();
    const chapterStorage = `reading-premium-prompts:chapter:v3:${chapterKey}`;
    const sessionStorageKey = 'reading-premium-prompts:session-count:v3';
    const cooldownKey = 'reading-premium-prompts:closed-until:v3';
    const chapterShown = window.sessionStorage.getItem(chapterStorage) === '1';
    const sessionCount = Number.parseInt(window.sessionStorage.getItem(sessionStorageKey) || '0', 10);
    const closedUntil = Number.parseInt(window.localStorage.getItem(cooldownKey) || '0', 10);
    const count = Number.isFinite(sessionCount) ? sessionCount : 0;
    const showWhenReaderStops = () => {
      if (!mounted || !eligible || document.visibilityState !== 'visible') return;
      const scrollable = document.documentElement.scrollHeight - window.innerHeight;
      const scrollRatio = scrollable > 0 ? window.scrollY / scrollable : 0;
      if (scrollRatio < 0.75 && Date.now() - lastScrollAt < 2_000) return;
      eligible = false;
      window.sessionStorage.setItem(chapterStorage, '1');
      window.sessionStorage.setItem(sessionStorageKey, String(count + 1));
      setOpen(true);
    };
    const onScroll = () => {
      lastScrollAt = Date.now();
      window.clearTimeout(idleTimer);
      idleTimer = window.setTimeout(showWhenReaderStops, 2_000);
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') idleTimer = window.setTimeout(showWhenReaderStops, 2_000);
    };
    if (!chapterShown && count < MAX_PROMPTS_PER_SESSION && closedUntil <= Date.now()) {
      eligibilityTimer = window.setTimeout(() => {
        eligible = true;
        idleTimer = window.setTimeout(showWhenReaderStops, 2_000);
      }, FIRST_DELAY);
    }
    window.addEventListener('scroll', onScroll, { passive: true });
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      mounted = false;
      window.clearTimeout(eligibilityTimer);
      window.clearTimeout(idleTimer);
      window.removeEventListener('scroll', onScroll);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [chapterKey, isAdmin, isPremium]);

  if (isPremium || isAdmin || !open) return null;
  const closePrompt = () => {
    setOpen(false);
    window.localStorage.setItem('reading-premium-prompts:closed-until:v3', String(Date.now() + CLOSE_COOLDOWN));
  };

  const isEnglish = lang === 'en';
  return (
    <div className={styles.overlay} role="presentation" onClick={closePrompt}>
      <aside className={styles.modal} role="dialog" aria-modal="true" aria-labelledby="reading-premium-title" onClick={(event) => event.stopPropagation()}>
        <button className={styles.close} type="button" aria-label={isEnglish ? 'Close' : 'Cerrar'} onClick={closePrompt}>×</button>
        <div className={styles.icon} aria-hidden="true">♛</div>
        <div className={styles.copy}>
          <h2 id="reading-premium-title">{isEnglish ? 'Unlock Premium mode' : 'Desbloquea el modo Premium'}</h2>
          <p>{isEnglish ? 'No ads or pop-ups while you read.' : 'Sin anuncios ni ventanas emergentes mientras lees.'}</p>
        </div>
        <Link className={styles.cta} href="/vip" onClick={closePrompt}>
          {isEnglish ? '✦ Go VIP · from $3' : '✦ Hazte VIP · desde $3'}
        </Link>
      </aside>
    </div>
  );
}
