"use client";

import * as React from "react";
import Link from "next/link";
import Image from "next/image";
import { ArrowRight, Loader2, MapPin, RotateCcw, Send, Sparkles, Star } from "lucide-react";
import { api, ApiError } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Textarea } from "@/components/ui/input";

type Card = {
  listingId: string;
  slug: string;
  title: string;
  photoUrl?: string;
  provider: string;
  place: string;
  fromPrice: string | null;
  freeUnits: number | null;
  rating: { average: number; count: number };
  why: string;
  reasons: string[];
};
type Quote = {
  listingId: string;
  listingTitle: string;
  lines: { name: string; quantity: number; total: string }[];
  period: string;
  total: string;
  firstCharge: string;
  logistics: string | null;
  bookable: boolean;
  problems: string[];
  checkoutUrl: string | null;
};
type Reply = {
  reply: string;
  followUpQuestion?: string | null;
  recommendations?: Card[];
  quotes?: Quote[];
  links?: { label: string; href: string }[];
  notice: string;
};
type Turn = { role: "user"; content: string } | { role: "assistant"; content: string; data: Reply };

const MAX_HISTORY = 15;

/**
 * Chat UI for the AI assistants. Listing cards, quotes and links come from
 * the server's verified data, not from the model's text. The history sent
 * back is text only; the server re-checks every fact on each turn.
 */
export function AiChat({ endpoint, intro, suggestions, placeholder }: { endpoint: string; intro: string; suggestions: string[]; placeholder: string }) {
  const [turns, setTurns] = React.useState<Turn[]>([]);
  const [text, setText] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<{ message: string; retry: boolean }>();
  const endRef = React.useRef<HTMLDivElement>(null);
  const inputRef = React.useRef<HTMLTextAreaElement>(null);

  React.useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [turns, busy]);

  async function send(content: string, history = turns) {
    const message = content.trim();
    if (!message || busy) return;
    const next: Turn[] = [...history, { role: "user", content: message }];
    setTurns(next);
    setText("");
    setError(undefined);
    setBusy(true);
    try {
      const messages = next.slice(-MAX_HISTORY).map((t) => ({ role: t.role, content: t.role === "assistant" ? [t.content, t.data.followUpQuestion].filter(Boolean).join("\n\n").slice(0, 1500) : t.content }));
      const data = await api<Reply>(endpoint, { body: { messages } });
      setTurns([...next, { role: "assistant", content: data.reply, data }]);
    } catch (err) {
      const retry = !(err instanceof ApiError) || err.status >= 500 || err.status === 429;
      setError({ message: err instanceof Error ? err.message : "Something went wrong", retry });
      setTurns(history);
      setText(message);
    } finally {
      setBusy(false);
      inputRef.current?.focus();
    }
  }

  return (
    <div className="flex min-h-[28rem] flex-col rounded-xl border bg-card">
      <div className="flex-1 space-y-4 p-4" aria-live="polite" aria-busy={busy}>
        {turns.length === 0 && (
          <div className="space-y-3">
            <p className="flex items-start gap-2 text-sm text-muted-foreground">
              <Sparkles className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
              {intro}
            </p>
            <div className="flex flex-wrap gap-2">
              {suggestions.map((s) => (
                <Button key={s} type="button" variant="outline" size="sm" className="h-auto whitespace-normal py-1.5 text-left" onClick={() => void send(s)}>
                  {s}
                </Button>
              ))}
            </div>
          </div>
        )}
        {turns.map((t, i) =>
          t.role === "user" ? (
            <div key={i} className="flex justify-end">
              <p className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-sm bg-primary px-3 py-2 text-sm text-primary-foreground">{t.content}</p>
            </div>
          ) : (
            <AssistantTurn key={i} data={t.data} onAnswer={() => inputRef.current?.focus()} />
          ),
        )}
        {busy && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
            <Loader2 className="size-4 animate-spin" aria-hidden /> Checking live listings and prices…
          </p>
        )}
        {error && (
          <Alert tone="error">
            <span>{error.message}</span>
            {error.retry && (
              <Button type="button" variant="link" size="sm" className="ml-1 h-auto p-0" onClick={() => void send(text)}>
                <RotateCcw className="size-3" aria-hidden /> Try again
              </Button>
            )}
          </Alert>
        )}
        <div ref={endRef} />
      </div>
      <form
        className="flex items-end gap-2 border-t p-3"
        onSubmit={(e) => {
          e.preventDefault();
          void send(text);
        }}
      >
        <label htmlFor="ai-chat-input" className="sr-only">
          Your message
        </label>
        <Textarea
          id="ai-chat-input"
          ref={inputRef}
          rows={2}
          maxLength={1500}
          value={text}
          placeholder={placeholder}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void send(text);
            }
          }}
          className="min-h-0 resize-none"
        />
        <Button type="submit" size="icon" loading={busy} disabled={!text.trim()} aria-label="Send">
          <Send className="size-4" aria-hidden />
        </Button>
      </form>
    </div>
  );
}

