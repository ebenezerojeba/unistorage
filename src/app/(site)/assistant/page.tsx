import type { Metadata } from "next";
import Link from "next/link";
import { Sparkles } from "lucide-react";
import { AiChat } from "@/components/ai/ai-chat";
import { Alert } from "@/components/ui/feedback";
import { Button } from "@/components/ui/button";
import { requirePageUser } from "@/modules/auth/session";
import { aiStatus } from "@/modules/ai/usage";

export const metadata: Metadata = {
  title: "Storage assistant",
  description: "Describe what you need to store and get matched with verified storage that has space for your dates.",
  robots: { index: false },
};

export default async function AssistantPage() {
  await requirePageUser(undefined, "/assistant");
  const status = await aiStatus();
  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight sm:text-3xl">
        <Sparkles className="size-6 text-primary" aria-hidden /> Storage assistant
      </h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Tell it what you&apos;re storing, where and for how long. It searches verified listings with free space and checks prices the same way checkout does. It can&apos;t book or take payment: you
        always review and pay at checkout.
      </p>
      <div className="mt-6">
        {status.available ? (
          <AiChat
            endpoint="/api/ai/assistant"
            intro="Hi! What do you need to store, and where?"
            placeholder="e.g. 3 suitcases and a fridge near UNILAG from 20 Dec for 2 months"
            suggestions={["I need to store 2 suitcases near UNILAG for the holidays", "Cheapest storage in Yaba for 5 boxes for 3 months", "Storage with pickup in Ikeja for a few pieces of furniture"]}
          />
        ) : (
          <Alert tone="info" title="The assistant isn't available right now">
            {status.message}{" "}
            <Button asChild variant="link" size="sm" className="h-auto p-0">
              <Link href="/search">Search storage instead</Link>
            </Button>
          </Alert>
        )}
      </div>
      <p className="mt-4 text-xs text-muted-foreground">
        Your messages are sent to our AI provider (OpenAI) to answer you and aren&apos;t stored by STORESPACE. Don&apos;t share passwords, card details or ID numbers. See our{" "}
        <Link href="/privacy" className="underline">
          privacy policy
        </Link>
        .
      </p>
    </div>
  );
}
