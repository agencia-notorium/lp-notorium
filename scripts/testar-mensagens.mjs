// node scripts/testar-mensagens.mjs — regras das mensagens automáticas, sem enviar nada.
import assert from 'node:assert/strict'
import { decidir, chaveFone, diaHora, hora, textoFinal } from '../supabase/functions/lead-mensagens/regras.js'
const MIN = 60000, agora = Date.parse('2027-01-04T11:00:00Z') // 8h em Brasília
const F = '5527999990001'
const roda = (o = {}) => decidir({ agora, leads: [], reunioes: [], feitos: new Map(), ...o, cfg: { ativo: true, ativadoEm: agora - 1440 * MIN, telefoneTeste: null, ...o.cfg } }).map((m) => m.tipo)
const lead = (o) => ({ id: 'l', fonte: 'meta-form-nativo', nome: 'Ana Lima', whatsapp: F, contatoId: 'c', recebidoEm: agora - 2 * MIN, jaRespondido: false, ...o })
const reuniao = (falta, o) => ({ id: 'e', inicio: agora + falta * MIN, atualizadaEm: agora - 5 * MIN, nome: 'Ana Lima', whatsapp: F, meet: 'https://meet.google.com/x', ...o })
const conf = (r, ha) => new Map([[`reuniao:${r.id}:${r.inicio}:confirmada`, agora - ha * MIN]])
const ok = (nome, a, b) => { assert.deepEqual(a, b, nome); console.log('ok ·', nome) }

ok('desligada não envia', roda({ cfg: { ativo: false }, leads: [lead()], reunioes: [reuniao(300)] }), [])
ok('modo teste só para o número de teste', roda({ cfg: { ativo: false, telefoneTeste: '27 99999-0002' }, leads: [lead(), lead({ whatsapp: '27999990002' })] }), ['recebida'])
ok('formulário nativo recebe na hora', roda({ leads: [lead()] }), ['recebida'])
ok('página espera 10 minutos', roda({ leads: [lead({ fonte: 'lp-aplicacao' })] }), [])
ok('página sem reunião recebe depois', roda({ leads: [lead({ fonte: 'lp-aplicacao', recebidoEm: agora - 12 * MIN })] }), ['recebida'])
ok('página com reunião só recebe a confirmação', roda({ leads: [lead({ fonte: 'lp-aplicacao', recebidoEm: agora - 12 * MIN })], reunioes: [reuniao(300)] }), ['confirmada'])
ok('agenda fora do ar segura a página', roda({ leads: [lead({ fonte: 'lp-aplicacao', recebidoEm: agora - 12 * MIN })], reunioes: null }), [])
ok('agenda fora do ar não segura o nativo', roda({ leads: [lead()], reunioes: null }), ['recebida'])
ok('equipe já respondeu', roda({ leads: [lead({ jaRespondido: true })] }), [])
ok('cadastro anterior à ativação', roda({ cfg: { ativadoEm: agora }, leads: [lead()] }), [])
ok('dois cadastros iguais, uma mensagem', roda({ leads: [lead(), lead({ id: 'l2', whatsapp: '27999990001' })] }), ['recebida'])
ok('contato de teste fica de fora', roda({ leads: [lead({ nome: 'TESTE Notorium' })], reunioes: [reuniao(120, { nome: 'TESTE Notorium' })] }), [])
ok('telefone inválido fica de fora', roda({ leads: [lead({ whatsapp: '123' })] }), [])
for (const [f, e] of [[121, []], [120, ['lembrete2h']], [101, ['lembrete2h']], [60, []], [17, []], [16, ['lembrete15']], [10, ['lembrete15']], [5, []], [-1, []]]) { const r = reuniao(f); ok(`faltam ${f} min`, roda({ reunioes: [r], feitos: conf(r, 600) }), e) }
{ const r = reuniao(118); ok('recém-confirmada pula o de 2h', roda({ reunioes: [r], feitos: conf(r, 5) }), []) }
{ const r = reuniao(15), f = conf(r, 600); f.set(`reuniao:e:${r.inicio}:15min`, agora - 2 * MIN); ok('lembrete não repete', roda({ reunioes: [r], feitos: f }), []) }
{ const r = reuniao(300); ok('remarcada confirma o novo horário', roda({ reunioes: [reuniao(400)], feitos: conf(r, 60) }), ['confirmada']) }
ok('reunião antiga recebe lembrete, não confirmação', roda({ reunioes: [reuniao(110, { atualizadaEm: 0 })] }), ['lembrete2h'])
ok('telefone com e sem 55 e nono dígito', [chaveFone('5527999990001'), chaveFone('27999990001'), chaveFone('552799990001')], ['2799990001', '2799990001', '2799990001'])
ok('hora', [hora(agora), hora(agora + 45 * MIN)], ['8h', '8h45'])
console.log('\n' + textoFinal('confirmada', ['Ana', diaHora(agora), 'https://meet.google.com/x']) + '\n')
