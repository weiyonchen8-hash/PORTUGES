import { useState, useRef, useEffect } from "react";

const SYSTEM_PROMPT = `You are a European Portuguese (Portugal) language tutor. Be concise.

TRANSLATION: Translate to/from European Portuguese (not Brazilian). Return ONLY this JSON:
{"mode":"translate","target":"...","phonetic":"...","notes":"..."}

CONVERSATION: Roleplay in the selected scenario. Return ONLY this JSON:
{"mode":"chat","portuguese":"...","chinese":"...","correction":null,"hint":"..."}

No markdown, no backticks, no extra text. Just the raw JSON object.`;

const SCENARIOS = [
  { id: "cafe", label: "☕ 咖啡馆", prompt: "Traditional Portuguese café. You are the barista. Start in JSON." },
  { id: "shop", label: "🛒 购物", prompt: "Shop in Lisbon. You are the shopkeeper. Start in JSON." },
  { id: "hotel", label: "🏨 酒店", prompt: "Hotel in Porto. You are the receptionist. Start in JSON." },
  { id: "directions", label: "🗺️ 问路", prompt: "Street in Lisbon. You are a friendly local. Start in JSON." },
  { id: "restaurant", label: "🍽️ 餐厅", prompt: "Portuguese restaurant. You are the waiter. Start in JSON." },
];

const PHRASES = [
  { pt: "Bom dia!", zh: "早上好！", phonetic: "/bõ ˈdi.ɐ/" },
  { pt: "Boa tarde!", zh: "下午好！", phonetic: "/ˈboɐ ˈtaɾdɨ/" },
  { pt: "Boa noite!", zh: "晚上好！/ 晚安！", phonetic: "/ˈboɐ ˈnojtɨ/" },
  { pt: "Olá!", zh: "你好！", phonetic: "/ɔˈla/" },
  { pt: "Obrigado / Obrigada", zh: "谢谢（男性/女性说法）", phonetic: "/obɾiˈɡadu/ / /obɾiˈɡadɐ/" },
  { pt: "Por favor", zh: "请 / 麻烦了", phonetic: "/puɾ fɐˈvoɾ/" },
  { pt: "Com licença", zh: "对不起，借过", phonetic: "/kõ liˈsẽsɐ/" },
  { pt: "Desculpe", zh: "对不起（道歉）", phonetic: "/dɨʃˈkulpɨ/" },
  { pt: "Fala inglês?", zh: "你会说英语吗？", phonetic: "/ˈfalɐ ĩˈɡlɐjʃ/" },
  { pt: "Não entendo", zh: "我不明白", phonetic: "/nɐ̃w ẽˈtẽdu/" },
  { pt: "Quanto custa?", zh: "多少钱？", phonetic: "/ˈkwɐ̃tu ˈkuʃtɐ/" },
  { pt: "Onde fica...?", zh: "...在哪里？", phonetic: "/ˈõdɨ ˈfikɐ/" },
  { pt: "Uma bica, se faz favor", zh: "一杯浓缩咖啡，麻烦了", phonetic: "/ˈumɐ ˈbikɐ sɨ faʃ fɐˈvoɾ/" },
  { pt: "A conta, por favor", zh: "买单，麻烦了", phonetic: "/ɐ ˈkõtɐ puɾ fɐˈvoɾ/" },
  { pt: "Até logo!", zh: "再见！", phonetic: "/ɐˈtɛ ˈloɡu/" },
];

async function callClaudeStream(messages, onChunk, maxTokens = 300) {
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "claude-haiku-4-5-20251001",
      max_tokens: maxTokens,
      system: SYSTEM_PROMPT,
      messages,
      stream: true,
    }),
  });

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let accumulated = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop();
    for (const line of lines) {
      if (!line.startsWith("data: ")) continue;
      const data = line.slice(6).trim();
      if (data === "[DONE]") continue;
      try {
        const parsed = JSON.parse(data);
        if (parsed.type === "content_block_delta" && parsed.delta?.text) {
          accumulated += parsed.delta.text;
          onChunk(accumulated);
        }
      } catch {}
    }
  }
  try { return JSON.parse(accumulated.trim()); }
  catch { return { mode: "explain", response: accumulated }; }
}

