import { QueryErrorNotice } from "@/components/query-state-notice";
import { useAuth } from "@/lib/auth-context";
import { pagedRows } from "@/lib/paged-select";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { compactChatHistory } from "@/lib/chat-history-compact";
import {
  Conversation,
  ConversationContent,
  ConversationScrollButton,
} from "@/components/ai-elements/conversation";
import { Message, MessageContent, MessageResponse } from "@/components/ai-elements/message";
import {
  PromptInput,
  PromptInputTextarea,
  PromptInputSubmit,
  PromptInputFooter,
} from "@/components/ai-elements/prompt-input";
import { Shimmer } from "@/components/ai-elements/shimmer";
import { Badge } from "@/components/ui/badge";
import { Wrench } from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/chat/$conversationId")({
  head: () => ({ meta: [{ title: "Conversation — Salisbury Anaesthetics Rota" }] }),
  component: ConversationPage,
});

const SUGGESTIONS = [
  "What's on my rota next week?",
  "How many days of annual leave do I have left?",
  "Who is on call today?",
];

function ConversationPage() {
  const { conversationId } = Route.useParams();
  const { user } = useAuth();
  const {
    data: existing,
    error: historyError,
    refetch,
  } = useQuery({
    queryKey: ["ai-messages", user?.id, conversationId],
    enabled: !!user,
    staleTime: Infinity,
    gcTime: 0,
    queryFn: async () => {
      const { data } = await pagedRows("ai_messages", "id,role,parts,created_at", {
        filter: (q) => q.eq("conversation_id", conversationId).eq("user_id", user!.id),
        order: ["created_at", "id"],
      });
      return data.map((m): UIMessage => {
        if (
          !Array.isArray(m.parts) ||
          m.parts.some(
            (part) =>
              !part ||
              typeof part !== "object" ||
              !("type" in part) ||
              typeof part.type !== "string",
          )
        )
          throw new Error("A saved message could not be displayed.");
        return {
          id: m.id,
          role: m.role as UIMessage["role"],
          parts: m.parts as unknown as UIMessage["parts"],
        };
      });
    },
  });
  if (historyError)
    return (
      <QueryErrorNotice what="saved messages" error={historyError} onRetry={() => void refetch()} />
    );
  if (!existing || !user)
    return (
      <div role="status" className="p-8 text-sm text-muted-foreground">
        Loading messages…
      </div>
    );
  // useChat reads its initial messages on mount. Give each thread its own
  // instance after history arrives so drafts and responses cannot cross threads.
  return (
    <ChatThread
      key={user.id + "/" + conversationId}
      conversationId={conversationId}
      existing={existing}
    />
  );
}
function ChatThread({
  conversationId,
  existing,
}: {
  conversationId: string;
  existing: UIMessage[];
}) {
  const navigate = useNavigate();
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: "/api/chat",
        prepareSendMessagesRequest: async ({ messages, body }) => {
          const { data } = await supabase.auth.getSession();
          const token = data.session?.access_token;
          const headers: Record<string, string> = {};
          if (token) headers.Authorization = `Bearer ${token}`;
          return {
            body: { messages: compactChatHistory(messages), conversationId, ...(body ?? {}) },
            headers,
          };
        },
      }),
    [conversationId],
  );

  const { messages, sendMessage, status, error } = useChat({
    id: conversationId,
    messages: existing,
    transport,
    onError: (err) => {
      console.error(err);
      toast.error("Chat error", { description: err.message });
    },
  });

  const [input, setInput] = useState("");

  const isBusy = status === "submitted" || status === "streaming";

  useEffect(() => {
    if (!isBusy) textareaRef.current?.focus();
  }, [isBusy, conversationId]);

  // If conversation was deleted out from under us, bounce out
  useEffect(() => {
    if (error?.message?.includes("Forbidden")) {
      void navigate({ to: "/chat" });
    }
  }, [error, navigate]);

  const [emailReply, setEmailReply] = useState(false);

  const onSubmit = async ({ text }: { text: string }) => {
    const trimmed = text.trim();
    if (!trimmed || isBusy) return;
    setInput("");
    // Email copy is strictly per-message opt-in; reset after each send.
    const wantEmail = emailReply;
    setEmailReply(false);
    await sendMessage({ text: trimmed }, wantEmail ? { body: { emailReply: true } } : undefined);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col" key={conversationId}>
      <Conversation className="flex-1">
        <ConversationContent>
          {messages.length === 0 ? (
            <div className="flex flex-col items-start gap-3 p-6">
              <div className="text-sm text-muted-foreground">Try one of these to get started:</div>
              <div className="flex flex-wrap gap-2">
                {SUGGESTIONS.map((s) => (
                  <button
                    key={s}
                    disabled={isBusy}
                    onClick={() => void sendMessage({ text: s })}
                    className="rounded-full border bg-background px-3 py-1.5 text-xs hover:bg-accent"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((m) => <MessageBubble key={m.id} message={m} />)
          )}
          {status === "submitted" && (
            <div className="px-4 py-2">
              <Shimmer>Thinking…</Shimmer>
            </div>
          )}
        </ConversationContent>
        <ConversationScrollButton />
      </Conversation>

      <div className="border-t p-3">
        <PromptInput onSubmit={onSubmit}>
          <PromptInputTextarea
            ref={textareaRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about your rota, leave, or the team…"
            disabled={isBusy}
          />
          <PromptInputFooter className="justify-between gap-2">
            <label className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
              <input
                type="checkbox"
                checked={emailReply}
                onChange={(e) => setEmailReply(e.target.checked)}
                disabled={isBusy}
                className="h-3.5 w-3.5"
              />
              <span className="truncate">Email me this answer</span>
            </label>
            <PromptInputSubmit status={status} disabled={!input.trim() || isBusy} />
          </PromptInputFooter>
        </PromptInput>
      </div>
    </div>
  );
}

function MessageBubble({ message }: { message: UIMessage }) {
  return (
    <Message from={message.role}>
      <MessageContent>
        {message.parts.map((part, i) => {
          if (part.type === "text") {
            return <MessageResponse key={i}>{part.text}</MessageResponse>;
          }
          if (part.type?.startsWith("tool-")) {
            const toolName = part.type.replace(/^tool-/, "");
            const state = "state" in part ? (part.state as string | undefined) : undefined;
            return (
              <div key={i} className="my-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                <Wrench className="h-3 w-3" />
                <span>Used tool</span>
                <Badge variant="outline" className="font-mono text-[10px]">
                  {toolName}
                </Badge>
                {state && state !== "output-available" && <span className="italic">{state}</span>}
              </div>
            );
          }
          return null;
        })}
      </MessageContent>
    </Message>
  );
}
