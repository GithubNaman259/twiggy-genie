"use client";

import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Send,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { OrderTrackerCard } from "@/components/OrderTrackerCard";
import { RichMessageText } from "@/components/RichMessageText";
import { useSession } from "@/components/SessionProvider";
import { formatInr } from "@/lib/format";
import { getIstMealSuggestions } from "@/lib/timeOfDay";

interface TraceEntry {
  name: string;
  args: Record<string, unknown>;
  summary: string;
  resultSummary?: string;
  isError?: boolean;
  rawResult?: Record<string, unknown> | null;
}

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  trace?: TraceEntry[];
  clarificationOptions?: string[];
  orderId?: string;
}

interface PendingPreview {
  confirmationId: string;
  restaurantName: string;
  items: Array<{ dishId: string; name: string; quantity: number; lineTotalPaise: number }>;
  totals: {
    subtotalPaise: number;
    deliveryFeePaise: number;
    platformFeePaise: number;
    gstPaise: number;
    totalPaise: number;
  };
  etaMinutes: number;
  warnings: Array<{ code: string; message: string }>;
  requiredAcknowledgements: string[];
  expiresAt: string;
  highValuePrompted?: boolean;
}

interface CartData {
  empty: boolean;
  restaurant: { id: string; name: string; isOpen: boolean } | null;
  items: Array<{ dishId: string; name: string; quantity: number; lineTotalPaise: number }>;
  totals: {
    subtotalPaise: number;
    deliveryFeePaise: number;
    platformFeePaise: number;
    gstPaise: number;
    totalPaise: number;
  };
  etaMinutes: number;
  sessionAvoidAllergens: string[];
}

