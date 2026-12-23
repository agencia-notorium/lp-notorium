// Decide quais mensagens enviar. Sem rede e sem banco: dá para testar tudo com node.
export const MODELOS = {
  recebida: 'notorium_aplicacao_recebida',
  confirmada: 'notorium_reuniao_confirmada',
  lembrete2h: 'notorium_reuniao_lembrete_2h',
  lembrete15: 'notorium_reuniao_lembrete_15min',
}
const MIN = 60000
export const digitos = (v) => String(v ?? '').replace(/\D/g, '')
// Compara sem DDI e sem depender do nono dígito: DDD + 8 últimos.
export const chaveFone = (v) => {
  let d = digitos(v)
  if (d.length >= 12 && d.startsWith('55')) d = d.slice(2)
  return d.length >= 10 ? d.slice(0, 2) + d.slice(-8) : ''
}
export const comDDI = (v) => { const d = digitos(v); return d.length === 10 || d.length === 11 ? '55' + d : d }
const primeiroNome = (n) => (String(n ?? '').trim().split(/\s+/)[0] || 'tudo bem').slice(0, 30)
const fmt = (ms, o) => new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', ...o }).format(ms)
export const hora = (ms) => { const [h, m] = fmt(ms, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).split(':'); return Number(h) + 'h' + (m === '00' ? '' : m) }
export const diaHora = (ms) => fmt(ms, { weekday: 'long', day: 'numeric', month: 'long' }) + ', às ' + hora(ms)
const SEM_LINK = 'está no convite que enviamos para o seu e-mail'

/**
 * cfg: { ativo, ativadoEm (ms), telefoneTeste }
 * leads: [{ id, fonte, nome, whatsapp, recebidoEm, jaRespondido }]
 * reunioes: lista, ou null quando a agenda não respondeu
 * feitos: Map chave -> ms do envio
 */
export function decidir({ agora, cfg, leads, reunioes, feitos }) {
  const teste = chaveFone(cfg.telefoneTeste)
  if (!cfg.ativo && !teste) return []
  const permitido = (nome, fone) => {
    if (!chaveFone(fone)) return false
    if (!cfg.ativo) return chaveFone(fone) === teste
    return chaveFone(fone) === teste || !/^teste\b/i.test(String(nome ?? '').trim())
  }
  const saida = []
  const usar = (m) => { if (!feitos.has(m.chave) && !saida.some((s) => s.chave === m.chave)) saida.push(m) }

  for (const r of reunioes ?? []) {
    if (!permitido(r.nome, r.whatsapp)) continue
    const falta = r.inicio - agora
    const base = `reuniao:${r.id}:${r.inicio}`
    const link = r.meet || SEM_LINK
    const comum = { para: comDDI(r.whatsapp), nome: r.nome }
    const confirmadaEm = feitos.get(base + ':confirmada')
    const nova = r.atualizadaEm >= cfg.ativadoEm
    if (nova && confirmadaEm === undefined && falta > 20 * MIN) {
      usar({ ...comum, tipo: 'confirmada', chave: base + ':confirmada', params: [primeiroNome(r.nome), diaHora(r.inicio), link] })
      continue
    }
    // Quem acabou de receber a confirmação não precisa do lembrete de 2 horas.
    if (falta > 100 * MIN && falta <= 120 * MIN && !(confirmadaEm > agora - 60 * MIN))
      usar({ ...comum, tipo: 'lembrete2h', chave: base + ':2h', params: [primeiroNome(r.nome), hora(r.inicio)] })
    if (falta > 9 * MIN && falta <= 16 * MIN)
      usar({ ...comum, tipo: 'lembrete15', chave: base + ':15min', params: [primeiroNome(r.nome), link] })
  }

  const comReuniao = new Set((reunioes ?? []).map((r) => chaveFone(r.whatsapp)))
  for (const l of leads) {
    if (!permitido(l.nome, l.whatsapp) || l.jaRespondido || l.recebidoEm < cfg.ativadoEm) continue
    const idade = agora - l.recebidoEm
    if (idade > 6 * 60 * MIN) continue
    if (l.fonte === 'lp-aplicacao') {
      // Só com a agenda lida dá para saber se a pessoa marcou horário.
      if (reunioes === null || idade < 10 * MIN) continue
    }
    if (comReuniao.has(chaveFone(l.whatsapp))) continue
    const dia = new Date(l.recebidoEm - 3 * 3600000).toISOString().slice(0, 10)
    usar({ para: comDDI(l.whatsapp), nome: l.nome, contatoId: l.contatoId, tipo: 'recebida', chave: `recebida:${chaveFone(l.whatsapp)}:${dia}`, params: [primeiroNome(l.nome)] })
  }
  return saida
}

export function textoFinal(tipo, p) {
  return {
    recebida: `Oi, ${p[0]}! Aqui é da Agência Notorium. Recebemos a sua aplicação.\n\nUm consultor vai falar com você por aqui para marcar a reunião.`,
    confirmada: `Oi, ${p[0]}! Sua reunião com a Agência Notorium está confirmada para ${p[1]}.\n\nLink da chamada: ${p[2]}\n\nSe precisar mudar o horário, responda esta mensagem.`,
    lembrete2h: `Oi, ${p[0]}! Sua reunião com a Agência Notorium é hoje, às ${p[1]}. Está tudo certo para você?`,
    lembrete15: `Oi, ${p[0]}! Sua reunião com a Agência Notorium começa em 15 minutos.\n\nLink da chamada: ${p[1]}\n\nAté já!`,
  }[tipo]
}