function speak(text) {
  if (!window.speechSynthesis) return;
  window.speechSynthesis.cancel();
  const utt = new SpeechSynthesisUtterance(text);
  utt.lang = "pt-PT";
  utt.rate = 0.85;
  window.speechSynthesis.speak(utt);
}

function tryParse(raw) {
  try { return JSON.parse(raw.trim()); } catch { return null; }
}

const C = "#1a3a5c";

export default function App() {
  const [tab, setTab] = useState("translate");
  const [sourceText, setSourceText] = useState("你好，请问这附近有餐厅吗？");
  const [sourceLang, setSourceLang] = useState("zh");
  const [translateResult, setTranslateResult] = useState(null);
  const [translating, setTranslating] = useState(false);
  const [streamingRaw, setStreamingRaw] = useState("");
  const [history, setHistory] = useState([]);

  const [chatMessages, setChatMessages] = useState([]);
  const [chatInput, setChatInput] = useState("");
  const [chatLoading, setChatLoading] = useState(false);
  const [streamingChat, setStreamingChat] = useState(null);
  const [scenario, setScenario] = useState(null);
  const [chatStarted, setChatStarted] = useState(false);
  const [apiMessages, setApiMessages] = useState([]);
  const [phrasePlaying, setPhrasePlaying] = useState(null);
  const chatEndRef = useRef(null);

  useEffect(() => { chatEndRef.current?.scrollIntoView({ behavior: "smooth" }); }, [chatMessages, streamingChat]);

  async function handleTranslate() {
    if (!sourceText.trim() || translating) return;
    setTranslating(true); setTranslateResult(null); setStreamingRaw("");
    try {
      const prompt = sourceLang === "zh"
        ? `Translate to European Portuguese: "${sourceText}"`
        : `Translate to Chinese: "${sourceText}"`;
      const result = await callClaudeStream([{ role: "user", content: prompt }], (raw) => {
        setStreamingRaw(raw);
        const p = tryParse(raw);
        if (p?.target) setTranslateResult(p);
      }, 280);
      if (result?.target) {
        setTranslateResult(result);
        setHistory(prev => [{ source: sourceText, result }, ...prev.slice(0, 9)]);
      }
    } catch { setTranslateResult({ mode: "explain", response: "翻译失败，请重试。" }); }
    setStreamingRaw(""); setTranslating(false);
  }

  async function startScenario(s) {
    setScenario(s); setChatStarted(true); setChatMessages([]);
    setChatLoading(true); setStreamingChat({ pt: "", zh: "" });
    const initMsg = [{ role: "user", content: s.prompt }];
    setApiMessages(initMsg);
    try {
      const result = await callClaudeStream(initMsg, (raw) => {
        const p = tryParse(raw);
        if (p?.portuguese) setStreamingChat({ pt: p.portuguese, zh: p.chinese || "" });
      }, 250);
      if (result?.portuguese) {
        setApiMessages([...initMsg, { role: "assistant", content: JSON.stringify(result) }]);
        setChatMessages([{ from: "ai", pt: result.portuguese, zh: result.chinese, hint: result.hint }]);
      }
    } catch {}
    setStreamingChat(null); setChatLoading(false);
  }

  async function sendChat() {
    if (!chatInput.trim() || chatLoading) return;
    const userText = chatInput.trim();
    setChatInput("");
    setChatMessages(prev => [...prev, { from: "user", text: userText }]);
    setChatLoading(true); setStreamingChat({ pt: "", zh: "" });
    const trimmed = apiMessages.slice(-6);
    const newMsgs = [...trimmed, { role: "user", content: userText }];
    setApiMessages(newMsgs);
    try {
      const result = await callClaudeStream(newMsgs, (raw) => {
        const p = tryParse(raw);
        if (p?.portuguese) setStreamingChat({ pt: p.portuguese, zh: p.chinese || "", correction: p.correction, hint: p.hint });
      }, 250);
      if (result?.portuguese) {
        setApiMessages([...newMsgs, { role: "assistant", content: JSON.stringify(result) }]);
        setChatMessages(prev => [...prev, { from: "ai", pt: result.portuguese, zh: result.chinese, correction: result.correction, hint: result.hint }]);
      }
    } catch {}
    setStreamingChat(null); setChatLoading(false);
  }

  const displayResult = translateResult || (streamingRaw ? tryParse(streamingRaw) : null);

  const s = {
    page: { minHeight: "100vh", background: "#f0f2f5", paddingBottom: 60, fontFamily: "-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif" },
    header: { background: C, padding: "20px 16px 16px", textAlign: "center" },
    nav: { display: "flex", background: "#fff", borderBottom: "1px solid #e8e8e8", position: "sticky", top: 0, zIndex: 10 },
    navBtn: (active) => ({ flex: 1, padding: "12px 4px 10px", border: "none", background: "transparent", cursor: "pointer", display: "flex", flexDirection: "column", alignItems: "center", gap: 3, borderBottom: active ? `2px solid ${C}` : "2px solid transparent", color: active ? C : "#888", fontSize: 12 }),
    content: { maxWidth: 500, margin: "0 auto", padding: 16 },
    card: { background: "#fff", borderRadius: 12, border: "1px solid #e8e8e8", padding: "12px 14px", marginBottom: 10 },
    btn: (primary) => ({ padding: "11px 16px", background: primary ? C : "#fff", color: primary ? "#fff" : C, border: `1px solid ${primary ? C : "#cdd8e3"}`, borderRadius: 8, fontSize: 14, fontWeight: 500, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }),
    resultCard: { background: "#EBF5FB", border: "1px solid #AED6F1", borderRadius: 12, padding: 14, marginBottom: 12 },
    bubble: (ai) => ({ background: ai ? "#f0f2f5" : C, color: ai ? "#111" : "#fff", borderRadius: ai ? "4px 12px 12px 12px" : "12px 4px 12px 12px", padding: "10px 14px", maxWidth: 280, fontSize: 15 }),
    input: { flex: 1, background: "#fff", border: "1px solid #e0e0e0", borderRadius: 8, padding: "10px 14px", fontSize: 15, outline: "none", fontFamily: "inherit" },
    sendBtn: (active) => ({ background: active ? C : "#e0e0e0", color: active ? "#fff" : "#aaa", border: "none", borderRadius: 8, width: 42, height: 42, display: "flex", alignItems: "center", justifyContent: "center", cursor: active ? "pointer" : "default", flexShrink: 0 }),
  };

  return (
    <div style={s.page}>
      <div style={s.header}>
        <div style={{ fontSize: 28, marginBottom: 4 }}>🇵🇹</div>
        <h1 style={{ color: "#fff", fontSize: 20, fontWeight: 500, margin: 0 }}>葡语学习助手</h1>
        <p style={{ color: "rgba(255,255,255,0.7)", fontSize: 13, marginTop: 4 }}>Português Europeu</p>
      </div>

      <div style={s.nav}>
        {[["translate","🌐","翻译"],["chat","💬","AI对话"],["phrases","📖","常用语"]].map(([id, icon, label]) => (
          <button key={id} onClick={() => setTab(id)} style={s.navBtn(tab === id)}>
            <span style={{ fontSize: 18 }}>{icon}</span>{label}
          </button>
        ))}
      </div>

      <div style={s.content}>
        {tab === "translate" && (
          <div>
            <div style={s.card}>
              <div style={{ fontSize: 11, color: "#999", fontWeight: 600, letterSpacing: 1, marginBottom: 8 }}>{sourceLang === "zh" ? "中文" : "葡萄牙语"}</div>
              <textarea value={sourceText} onChange={e => setSourceText(e.target.value)} rows={3}
                placeholder={sourceLang === "zh" ? "输入中文..." : "Escreva em português..."}
                style={{ width: "100%", border: "none", outline: "none", resize: "none", fontSize: 16, background: "transparent", lineHeight: 1.6, fontFamily: "inherit" }} />
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
              <div style={{ flex: 1, height: 1, background: "#e8e8e8" }} />
              <button onClick={() => { setSourceLang(l => l === "zh" ? "pt" : "zh"); setSourceText(""); setTranslateResult(null); }}
                style={{ ...s.btn(false), borderRadius: "50%", width: 36, height: 36, padding: 0 }}>⇄</button>
              <div style={{ flex: 1, height: 1, background: "#e8e8e8" }} />
            </div>

            <button onClick={handleTranslate} disabled={translating || !sourceText.trim()}
              style={{ ...s.btn(true), width: "100%", marginBottom: 14, opacity: translating || !sourceText.trim() ? 0.5 : 1 }}>
              {translating ? "翻译中..." : "翻译"}
            </button>

            {displayResult?.target && (
              <div style={s.resultCard}>
                <div style={{ fontSize: 11, color: "#2E86C1", fontWeight: 600, letterSpacing: 1, marginBottom: 8 }}>
                  {sourceLang === "zh" ? "葡萄牙语（欧洲）" : "中文"}
                </div>
                <div style={{ fontSize: 18, fontWeight: 600, color: C, marginBottom: 6 }}>
                  {displayResult.target}{translating && <span style={{ opacity: 0.3 }}>▌</span>}
                </div>
                {displayResult.phonetic && <div style={{ fontSize: 13, color: "#2E86C1", fontFamily: "monospace", marginBottom: 8 }}>{displayResult.phonetic}</div>}
                {displayResult.notes && !translating && (
                  <div style={{ fontSize: 13, color: "#1a5276", background: "rgba(255,255,255,0.7)", borderRadius: 8, padding: "8px 10px", marginBottom: 10 }}>💡 {displayResult.notes}</div>
                )}
                {!translating && (
                  <div style={{ display: "flex", gap: 8 }}>
                    <button onClick={() => speak(displayResult.target)} style={{ ...s.btn(false), flex: 1, fontSize: 13 }}>🔊 朗读</button>
                    <button onClick={() => navigator.clipboard?.writeText(displayResult.target)} style={{ ...s.btn(false), flex: 1, fontSize: 13 }}>📋 复制</button>
                  </div>
                )}
              </div>
            )}

            {history.length > 0 && !translating && (
              <div style={{ marginTop: 16 }}>
                <div style={{ fontSize: 12, color: "#999", marginBottom: 8 }}>最近翻译</div>
                {history.map((h, i) => (
                  <div key={i} onClick={() => { setSourceText(h.source); setTranslateResult(h.result); }}
                    style={{ ...s.card, cursor: "pointer", marginBottom: 6 }}>
                    <div style={{ fontSize: 13, color: "#888", marginBottom: 2 }}>{h.source}</div>
                    <div style={{ fontSize: 14, color: C, fontWeight: 500 }}>{h.result.target}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === "chat" && (
          <div>
            {!chatStarted ? (
              <div>
                <p style={{ fontSize: 14, color: "#666", marginBottom: 16 }}>选择场景，和 AI 练习真实对话👇</p>
                {SCENARIOS.map(sc => (
                  <button key={sc.id} onClick={() => startScenario(sc)}
                    style={{ display: "block", width: "100%", ...s.card, cursor: "pointer", textAlign: "left", fontSize: 16, marginBottom: 10, border: "1px solid #e0e0e0" }}>
                    {sc.label}
                  </button>
                ))}
              </div>
            ) : (
              <div>
                <div style={{ display: "flex", alignItems: "center", marginBottom: 12, gap: 8 }}>
                  <button onClick={() => { setChatStarted(false); setScenario(null); setChatMessages([]); setStreamingChat(null); }}
                    style={{ background: "none", border: "none", cursor: "pointer", color: "#666", fontSize: 13, display: "flex", alignItems: "center", gap: 4 }}>
                    ← 换场景
                  </button>
                  <span style={{ fontSize: 14, fontWeight: 500 }}>{scenario?.label}</span>
                </div>

                <div style={{ background: "#fff", borderRadius: 12, border: "1px solid #e8e8e8", padding: 14, minHeight: 300, maxHeight: 400, overflowY: "auto", marginBottom: 12, display: "flex", flexDirection: "column", gap: 12 }}>
                  {chatMessages.map((msg, i) => (
                    <div key={i}>
                      {msg.from === "ai" ? (
                        <div style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
                          <div style={{ width: 30, height: 30, borderRadius: "50%", background: C, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 15, flexShrink: 0 }}>🇵🇹</div>
                          <div>
                            <div style={s.bubble(true)}>
                              <div style={{ fontWeight: 500, marginBottom: 3 }}>{msg.pt}</div>
                              <div style={{ fontSize: 13, color: "#555" }}>{msg.zh}</div>
                            </div>
                            {msg.correction && <div style={{ fontSize: 12, color: "#c0392b", background: "#fdecea", borderRadius: 6, padding: "4px 8px", marginTop: 4 }}>✏️ {msg.correction}</div>}
                            {msg.hint && <div style={{ fontSize: 12, color: "#2980b9", marginTop: 4 }}>💬 {msg.hint}</div>}
                            <button onClick={() => speak(msg.pt)} style={{ background: "none", border: "none", cursor: "pointer", color: "#aaa", fontSize: 12, marginTop: 4 }}>🔊 朗读</button>
                          </div>
                        </div>
                      ) : (
                        <div style={{ display: "flex", justifyContent: "flex-end" }}>
                          <div style={s.bubble(false)}>{msg.text}</div>
                        </div>
                      )}
                    </div>
                  ))}
                  {streamingChat && (
                    <div style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
                      <div style={{ width: 30, height: 30, borderRadius: "50%", background: C, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 15, flexShrink: 0 }}>🇵🇹</div>
                      <div style={s.bubble(true)}>
                        {streamingChat.pt
                          ? <><div style={{ fontWeight: 500, marginBottom: 3 }}>{streamingChat.pt}<span style={{ opacity: 0.3 }}>▌</span></div><div style={{ fontSize: 13, color: "#555" }}>{streamingChat.zh}</div></>
                          : <span style={{ color: "#aaa" }}>正在输入...</span>}
                      </div>
                    </div>
                  )}
                  <div ref={chatEndRef} />
                </div>

                <div style={{ display: "flex", gap: 8 }}>
                  <input value={chatInput} onChange={e => setChatInput(e.target.value)}
                    onKeyDown={e => e.key === "Enter" && sendChat()}
                    placeholder="用葡语或中文回复..." style={s.input} />
                  <button onClick={sendChat} disabled={!chatInput.trim() || chatLoading} style={s.sendBtn(chatInput.trim() && !chatLoading)}>➤</button>
                </div>
              </div>
            )}
          </div>
        )}

        {tab === "phrases" && (
          <div>
            <p style={{ fontSize: 14, color: "#666", marginBottom: 16 }}>点击 🔊 听欧洲葡语发音</p>
            {PHRASES.map((p, i) => (
              <div key={i} style={{ ...s.card, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 16, fontWeight: 600, color: C, marginBottom: 2 }}>{p.pt}</div>
                  <div style={{ fontSize: 13, color: "#555", marginBottom: 2 }}>{p.zh}</div>
                  <div style={{ fontSize: 12, color: "#aaa", fontFamily: "monospace" }}>{p.phonetic}</div>
                </div>
                <button onClick={() => { setPhrasePlaying(i); speak(p.pt); setTimeout(() => setPhrasePlaying(null), 2000); }}
                  style={{ background: phrasePlaying === i ? "#EBF5FB" : "transparent", border: "none", cursor: "pointer", fontSize: 22, padding: "4px 8px", borderRadius: 8, flexShrink: 0 }}>
                  🔊
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
