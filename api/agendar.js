const agenda = require('./_lib/agenda');

const texto = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, max);

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ erro: 'metodo' });
  const b = req.body && typeof req.body === 'object' ? req.body : {};
  const lead = { nome: texto(b.nome, 80), empresa: texto(b.empresa, 100), email: texto(b.email, 120), whatsapp: String(b.whatsapp || '').replace(/\D/g, '').slice(0, 13) };
  const inicio = Date.parse(b.inicio);

  // "site" é um campo invisível: só robô preenche.
  if (b.site || !lead.nome || !lead.empresa || lead.whatsapp.length < 12 || !/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(lead.email)) {
    return res.status(400).json({ erro: 'dados_invalidos' });
  }
  if (!agenda.horariosPossiveis().includes(inicio)) return res.status(409).json({ erro: 'horario_indisponivel' });
  if (!agenda.configurada()) return res.status(503).json({ erro: 'agenda_nao_configurada' });
  try {
    const evento = await agenda.agendar(inicio, lead);
    if (!evento) return res.status(409).json({ erro: 'horario_indisponivel' });
    res.status(200).json({ ok: true, meet: evento.hangoutLink || '' });
  } catch (e) {
    console.error(e.message);
    res.status(502).json({ erro: 'agenda_indisponivel' });
  }
};
