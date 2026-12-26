"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Button, Modal } from "@/components/ui";
import { pwaCopy } from "@/lib/copy/pwa";
import { browserIpadCanInstall, browserStandalone } from "@/lib/pwa/install";

/** Chrome and Edge's install event; not in the DOM lib. */
type InstallPromptEvent = Event & { prompt: () => Promise<void> };

const noSubscribe = () => () => {};

/**
 * The POS menu's install entry (spec 007 AC 28): "Install app" where the browser fires `beforeinstallprompt`,
 * "Add to Home Screen" with the Share hint on iPad Safari, and nothing once the app runs standalone.
 */
export function InstallApp() {
  const standalone = useSyncExternalStore(noSubscribe, browserStandalone, () => true);
  const ipad = useSyncExternalStore(noSubscribe, browserIpadCanInstall, () => false);
  const [prompt, setPrompt] = useState<InstallPromptEvent | null>(null);
  const [hint, setHint] = useState(false);
  const [installed, setInstalled] = useState(false);

  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setPrompt(e as InstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setPrompt(null);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (standalone || installed) return null;
  if (prompt) {
    return (
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          void prompt.prompt().finally(() => setPrompt(null));
        }}
      >
        {pwaCopy.install.button}
      </Button>
    );
  }
  if (!ipad) return null;
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setHint(true)}>
        {pwaCopy.install.iosButton}
      </Button>
      <Modal open={hint} onClose={() => setHint(false)} title={pwaCopy.install.iosHintTitle}>
        <p className="mb-4 text-body text-ink-muted">{pwaCopy.install.iosHint}</p>
        <div className="flex justify-end">
          <Button onClick={() => setHint(false)}>{pwaCopy.install.close}</Button>
        </div>
      </Modal>
    </>
  );
}
