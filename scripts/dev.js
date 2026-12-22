// Prévia local: node scripts/dev.js. Sem credenciais do Google, usa uma agenda simulada.
const http = require('http'), fs = require('fs'), path = require('path');
const agenda = require('../api/_lib/agenda');
const raiz = path.join(__dirname, '..');
const tipos = { '.html': 'text/html; charset=utf-8', '.webp': 'image/webp', '.jpg': 'image/jpeg' };

if (!agenda.configurada()) {
  console.log('Agenda SIMULADA');
  const tomados = new Set();
  agenda.configurada = () => true;
  agenda.horariosLivres = async () => agenda.horariosPossiveis().filter((h, i) => i % 3 !== 1 && !tomados.has(h));
  agenda.agendar = async (h) => (tomados.has(h) ? null : (tomados.add(h), { hangoutLink: '' }));
}
const rotas = { '/api/horarios': require('../api/horarios'), '/api/agendar': require('../api/agendar') };

http.createServer(async (req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  res.status = (c) => { res.statusCode = c; return res; };
  res.json = (o) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(o)); };
  if (rotas[url]) {
    let corpo = ''; for await (const p of req) corpo += p;
    try { req.body = corpo ? JSON.parse(corpo) : {}; } catch { req.body = {}; }
    return rotas[url](req, res);
  }
  let arq = path.join(raiz, url === '/' ? 'index.html' : url);
  if (!path.extname(arq)) arq += '.html';
  if (!arq.startsWith(raiz + path.sep) || !tipos[path.extname(arq)] || !fs.existsSync(arq)) return res.status(404).end('404');
  res.setHeader('Content-Type', tipos[path.extname(arq)]);
  fs.createReadStream(arq).pipe(res);
}).listen(4321, '127.0.0.1', () => console.log('http://localhost:4321/aplicacao'));
