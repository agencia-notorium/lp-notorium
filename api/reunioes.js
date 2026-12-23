const crypto = require('node:crypto');
const agenda = require('./_lib/agenda');

// Chave pública do CRM (função lead-mensagens). Só confere a assinatura; não abre nada sozinha.
const CRM = { kty: 'OKP', crv: 'Ed25519', x: 'M97RZ-i7PATEaorw2pxbwPhvH6RxoBVW-VSoW6YaRjs' };

function assinado(headers, chave) {
  const ts = String(headers['x-ts'] || ''), ass = String(headers['x-assinatura'] || '');
  if (!/^\d{13}$/.test(ts) || Math.abs(Date.now() - Number(ts)) > 5 * 60000) return false;
  try {
    return crypto.verify(null, Buffer.from('reunioes:' + ts), crypto.createPublicKey({ key: chave, format: 'jwk' }), Buffer.from(ass, 'base64'));
  } catch { return false; }
}

const criar = (chave) => async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') return res.status(405).json({ erro: 'metodo' });
  // A resposta tem nome e telefone de clientes: só o CRM pode ler.
  if (!assinado(req.headers, chave)) return res.status(401).json({ erro: 'nao_autorizado' });
  if (!agenda.configurada()) return res.status(503).json({ erro: 'agenda_nao_configurada' });
  try {
    res.status(200).json({ reunioes: await agenda.reunioesMarcadas() });
  } catch (e) {
    console.error(e.message);
    res.status(502).json({ erro: 'agenda_indisponivel' });
  }
};

module.exports = criar(CRM);
module.exports.criar = criar;