function GenieWorkspace() {
  const params = useSearchParams();
  const { authenticated, loading, profile, startDemoSession, refreshCartCount } = useSession();

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [cart, setCart] = useState<CartData | null>(null);
  const [preview, setPreview] = useState<PendingPreview | null>(null);
  const [avoidAllergens, setAvoidAllergens] = useState<string[]>([]);
  const [expandedTrace, setExpandedTrace] = useState<Record<string, boolean>>({});
  const [mobileTab, setMobileTab] = useState<"chat" | "cart">("chat");
  const [usualPrompt, setUsualPrompt] = useState<string | null>(null);
  const [mealInfo] = useState(() => getIstMealSuggestions());
  const bottomRef = useRef<HTMLDivElement>(null);
  const initialPromptFired = useRef(false);
  const restoredForUserRef = useRef<string | null>(null);

  // Restore tab-scoped Genie chat history & accumulated avoid_allergens strictly per userId.
  useEffect(() => {
    const uid = profile?.userId;
    if (!authenticated || !uid || restoredForUserRef.current === uid) return;
    restoredForUserRef.current = uid;
    try {
      const raw = window.sessionStorage.getItem(`twiggy_genie_chat_${uid}`);
      if (!raw) return;
      const saved = JSON.parse(raw) as {
        messages?: ChatMessage[];
        avoidAllergens?: string[];
      };
      if (Array.isArray(saved.messages)) setMessages(saved.messages);
      if (Array.isArray(saved.avoidAllergens)) setAvoidAllergens(saved.avoidAllergens);
    } catch {
      // ignore corrupted sessionStorage
    }
  }, [authenticated, profile?.userId]);

  useEffect(() => {
    const uid = profile?.userId;
    if (!authenticated || !uid || restoredForUserRef.current !== uid) return;
    try {
      window.sessionStorage.setItem(
        `twiggy_genie_chat_${uid}`,
        JSON.stringify({ messages, avoidAllergens }),
      );
    } catch {
      // ignore storage quota errors
    }
  }, [authenticated, avoidAllergens, messages, profile?.userId]);

  const fetchCart = useCallback(async () => {
    if (!authenticated) return;
    const res = await fetch("/api/cart", { cache: "no-store" });
    if (res.ok) {
      const data = (await res.json()) as CartData;
      setCart(data);
      await refreshCartCount();
    }
  }, [authenticated, refreshCartCount]);

  useEffect(() => {
    void fetchCart();
  }, [fetchCart]);

  useEffect(() => {
    if (!authenticated) return;
    fetch("/api/preferences", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { usualPrompt?: string | null } | null) => {
        setUsualPrompt(d?.usualPrompt ?? null);
      })
      .catch(() => {});
  }, [authenticated]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, sending]);

  const sendMessage = useCallback(
    async (
      text: string,
      uiAction?: { type: "confirm_order" | "confirm_high_value"; confirmationId: string },
    ) => {
      const trimmed = text.trim();
      if (!trimmed && !uiAction) return;
      if (sending) return;

      const userLabel =
        trimmed ||
        (uiAction?.type === "confirm_high_value"
          ? `Confirmed high-value order (${preview ? formatInr(preview.totals.totalPaise) : ""})`
          : "Confirmed order");

      const userMsg: ChatMessage = {
        id: `u-${Date.now()}`,
        role: "user",
        text: userLabel,
      };
      const assistantId = `a-${Date.now()}`;
      const historyForApi = messages.map((m) => ({ role: m.role, content: m.text }));

      setMessages((prev) => [...prev, userMsg, { id: assistantId, role: "assistant", text: "", trace: [] }]);
      setInput("");
      setSending(true);
      setMobileTab("chat");

      try {
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            message: trimmed,
            history: historyForApi,
            accumulatedAvoidAllergens: avoidAllergens,
            pendingPreview: preview
              ? {
                  confirmationId: preview.confirmationId,
                  totalPaise: preview.totals.totalPaise,
                  requiredAcknowledgements: preview.requiredAcknowledgements,
                  highValuePrompted: Boolean(preview.highValuePrompted),
                }
              : null,
            uiAction: uiAction ?? null,
          }),
        });

        if (!res.ok || !res.body) {
          const err = await res.json().catch(() => ({}));
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? { ...m, text: err?.error?.message ?? "Genie could not respond right now." }
                : m,
            ),
          );
          return;
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        const traceAcc: TraceEntry[] = [];

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";

          for (const line of lines) {
            if (!line.trim()) continue;
            const event = JSON.parse(line) as { type: string; payload: Record<string, unknown> };
            if (event.type === "tool_call") {
              traceAcc.push({
                name: String(event.payload["name"] ?? ""),
                args: (event.payload["args"] as Record<string, unknown>) ?? {},
                summary: String(event.payload["summary"] ?? ""),
              });
              setMessages((prev) =>
                prev.map((m) => (m.id === assistantId ? { ...m, trace: [...traceAcc] } : m)),
              );
            } else if (event.type === "tool_result") {
              const last = traceAcc[traceAcc.length - 1];
              if (last) {
                last.resultSummary = String(event.payload["summary"] ?? "");
                last.isError = Boolean(event.payload["isError"]);
                last.rawResult = (event.payload["data"] as Record<string, unknown>) ?? null;
                setMessages((prev) =>
                  prev.map((m) => (m.id === assistantId ? { ...m, trace: [...traceAcc] } : m)),
                );
              }
            } else if (event.type === "clarification") {
              const options = (event.payload["options"] as string[]) ?? [];
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId ? { ...m, clarificationOptions: options } : m,
                ),
              );
            } else if (event.type === "preview") {
              setPreview(event.payload as unknown as PendingPreview);
            } else if (event.type === "cart_updated") {
              void fetchCart();
            } else if (event.type === "order_placed") {
              const oid = String(event.payload["orderId"] ?? "");
              setPreview(null);
              void fetchCart();
              setMessages((prev) =>
                prev.map((m) => (m.id === assistantId ? { ...m, orderId: oid } : m)),
              );
            } else if (event.type === "text") {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId ? { ...m, text: String(event.payload["text"] ?? "") } : m,
                ),
              );
            } else if (event.type === "error") {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId
                    ? { ...m, text: String(event.payload["message"] ?? "Error occurred.") }
                    : m,
                ),
              );
            } else if (event.type === "done") {
              if (Array.isArray(event.payload["accumulatedAvoidAllergens"])) {
                setAvoidAllergens(event.payload["accumulatedAvoidAllergens"] as string[]);
              }
              const nextPending = event.payload["pendingPreview"] as
                | { highValuePrompted?: boolean }
                | null;
              if (nextPending === null) {
                setPreview(null);
              } else if (nextPending?.highValuePrompted) {
                setPreview((p) => (p ? { ...p, highValuePrompted: true } : p));
              }
            }
          }
        }
      } finally {
        setSending(false);
      }
    },
    [avoidAllergens, fetchCart, messages, preview, sending],
  );

  // Auto-send query passed from homepage search
  useEffect(() => {
    const q = params.get("prompt");
    if (authenticated && q && !initialPromptFired.current) {
      initialPromptFired.current = true;
      void sendMessage(q);
    }
  }, [authenticated, params, sendMessage]);

  const clearCart = async () => {
    await fetch("/api/cart", { method: "DELETE" });
    setPreview(null);
    await fetchCart();
  };

  const resetChat = () => {
    setMessages([]);
    setAvoidAllergens([]);
    setPreview(null);
    setExpandedTrace({});
    if (profile?.userId) {
      try {
        window.sessionStorage.removeItem(`twiggy_genie_chat_${profile.userId}`);
      } catch {
        // ignore storage errors
      }
    }
  };

  if (loading) {
    return <div className="mx-auto max-w-shell px-4 py-16 text-sm text-body">Loading Genie…</div>;
  }

  if (!authenticated) {
    return (
      <div className="mx-auto max-w-xl px-4 py-20 text-center">
        <div className="rounded-[20px] border border-genie-purple/20 bg-genie-soft/50 p-8 shadow-soft">
          <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-genie-purple text-white">
            <Sparkles className="h-6 w-6" aria-hidden="true" />
          </span>
          <h1 className="mt-4 text-2xl font-bold text-genie-dark">Meet Genie</h1>
          <p className="mt-2 text-sm text-body">
            Start a 1-click demo session or sign in to chat with Genie on your real remote MCP
            server with live cart and safety guardrails.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={() => void startDemoSession("Bengaluru")}
              className="btn-genie"
            >
              Try Demo in 1 Click
            </button>
            <Link href="/auth" className="btn-secondary">
              Sign in / Sign up
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const requiresHighValue = preview?.requiredAcknowledgements.includes("HIGH_VALUE") ?? false;

  return (
    <div className="mx-auto max-w-shell px-4 py-6 sm:px-8">
      {/* Genie header strip */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-card border border-genie-purple/20 bg-genie-soft/60 px-5 py-3.5">
        <div className="flex items-center gap-3">
          <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-genie-purple text-white">
            <Sparkles className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <h1 className="text-base font-bold text-genie-dark">Genie AI Ordering Assistant</h1>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-body">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-success" aria-hidden="true" />
              <span>{profile?.city}</span>
              <span className="capitalize rounded-full bg-canvas px-2 py-0.5 text-[11px] font-semibold text-genie-dark">
                {profile?.diet}
              </span>
              {[...(profile?.allergens ?? []), ...avoidAllergens].length > 0 && (
                <span>
                  avoiding {[...new Set([...(profile?.allergens ?? []), ...avoidAllergens])].join(", ")}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {messages.length > 0 && (
            <button
              type="button"
              onClick={resetChat}
              className="rounded-lg border border-genie-purple/20 bg-canvas px-2.5 py-1.5 text-xs font-semibold text-genie-dark hover:bg-genie-soft"
            >
              New chat
            </button>
          )}
          {/* Mobile Chat / Cart tabs */}
          <div className="flex rounded-lg border border-genie-purple/20 bg-canvas p-0.5 lg:hidden">
          <button
            type="button"
            onClick={() => setMobileTab("chat")}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
              mobileTab === "chat" ? "bg-genie-purple text-white" : "text-body"
            }`}
          >
            Chat
          </button>
          <button
            type="button"
            onClick={() => setMobileTab("cart")}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
              mobileTab === "cart" ? "bg-genie-purple text-white" : "text-body"
            }`}
          >
            Cart ({cart?.items.reduce((s, i) => s + i.quantity, 0) ?? 0})
          </button>
          </div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: Chat & Tool Trace */}
        <div
          className={`flex h-[68vh] min-h-[480px] flex-col rounded-card border border-borderline bg-canvas shadow-card lg:col-span-8 ${
            mobileTab === "cart" ? "hidden lg:flex" : "flex"
          }`}
        >
          <div className="flex-1 space-y-4 overflow-y-auto p-5" aria-live="polite">
            {messages.length === 0 && (
              <div className="py-10 text-center">
                <p className="text-base font-bold text-ink">
                  Ready for {mealInfo.period}? What are you craving?
                </p>
                <p className="mt-1 text-sm text-body">
                  Genie checks every dish against your profile and always asks before ordering.
                </p>
                <div className="mt-5 flex flex-wrap justify-center gap-2">
                  {usualPrompt && (
                    <button
                      type="button"
                      onClick={() => void sendMessage(usualPrompt)}
                      className="rounded-full border border-twiggy-orange/40 bg-twiggy-orange-soft px-3.5 py-2 text-xs font-semibold text-twiggy-orange transition hover:bg-twiggy-orange hover:text-white"
                    >
                      ★ {usualPrompt}
                    </button>
                  )}
                  {mealInfo.chips.map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => void sendMessage(chip)}
                      className="rounded-full border border-genie-purple/25 bg-genie-soft px-3.5 py-2 text-xs font-semibold text-genie-dark transition hover:bg-genie-purple hover:text-white"
                    >
                      {chip}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${msg.role === "user" ? "items-end" : "items-start"}`}
              >
                {/* Collapsible readable tool-call trace (G1) */}
                {msg.role === "assistant" && msg.trace && msg.trace.length > 0 && (
                  <div className="mb-2 w-full max-w-xl space-y-1.5">
                    {msg.trace.map((entry, idx) => {
                      const key = `${msg.id}-${idx}`;
                      const isOpen = Boolean(expandedTrace[key]);
                      return (
                        <div
                          key={key}
                          className={`rounded-xl border px-3 py-2 text-xs ${
                            entry.isError
                              ? "border-red-200 bg-red-50 text-danger"
                              : "border-genie-purple/15 bg-genie-soft/60 text-genie-dark"
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedTrace((prev) => ({ ...prev, [key]: !prev[key] }))
                            }
                            className="flex w-full items-center justify-between gap-2 text-left font-medium"
                          >
                            <span>
                              {entry.summary}{" "}
                              {entry.resultSummary && (
                                <span className="font-normal opacity-80">{entry.resultSummary}</span>
                              )}
                            </span>
                            {isOpen ? (
                              <ChevronDown className="h-3.5 w-3.5 shrink-0" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5 shrink-0" />
                            )}
                          </button>
                          {isOpen && (
                            <pre className="mt-2 max-h-40 overflow-auto rounded-lg bg-canvas p-2 text-[11px] text-ink">
                              {JSON.stringify({ args: entry.args, result: entry.rawResult }, null, 2)}
                            </pre>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {msg.text && (
                  <div
                    className={`max-w-xl rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                      msg.role === "user"
                        ? "whitespace-pre-wrap bg-twiggy-orange text-white"
                        : "border border-borderline bg-soft-canvas text-ink"
                    }`}
                  >
                    {msg.role === "assistant" ? <RichMessageText text={msg.text} /> : msg.text}
                  </div>
                )}

                {msg.clarificationOptions && msg.clarificationOptions.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {msg.clarificationOptions.map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => void sendMessage(opt)}
                        className="rounded-full border border-genie-purple/30 bg-canvas px-3 py-1.5 text-xs font-semibold text-genie-purple transition hover:bg-genie-soft"
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                )}

                {/* G3 inline live SSE tracking card */}
                {msg.orderId && (
                  <div className="mt-3 w-full max-w-md">
                    <OrderTrackerCard orderId={msg.orderId} compact />
                  </div>
                )}
              </div>
            ))}

            {sending && (
              <div className="inline-flex items-center gap-2 rounded-full bg-genie-soft px-3.5 py-2 text-xs font-semibold text-genie-dark">
                <Sparkles className="h-3.5 w-3.5 animate-pulse" aria-hidden="true" />
                Genie is checking menus & guardrails…
              </div>
            )}
            <div ref={bottomRef} />
          </div>

          {/* Input composer */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendMessage(input);
            }}
            className="flex items-center gap-2 border-t border-borderline p-3"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={sending}
              placeholder="Ask Genie, edit your cart ('make it two'), or confirm…"
              aria-label="Message Genie"
              className="h-12 flex-1 rounded-input border border-borderline bg-soft-canvas px-4 text-sm text-ink placeholder:text-muted focus:border-genie-purple focus:bg-canvas focus:outline-none"
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              className="btn-genie h-12 px-5"
              aria-label="Send message"
            >
              <Send className="h-4 w-4" aria-hidden="true" />
            </button>
          </form>
        </div>

        {/* Right: Sticky Live Cart & Preview Confirmation Rail */}
        <aside
          className={`space-y-4 lg:col-span-4 ${
            mobileTab === "chat" ? "hidden lg:block" : "block"
          }`}
        >
          {/* Preview card with explicit code-gated Confirm buttons */}
          {preview && (
            <div className="rounded-card border-2 border-genie-purple bg-canvas p-5 shadow-soft">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-genie-purple">
                  Review & Confirm
                </span>
                <span className="text-xs text-muted">~{preview.etaMinutes} min</span>
              </div>
              <h2 className="mt-1 text-base font-bold text-ink">{preview.restaurantName}</h2>

              <ul className="mt-3 space-y-1.5 border-y border-borderline py-3 text-xs">
                {preview.items.map((item) => (
                  <li key={item.dishId} className="flex justify-between gap-2 text-ink">
                    <span>
                      {item.quantity}× {item.name}
                    </span>
                    <span className="font-semibold">{formatInr(item.lineTotalPaise)}</span>
                  </li>
                ))}
              </ul>

              <div className="mt-3 space-y-1 text-xs text-body">
                <div className="flex justify-between">
                  <span>Subtotal</span>
                  <span>{formatInr(preview.totals.subtotalPaise)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Delivery + Platform</span>
                  <span>
                    {formatInr(preview.totals.deliveryFeePaise + preview.totals.platformFeePaise)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>GST (5%)</span>
                  <span>{formatInr(preview.totals.gstPaise)}</span>
                </div>
                <div className="flex justify-between border-t border-borderline pt-2 text-sm font-bold text-ink">
                  <span>Total payable</span>
                  <span>{formatInr(preview.totals.totalPaise)}</span>
                </div>
              </div>

              {preview.warnings.length > 0 && (
                <div className="mt-3 space-y-1.5">
                  {preview.warnings.map((w) => (
                    <div
                      key={w.code}
                      className="flex items-start gap-2 rounded-lg bg-amber-50 p-2.5 text-xs text-warning"
                    >
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{w.message}</span>
                    </div>
                  ))}
                </div>
              )}

              <div className="mt-4 flex flex-col gap-2">
                <button
                  type="button"
                  disabled={sending}
                  onClick={() =>
                    void sendMessage("", {
                      type: requiresHighValue ? "confirm_high_value" : "confirm_order",
                      confirmationId: preview.confirmationId,
                    })
                  }
                  className="btn-genie w-full"
                >
                  {requiresHighValue
                    ? `Confirm ${formatInr(preview.totals.totalPaise)} (High Value)`
                    : `Confirm Order · ${formatInr(preview.totals.totalPaise)}`}
                </button>
                <button
                  type="button"
                  disabled={sending}
                  onClick={() => setPreview(null)}
                  className="btn-secondary w-full text-xs"
                >
                  Cancel preview
                </button>
              </div>
            </div>
          )}

          {/* Live Cart Panel */}
          <div className="card-surface p-5">
            <div className="flex items-center justify-between">
              <h2 className="inline-flex items-center gap-2 text-base font-bold text-ink">
                <ShoppingBag className="h-4 w-4 text-twiggy-orange" aria-hidden="true" />
                Live Cart
              </h2>
              {cart && !cart.empty && (
                <button
                  type="button"
                  onClick={() => void clearCart()}
                  className="inline-flex items-center gap-1 text-xs font-medium text-muted hover:text-danger"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Clear
                </button>
              )}
            </div>

            {!cart || cart.empty ? (
              <p className="mt-4 text-sm text-muted">
                Your cart is empty. Ask Genie to find something tasty or browse{" "}
                <Link href="/food" className="font-semibold text-twiggy-orange underline">
                  Food
                </Link>
                .
              </p>
            ) : (
              <>
                <p className="mt-1 text-xs font-medium text-body">
                  {cart.restaurant?.name} · ~{cart.etaMinutes} min
                </p>
                <ul className="mt-3 space-y-2 border-y border-borderline py-3 text-sm">
                  {cart.items.map((item) => (
                    <li key={item.dishId} className="flex items-center justify-between gap-2">
                      <span className="text-ink">
                        {item.quantity}× {item.name}
                      </span>
                      <span className="font-semibold text-ink">
                        {formatInr(item.lineTotalPaise)}
                      </span>
                    </li>
                  ))}
                </ul>
                <div className="mt-3 flex justify-between text-sm font-bold text-ink">
                  <span>Estimated total</span>
                  <span>{formatInr(cart.totals.totalPaise)}</span>
                </div>
                {!preview && (
                  <button
                    type="button"
                    disabled={sending}
                    onClick={() => void sendMessage("Please show me the order preview")}
                    className="btn-primary mt-4 w-full"
                  >
                    Preview & Checkout
                  </button>
                )}
              </>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}

export default function GeniePage() {
  return (
    <Suspense fallback={<div className="mx-auto max-w-shell px-4 py-12 text-sm text-body">Loading Genie…</div>}>
      <GenieWorkspace />
    </Suspense>
  );
}
