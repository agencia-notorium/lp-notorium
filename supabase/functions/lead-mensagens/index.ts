import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { chaveFone, decidir, MODELOS, textoFinal } from './regras.js'

// Mensagens automáticas de WhatsApp para quem se cadastra ou marca reunião.
// Chamada pelo pg_cron. Desligada enquanto automacao_leads.ativo = false; com
// telefone_teste preenchido, só esse número recebe. Responde só contagens.
const BASE = Deno.env.get('SUPABASE_URL')!
const SERVICO = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const URL_REUNIOES = 'https://lp.agencianotorium.com.br/api/reunioes'
const FONTES = ['lp-aplicacao', 'meta-form-nativo']
const MAX_POR_RODADA = 20
const db = createClient(BASE, SERVICO)

const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } })
const b64 = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b)))

// A chave privada nasce aqui e só esta função lê. A página guarda apenas a pública.
async function chaves(cfg: any) {
  if (!cfg.chave_privada) {
    const par = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']) as CryptoKeyPair
    const { error } = await db.from('automacao_leads').update({
      chave_privada: await crypto.subtle.exportKey('jwk', par.privateKey),
      chave_publica: await crypto.subtle.exportKey('jwk', par.publicKey),
    }).eq('id', 1).is('chave_privada', null)
    if (error) throw new Error('Banco: ' + error.message)
    const { data } = await db.from('automacao_leads').select('*').eq('id', 1).single()
    cfg = data
  }
  return cfg
}

async function lerReunioes(cfg: any): Promise<any[] | null> {
  try {
    const k = await crypto.subtle.importKey('jwk', cfg.chave_privada, { name: 'Ed25519' }, false, ['sign'])
    const ts = String(Date.now())
    const ass = b64(await crypto.subtle.sign('Ed25519', k, new TextEncoder().encode('reunioes:' + ts)))
    const r = await fetch(URL_REUNIOES, { headers: { 'x-ts': ts, 'x-assinatura': ass }, signal: AbortSignal.timeout(15000) })
    if (!r.ok) throw new Error('página respondeu ' + r.status)
    const b = await r.json()
    if (!Array.isArray(b.reunioes)) throw new Error('resposta inesperada')
    return b.reunioes
  } catch (e) { console.error('Agenda não lida:', String(e)); return null }
}

async function contatoDe(m: any): Promise<string | null> {
  if (m.contatoId) return m.contatoId
  const { data } = await db.from('contacts').select('id, whatsapp').ilike('whatsapp', '%' + m.para.slice(-8)).limit(10)
  return data?.find((c: any) => chaveFone(c.whatsapp) === chaveFone(m.para))?.id ?? null
}

async function conversaDe(contato: string, para: string): Promise<string> {
  const { data: ja } = await db.from('conversations').select('id, external_id').eq('contact_id', contato)
    .eq('channel', 'whatsapp').neq('status', 'closed').order('last_message_at', { ascending: false }).limit(1).maybeSingle()
  if (ja) {
    if (!ja.external_id) await db.from('conversations').update({ external_id: para }).eq('id', ja.id)
    return ja.id
  }
  const { data, error } = await db.from('conversations').insert([{
    contact_id: contato, channel: 'whatsapp', status: 'unassigned', external_id: para, last_message_at: new Date().toISOString(),
  }]).select('id').single()
  if (error) throw error
  return data.id
}

Deno.serve(async (req) => {
  try {
    const corpo = await req.json().catch(() => ({}))
    const { data, error } = await db.from('automacao_leads').select('*').eq('id', 1).single()
    if (error) throw new Error('Banco: ' + error.message)
    const conf = await chaves(data)

    if (corpo.diagnostico) {
      const r = await fetch(`${BASE}/functions/v1/whatsapp-send`, {
        method: 'POST', headers: { Authorization: `Bearer ${SERVICO}`, 'Content-Type': 'application/json' }, body: '{}',
      })
      const lidas = await lerReunioes(conf)
      return json({ ativo: conf.ativo, teste: !!conf.telefone_teste, envio_autorizado: r.status === 400, agenda: lidas ? 'ok' : 'indisponivel', chave_publica: conf.chave_publica })
    }
    if (!conf.ativo && !conf.telefone_teste) return json({ status: 'desligada' })

    const agora = Date.now()
    const desde = new Date(agora - 6 * 3600000).toISOString()
    const [{ data: wl, error: e1 }, { data: env, error: e2 }, reunioes] = await Promise.all([
      db.from('webhook_leads').select('id, source, payload, contact_id, received_at').in('source', FONTES).gte('received_at', desde),
      db.from('automacao_envios').select('chave, criado_em').gte('criado_em', new Date(agora - 40 * 86400000).toISOString()).order('criado_em', { ascending: false }).limit(1000),
      lerReunioes(conf),
    ])
    if (e1 || e2) throw new Error('Banco: ' + (e1 ?? e2)!.message)

    const leads = []
    for (const w of wl ?? []) {
      let jaRespondido = !w.contact_id
      if (w.contact_id) {
        const { data: m } = await db.from('messages').select('id, conversations!inner(contact_id)')
          .eq('conversations.contact_id', w.contact_id).eq('direction', 'outbound').gte('created_at', w.received_at).limit(1)
        jaRespondido = !!m?.length
      }
      leads.push({ id: w.id, fonte: w.source, nome: w.payload?.nome, whatsapp: w.payload?.whatsapp, contatoId: w.contact_id, recebidoEm: Date.parse(w.received_at), jaRespondido })
    }

    const fila = decidir({
      agora, leads, reunioes,
      cfg: { ativo: conf.ativo, telefoneTeste: conf.telefone_teste, ativadoEm: Date.parse(conf.ativado_em ?? new Date(agora).toISOString()) },
      feitos: new Map((env ?? []).map((e: any) => [e.chave, Date.parse(e.criado_em)])),
    }).slice(0, MAX_POR_RODADA)

    const n = { enviadas: 0, falhas: 0, sem_contato: 0 }
    for (const m of fila) {
      const contato = await contatoDe(m)
      if (!contato) { n.sem_contato++; console.warn('Sem contato no CRM para', m.chave.split(':')[0]); continue }
      // Reserva antes de enviar: a chave única impede mensagem repetida.
      const { error: dup } = await db.from('automacao_envios').insert([{ chave: m.chave, tipo: m.tipo, contact_id: contato, situacao: 'enviando' }])
      if (dup) continue
      let situacao = 'enviada', erro: string | null = null
      try {
        const conversa = await conversaDe(contato, m.para)
        const r = await fetch(`${BASE}/functions/v1/whatsapp-send`, {
          method: 'POST', headers: { Authorization: `Bearer ${SERVICO}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            conversationId: conversa, content: textoFinal(m.tipo, m.params),
            templateName: MODELOS[m.tipo as keyof typeof MODELOS], languageCode: 'pt_BR',
            components: [{ type: 'body', parameters: m.params.map((text: string) => ({ type: 'text', text })) }],
          }), signal: AbortSignal.timeout(20000),
        })
        const b = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(b.error ?? 'HTTP ' + r.status)
        n.enviadas++
      } catch (e) { situacao = 'falhou'; erro = String(e).slice(0, 300); n.falhas++; console.error('Falha no envio', m.tipo, erro) }
      await db.from('automacao_envios').update({ situacao, erro }).eq('chave', m.chave)
    }
    return json({ status: reunioes ? 'ok' : 'agenda_indisponivel', ...n })
  } catch (e) {
    console.error('Automação falhou:', String(e))
    return json({ status: 'erro' }, 500)
  }
})
