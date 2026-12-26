import { json, requireSession } from '../lib/auth.js';
import { getData } from '../lib/source.js';
import { askAI, offlineAnswer } from '../lib/agent.js';
export async function POST(req) {
  const { response } = await requireSession(req);
  if (response) return response;
  const body = await req.json().catch(() => ({}));
  const messages = (Array.isArray(body.messages) ? body.messages : [])
    .filter((m) => m && ['user', 'assistant'].includes(m.role) && typeof m.content === 'string')
    .slice(-12).map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }));
  if (!messages.length || messages.at(-1).role !== 'user') return json({ error: 'Ask a question first.' }, 400);
  const data = await getData();
  try {
    const { reply, model } = await askAI(req, data, messages);
    return json({ reply, mode: 'ai', model });
  } catch (e) {
    console.error('Ask Agent AI error:', e.message);
    return json({ reply: offlineAnswer(messages.at(-1).content, data), mode: 'offline', error: e.message });
  }
}
