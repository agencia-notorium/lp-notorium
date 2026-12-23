// Regras da agenda e conversa com o Google Agenda. Sem dependências externas.
const FUSO = '-03:00'; // Brasília, sem horário de verão

const REGRAS = {
  duracaoMin: 45,
  // Início e fim de cada turno de atendimento, em minutos do dia.
  turnos: [[9 * 60, 12 * 60], [14 * 60, 18 * 60]],
  diasSemana: [1, 2, 3, 4, 5],
  antecedenciaMin: 4 * 60,
  // Antes deste dia quem atende é o dono da conta, então a agenda principal dele também bloqueia horário.
  closerComeca: '2027-01-04',
  diasAFrente: 14,
  semAtendimento: ['2026-12-24', '2026-12-25', '2026-12-31', '2027-01-01']
};

const configurada = () => ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REFRESH_TOKEN'].every((k) => process.env[k]);
const calendario = () => process.env.GOOGLE_CALENDAR_ID || 'primary';

function horariosPossiveis(agora = Date.now()) {
  const lista = [];
  const minimo = agora + REGRAS.antecedenciaMin * 60000;
  for (let i = 0; i <= REGRAS.diasAFrente; i++) {
    const dia = new Date(agora - 3 * 3600000 + i * 86400000).toISOString().slice(0, 10);
    if (REGRAS.semAtendimento.includes(dia)) continue;
    if (!REGRAS.diasSemana.includes(new Date(dia + 'T12:00:00Z').getUTCDay())) continue;
    const zero = Date.parse(dia + 'T00:00:00' + FUSO);
    for (const [de, ate] of REGRAS.turnos) {
      for (let m = de; m + REGRAS.duracaoMin <= ate; m += REGRAS.duracaoMin) {
        const inicio = zero + m * 60000;
        if (inicio >= minimo) lista.push(inicio);
      }
    }
  }
  return lista;
}

const fimDe = (inicio) => inicio + REGRAS.duracaoMin * 60000;
const semConflito = (inicio, ocupados) =>
  !ocupados.some((o) => inicio < Date.parse(o.end) && fimDe(inicio) > Date.parse(o.start));

async function token() {
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID,
      client_secret: process.env.GOOGLE_CLIENT_SECRET,
      refresh_token: process.env.GOOGLE_REFRESH_TOKEN,
      grant_type: 'refresh_token'
    })
  });
  if (!r.ok) throw new Error('Google recusou a credencial: ' + r.status);
  return (await r.json()).access_token;
}

async function google(tk, caminho, corpo) {
  return fetch('https://www.googleapis.com/calendar/v3' + caminho, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + tk, 'Content-Type': 'application/json' },
    body: JSON.stringify(corpo)
  });
}

async function ocupados(tk, de, ate) {
  const troca = Date.parse(REGRAS.closerComeca + 'T00:00:00' + FUSO);
  const ids = [calendario()];
  if (de < troca && !ids.includes('primary')) ids.push('primary');
  const r = await google(tk, '/freeBusy', {
    timeMin: new Date(de).toISOString(), timeMax: new Date(ate).toISOString(), items: ids.map((id) => ({ id }))
  });
  if (!r.ok) throw new Error('Falha ao consultar a agenda: ' + r.status);
  const { calendars } = await r.json();
  return ids.flatMap((id, i) => {
    const cal = calendars[id];
    // Sem isto, uma agenda inacessível pareceria totalmente livre.
    if (!cal || cal.errors) throw new Error('Agenda inacessível');
    // Da agenda principal, só vale o que começa antes da chegada do closer.
    return i === 0 ? cal.busy : cal.busy.filter((o) => Date.parse(o.start) < troca)
      .map((o) => ({ start: o.start, end: new Date(Math.min(Date.parse(o.end), troca)).toISOString() }));
  });
}

async function horariosLivres() {
  const possiveis = horariosPossiveis();
  if (!possiveis.length) return [];
  const busy = await ocupados(await token(), possiveis[0], fimDe(possiveis[possiveis.length - 1]));
  return possiveis.filter((h) => semConflito(h, busy));
}

// Devolve o evento criado, ou null se o horário já foi ocupado.
async function agendar(inicio, lead) {
  const tk = await token();
  const livre = async () => semConflito(inicio, await ocupados(tk, inicio, fimDe(inicio)));
  if (!(await livre())) return null;

  const evento = {
    summary: 'Reunião Notorium · ' + lead.empresa,
    description: [
      'Aplicação pela landing page', '',
      'Nome: ' + lead.nome, 'WhatsApp: ' + lead.whatsapp, 'E-mail: ' + lead.email, 'Empresa: ' + lead.empresa
    ].join('\n'),
    start: { dateTime: new Date(inicio).toISOString(), timeZone: 'America/Sao_Paulo' },
    end: { dateTime: new Date(fimDe(inicio)).toISOString(), timeZone: 'America/Sao_Paulo' },
    attendees: [{ email: lead.email, displayName: lead.nome }],
    conferenceData: { createRequest: { requestId: 'lp' + inicio + Math.random().toString(36).slice(2), conferenceSolutionKey: { type: 'hangoutsMeet' } } },
    reminders: { useDefault: false, overrides: [{ method: 'email', minutes: 1440 }, { method: 'popup', minutes: 30 }] }
  };
  const caminho = '/calendars/' + encodeURIComponent(calendario()) + '/events?conferenceDataVersion=1&sendUpdates=all';
  // O ID derivado do horário impede que dois envios simultâneos criem duas reuniões.
  let r = await google(tk, caminho, { ...evento, id: 'lp' + inicio });
  if (r.status === 409) {
    // O ID também fica preso por reunião cancelada: se o horário está livre, cria com ID novo.
    if (!(await livre())) return null;
    r = await google(tk, caminho, evento);
  }
  if (!r.ok) throw new Error('Falha ao criar a reunião: ' + r.status);
  return r.json();
}

// Reuniões marcadas pela página, para o CRM mandar confirmação e lembretes.
async function reunioesMarcadas(agora = Date.now()) {
  const q = new URLSearchParams({
    singleEvents: 'true', orderBy: 'startTime', maxResults: '250',
    timeMin: new Date(agora).toISOString(), timeMax: new Date(agora + 40 * 86400000).toISOString()
  });
  const r = await fetch('https://www.googleapis.com/calendar/v3/calendars/' + encodeURIComponent(calendario()) + '/events?' + q, {
    headers: { Authorization: 'Bearer ' + await token() }
  });
  if (!r.ok) throw new Error('Falha ao ler as reuniões: ' + r.status);
  return ((await r.json()).items || []).map(resumir).filter(Boolean);
}

// Devolve null para o que não veio da página, foi cancelado ou recusado pelo convidado.
function resumir(ev) {
  const texto = String(ev.description || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '');
  const campo = (nome) => (texto.match(new RegExp('^' + nome + ': (.*)$', 'm')) || [])[1]?.trim() || '';
  const inicio = Date.parse(ev.start?.dateTime);
  if (!texto.startsWith('Aplicação pela landing page') || ev.status === 'cancelled' || !inicio) return null;
  if ((ev.attendees || []).some((a) => a.email === campo('E-mail') && a.responseStatus === 'declined')) return null;
  return { id: ev.id, inicio, atualizadaEm: Date.parse(ev.updated) || 0, meet: ev.hangoutLink || '', nome: campo('Nome'), whatsapp: campo('WhatsApp') };
}

module.exports = { REGRAS, configurada, horariosPossiveis, semConflito, horariosLivres, agendar, reunioesMarcadas, resumir };
