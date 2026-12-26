"use client";

import { useState } from "react";
import { Badge, Button, AlertIcon } from "@/components/ui";
import { pwaCopy } from "@/lib/copy/pwa";
import type { QueueItem } from "@/lib/offline/types";
import { useOffline } from "./OfflineProvider";

const copy = pwaCopy.attention;

/**
 * "Needs attention" (spec 007 AC 35): every change the server refused, with its message, and what the waiter can do.
 * A table opened on another device offers "Add to that order" and "Discard"; the rest "Retry" and "Discard". Discarding
 * an open item takes the changes that depend on it, after a confirm that says how many. Nothing is dropped silently.
 */
export function NeedsAttention({ onClose }: { onClose: () => void }) {
  const offline = useOffline();
  const [confirming, setConfirming] = useState<string | null>(null);
  const items = offline.items.filter((i) => i.state === "attention");

  if (items.length === 0) {
    return (
      <div className="flex justify-end">
        <Button onClick={onClose}>{copy.close}</Button>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <p className="text-body text-ink-muted">{copy.intro}</p>
      <ul className="flex max-h-[60dvh] flex-col gap-3 overflow-y-auto" aria-label={copy.title}>
        {items.map((item) => (
          <AttentionCard
            key={item.key}
            item={item}
            confirming={confirming === item.key}
            onAsk={() => setConfirming(item.key)}
            onKeep={() => setConfirming(null)}
          />
        ))}
      </ul>
      <div className="flex justify-end">
        <Button variant="outline" onClick={onClose}>
          {copy.close}
        </Button>
      </div>
    </div>
  );
}

function AttentionCard({
  item,
  confirming,
  onAsk,
  onKeep,
}: {
  item: QueueItem;
  confirming: boolean;
  onAsk: () => void;
  onKeep: () => void;
}) {
  const offline = useOffline();
  const problem = item.problem;
  const elsewhere = problem?.kind === "elsewhere";
  const heading = elsewhere
    ? copy.elsewhere(item.tableLabel)
    : problem?.kind === "old"
      ? copy.older
      : (problem?.message ?? copy.serverRefused);
  const count = offline.discardCount(item.key);
  const discard = () => {
    if (item.action === "openOrder" && count > 1) onAsk();
    else void offline.discard(item.key);
  };

  return (
    <li
      data-testid="attention-item"
      className="flex flex-col gap-2 rounded-card border border-line bg-surface p-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="warning" icon={<AlertIcon size={14} />}>
          {copy.table(item.tableLabel)}
        </Badge>
        <span className="text-body-sm text-ink-muted">{copy.action[item.action]}</span>
      </div>
      <p className="text-body font-medium text-ink">{heading}</p>
      {problem?.kind === "old" ? (
        <p className="text-body-sm text-ink-muted">{copy.olderHint}</p>
      ) : null}
      {confirming ? (
        <div
          role="group"
          aria-label={copy.confirmDiscard(count, item.tableLabel)}
          className="flex flex-col gap-2"
        >
          <p className="text-body-sm text-ink">{copy.confirmDiscard(count, item.tableLabel)}</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="danger" size="sm" onClick={() => void offline.discard(item.key)}>
              {copy.confirm}
            </Button>
            <Button variant="outline" size="sm" onClick={onKeep}>
              {copy.keep}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {elsewhere ? (
            <Button size="sm" onClick={() => void offline.addToThatOrder(item.key)}>
              {copy.addToThat}
            </Button>
          ) : (
            <Button size="sm" onClick={() => void offline.retry(item.key)}>
              {copy.retry}
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={discard}>
            {copy.discard}
          </Button>
        </div>
      )}
    </li>
  );
}