function AssistantTurn({ data, onAnswer }: { data: Reply; onAnswer: () => void }) {
  return (
    <div className="space-y-3">
      <div className="max-w-[95%] space-y-2 rounded-2xl rounded-bl-sm bg-muted px-3 py-2 text-sm">
        <p className="whitespace-pre-wrap">{data.reply}</p>
        {data.followUpQuestion && (
          <button type="button" className="text-left font-medium text-primary hover:underline" onClick={onAnswer}>
            {data.followUpQuestion}
          </button>
        )}
      </div>
      {!!data.recommendations?.length && (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {data.recommendations.map((c) => (
            <li key={c.listingId} className="overflow-hidden rounded-xl border bg-background">
              {c.photoUrl && (
                <div className="relative aspect-[16/9] bg-muted">
                  <Image src={c.photoUrl} alt="" fill sizes="(min-width: 1024px) 300px, (min-width: 640px) 50vw, 100vw" className="object-cover" />
                </div>
              )}
              <div className="space-y-1.5 p-3 text-sm">
                <p className="font-medium leading-tight">{c.title}</p>
                <p className="flex items-center gap-1 text-xs text-muted-foreground">
                  <MapPin className="size-3" aria-hidden /> {c.place} · {c.provider}
                </p>
                <p className="flex flex-wrap gap-x-3 text-xs">
                  {c.fromPrice && <span className="font-medium">{c.fromPrice}</span>}
                  {c.freeUnits != null && <span>{c.freeUnits} free for your dates</span>}
                  {c.rating.count > 0 && (
                    <span className="inline-flex items-center gap-0.5">
                      <Star className="size-3 fill-amber-400 text-amber-400" aria-hidden /> {c.rating.average.toFixed(1)} ({c.rating.count})
                    </span>
                  )}
                </p>
                <p className="text-muted-foreground">{c.why}</p>
                <Link href={`/storage/${c.slug}`} className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
                  View and book <ArrowRight className="size-3" aria-hidden />
                </Link>
              </div>
            </li>
          ))}
        </ul>
      )}
      {data.quotes?.map((q, i) => (
        <div key={`${q.listingId}-${i}`} className="max-w-md space-y-1 rounded-xl border bg-background p-3 text-sm">
          <p className="font-medium">Price check: {q.listingTitle}</p>
          <p className="text-xs text-muted-foreground">{q.period}</p>
          {q.lines.map((l) => (
            <p key={l.name} className="flex justify-between gap-2">
              <span>
                {l.quantity} × {l.name}
              </span>
              <span className="tabular-nums">{l.total}</span>
            </p>
          ))}
          {q.logistics && (
            <p className="flex justify-between gap-2">
              <span>Transport</span>
              <span className="tabular-nums">{q.logistics}</span>
            </p>
          )}
          <p className="flex justify-between gap-2 border-t pt-1 font-semibold">
            <span>Total</span>
            <span className="tabular-nums">{q.total}</span>
          </p>
          {q.problems.map((p) => (
            <p key={p} className="text-xs text-destructive">
              {p}
            </p>
          ))}
          {q.checkoutUrl && (
            <Button asChild size="sm" className="mt-1">
              <Link href={q.checkoutUrl}>Continue to checkout</Link>
            </Button>
          )}
          <p className="text-xs text-muted-foreground">Nothing is booked or held until you pay at checkout.</p>
        </div>
      ))}
      {!!data.links?.length && (
        <div className="flex flex-wrap gap-2">
          {data.links.map((l) => (
            <Button key={l.href} asChild variant="outline" size="sm">
              <Link href={l.href}>{l.label}</Link>
            </Button>
          ))}
        </div>
      )}
      <p className="text-xs text-muted-foreground">{data.notice}</p>
    </div>
  );
}
