// AI apps Dossier can hand a prompt to. Pre-fill where the app supports ?q=, otherwise copy and open.

export const PROVIDERS = [
  { id: "chatgpt", name: "ChatGPT", url: q => `https://chatgpt.com/?q=${encodeURIComponent(q)}`, home: "https://chatgpt.com/", prefill: true },
  { id: "claude", name: "Claude", url: q => `https://claude.ai/new?q=${encodeURIComponent(q)}`, home: "https://claude.ai/new", prefill: true },
  { id: "gemini", name: "Gemini", url: null, home: "https://gemini.google.com/app", prefill: false },
  { id: "perplexity", name: "Perplexity", url: q => `https://www.perplexity.ai/search?q=${encodeURIComponent(q)}`, home: "https://www.perplexity.ai/", prefill: true },
  { id: "copilot", name: "Copilot", url: q => `https://copilot.microsoft.com/?q=${encodeURIComponent(q)}`, home: "https://copilot.microsoft.com/", prefill: true }
];

// Long URLs get cut or rejected by some apps; above this we copy and open the app's home instead.
export const MAX_URL = 7000;

export function target(id, prompt) {
  const p = PROVIDERS.find(x => x.id === id) || PROVIDERS[0];
  if (!p.prefill || !p.url) return { provider: p, href: p.home, prefilled: false };
  const href = p.url(prompt);
  if (href.length > MAX_URL) return { provider: p, href: p.home, prefilled: false };
  return { provider: p, href, prefilled: true };
}
