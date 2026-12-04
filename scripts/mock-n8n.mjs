#!/usr/bin/env node
/**
 * Simulador del webhook de n8n SOLO PARA DESARROLLO (Etapa 7).
 *
 * Permite probar el chat, el transporte Express <-> n8n y las confirmaciones antes de montar los
 * workflows reales (Etapa 8). No usa IA ni consulta la base de datos: responde según palabras clave.
 *
 *   node --env-file=.env scripts/mock-n8n.mjs
 *   y en .env:  N8N_WEBHOOK_URL=http://127.0.0.1:5678/webhook/biblioteca-chat
 *
 * Mensajes de prueba:
 *   "demo tabla" · "demo lista" · "demo error" · "demo lento"
 *   "prepara un préstamo para el cliente 1 con el ejemplar 2"       -> propone loan.create
 *   "prepara la devolución del ejemplar prestado 5 dañado"           -> propone return.register
 *   "bloquea al cliente 3"                                            -> propone client.set_status
 */
import http from 'node:http';

export function createMockServer({ token, delayMs = 70000 } = {}) {
  return http.createServer((req, res) => {
    if (req.method !== 'POST') { res.writeHead(405).end(); return; }
    if (token && req.headers.authorization !== `Bearer ${token}`) { res.writeHead(401).end('unauthorized'); return; }
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; if (raw.length > 1e6) req.destroy(); });
    req.on('end', async () => {
      let body; try { body = JSON.parse(raw); } catch { res.writeHead(400).end(); return; }
      const send = (obj, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
      const text = String(body.message ?? '').toLowerCase();
      const propose = async (type, payload) => {
        const response = await fetch(`${body.apiBaseUrl}/ai-service/actions/propose`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Service-Token': process.env.N8N_SERVICE_SECRET ?? '', 'X-Delegation-Token': body.delegationToken },
          body: JSON.stringify({ type, payload })
        });
        const json = await response.json().catch(() => ({}));
        if (!response.ok) return send({ reply: `No pude preparar la operación: ${json.message ?? response.status}` });
        return send({ reply: `${json.data.summary}. Revisa los datos y confirma con el botón de la tarjeta.` });
      };
      try {
        if (text.includes('demo error')) return send({ error: 'boom' }, 500);
        if (text.includes('demo lento')) return setTimeout(() => send({ reply: 'Ya terminé.' }), delayMs);
        if (text.includes('demo tabla')) return send([{ reply: 'Ejemplo de resultado estructurado.', data: { type: 'table', title: 'Libros (demostración)', columns: [{ key: 'title', label: 'Título' }, { key: 'available', label: 'Disponibles' }], rows: [{ title: 'Clean Code', available: 2 }, { title: 'Refactoring', available: 0 }] } }]);
        if (text.includes('demo lista')) return send({ output: 'Ejemplo de lista.', data: { type: 'list', items: [{ title: 'Primer elemento', subtitle: 'Detalle' }, { title: 'Segundo elemento' }] } });
        let m;
        if ((m = text.match(/pr[eé]stamo.*cliente\s+(\d+).*ejemplar(?:es)?\s+([\d,\sy]+)/))) return await propose('loan.create', { clientId: Number(m[1]), copyIds: m[2].match(/\d+/g).map(Number) });
        if ((m = text.match(/devoluci[oó]n.*?(\d+)/))) return await propose('return.register', { loanDetailId: Number(m[1]), copyCondition: text.includes('dañad') ? 'damaged' : text.includes('perdid') ? 'lost' : 'good' });
        if ((m = text.match(/(bloquea|desactiva|activa).*cliente\s+(\d+)/))) return await propose('client.set_status', { clientId: Number(m[2]), status: m[1] === 'bloquea' ? 'blocked' : m[1] === 'desactiva' ? 'inactive' : 'active' });
        return send({ reply: `Recibí tu mensaje (${body.message.length} caracteres) como ${body.administrator?.name}. Este es el simulador de n8n; los workflows reales llegan en la Etapa 8. Prueba: "demo tabla", "demo lista" o "prepara un préstamo para el cliente 1 con el ejemplar 2".` });
      } catch (error) { send({ reply: `Error del simulador: ${error.message}` }, 500); }
    });
  });
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('mock-n8n.mjs')) {
  const port = Number(process.env.MOCK_N8N_PORT ?? 5678);
  createMockServer({ token: process.env.N8N_WEBHOOK_TOKEN }).listen(port, '127.0.0.1', () => console.log(`Simulador de n8n en http://127.0.0.1:${port}/webhook/biblioteca-chat`));
}
