const agenda = require('./_lib/agenda');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') return res.status(405).json({ erro: 'metodo' });
  if (!agenda.configurada()) return res.status(503).json({ erro: 'agenda_nao_configurada' });
  try {
    const livres = await agenda.horariosLivres();
    res.status(200).json({ duracaoMin: agenda.REGRAS.duracaoMin, horarios: livres.map((h) => new Date(h).toISOString()) });
  } catch (e) {
    console.error(e.message);
    res.status(502).json({ erro: 'agenda_indisponivel' });
  }
};
