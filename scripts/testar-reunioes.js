// node scripts/testar-reunioes.js — leitura das reuniões e trava de acesso, sem falar com o Google.
const assert = require('node:assert/strict'), crypto = require('node:crypto');
const agenda = require('../api/_lib/agenda'), criar = require('../api/reunioes').criar;
const desc = 'Aplicação pela landing page\n\nNome: Ana Lima\nWhatsApp: 5527999990001\nE-mail: a@b.co\nEmpresa: X';
const ev = { id: 'lp1', status: 'confirmed', updated: '2027-01-02T10:00:00Z', start: { dateTime: '2027-01-04T10:00:00-03:00' }, hangoutLink: 'https://meet', description: desc };
assert.deepEqual(agenda.resumir(ev), { id: 'lp1', inicio: Date.parse('2027-01-04T13:00:00Z'), atualizadaEm: Date.parse('2027-01-02T10:00:00Z'), meet: 'https://meet', nome: 'Ana Lima', whatsapp: '5527999990001' });
assert.equal(agenda.resumir({ ...ev, description: desc.replace(/\n/g, '<br>') }).nome, 'Ana Lima');
assert.equal(agenda.resumir({ ...ev, description: 'Almoço' }), null);
assert.equal(agenda.resumir({ ...ev, status: 'cancelled' }), null);
assert.equal(agenda.resumir({ ...ev, attendees: [{ email: 'a@b.co', responseStatus: 'declined' }] }), null);
(async () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const rota = criar(publicKey.export({ format: 'jwk' }));
  agenda.configurada = () => true; agenda.reunioesMarcadas = async () => [];
  const chamar = async (h, method = 'GET') => { let c; const res = { setHeader() {}, status(x) { c = x; return this; }, json() {} }; await rota({ method, headers: h }, res); return c; };
  const assinar = (ts, k = privateKey) => ({ 'x-ts': String(ts), 'x-assinatura': crypto.sign(null, Buffer.from('reunioes:' + ts), k).toString('base64') });
  assert.equal(await chamar(assinar(Date.now())), 200);
  assert.equal(await chamar({}), 401);
  assert.equal(await chamar(assinar(Date.now() - 6 * 60000)), 401);
  assert.equal(await chamar({ ...assinar(Date.now()), 'x-ts': String(Date.now() + 5) }), 401);
  assert.equal(await chamar(assinar(Date.now(), crypto.generateKeyPairSync('ed25519').privateKey)), 401);
  assert.equal(await chamar(assinar(Date.now()), 'POST'), 405);
  console.log('ok');
})();
