"use client";

import { createPortal } from "react-dom";
import { Download, X } from "lucide-react";
import { useEffect, useState } from "react";

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
};

const DISMISSED_UNTIL_KEY = "neubench-install-dismissed-until";
const DISMISS_FOR_MS = 7 * 24 * 60 * 60 * 1000;

function isStandalone(): boolean {
  const mediaStandalone = window.matchMedia("(display-mode: standalone)").matches;
  const iosStandalone = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return mediaStandalone || iosStandalone;
}

function isIos(): boolean {
  return /iphone|ipad|ipod/i.test(window.navigator.userAgent);
}

export function PwaInstallPrompt({ slot }: { slot: HTMLElement | null }) {
  const [installEvent, setInstallEvent] = useState<InstallPromptEvent | null>(null);
  const [isMobile, setIsMobile] = useState(false);
  const [visible, setVisible] = useState(false);
  const [iosInstall, setIosInstall] = useState(false);

  useEffect(() => {
    if (isStandalone()) return;

    const mobile = window.matchMedia("(max-width: 1080px)");
    const syncSlot = () => setIsMobile(mobile.matches);
    const frame = requestAnimationFrame(syncSlot);
    mobile.addEventListener("change", syncSlot);
    let timer = 0;
    let dismissed = false;
    try {
      const dismissedUntil = Number(window.localStorage.getItem(DISMISSED_UNTIL_KEY) || 0);
      dismissed = dismissedUntil > Date.now();
    } catch {
      // Storage may be unavailable in a private browsing context.
    }

    const handleBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      setInstallEvent(event as InstallPromptEvent);
      syncSlot();
      if (!dismissed && !mobile.matches) timer = window.setTimeout(() => setVisible(true), 60000);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);

    // Safari does not expose beforeinstallprompt, so give iOS users the
    // platform-specific Add to Home Screen instruction instead.
    if (isIos()) timer = window.setTimeout(() => {syncSlot(); setIosInstall(true);}, 300);

    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      mobile.removeEventListener("change", syncSlot);
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    };
  }, []);

  const dismiss = () => {
    setVisible(false);
    try {
      window.localStorage.setItem(DISMISSED_UNTIL_KEY, String(Date.now() + DISMISS_FOR_MS));
    } catch {
      // The prompt can still be dismissed for the current session.
    }
  };

  const install = async () => {
    if (!installEvent) return;
    await installEvent.prompt();
    await installEvent.userChoice;
    setVisible(false);
    setInstallEvent(null);
  };

  if (isMobile) {
    if (!slot || (!iosInstall && !installEvent)) return null;
    return createPortal(iosInstall
      ? <p>Install NeuBench with Share → Add to Home Screen.</p>
      : <button type="button" onClick={() => void install()}>Install NeuBench</button>, slot);
  }
  if (!visible) return null;

  return (
    <aside className="pwa-install-prompt" role="dialog" aria-label="Install NeuBench">
      <div className="pwa-install-icon" aria-hidden="true"><Download size={18} /></div>
      <div className="pwa-install-copy">
        <strong>Install NeuBench</strong>
        <span>{iosInstall ? "Tap Share, then Add to Home Screen." : "Keep the AI intelligence index one tap away."}</span>
      </div>
      {!iosInstall && installEvent ? (
        <button className="pwa-install-action" type="button" onClick={() => void install()}>Install</button>
      ) : null}
      <button className="pwa-install-dismiss" type="button" onClick={dismiss} aria-label="Dismiss install prompt" title="Not now"><X size={16} /></button>
    </aside>
  );
}
