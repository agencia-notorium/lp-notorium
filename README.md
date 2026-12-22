# LP Notorium · Diagnóstico gratuito

Landing page de captação da Agência Notorium. Publicada em **lp.agencianotorium.com.br** (Vercel).

Página única em HTML (`index.html`), sem build. Imagens em `img/`.

## Configuração (topo do `index.html`, bloco `LP_CONFIG`)

- `whatsapp`: número que recebe os leads na tela de obrigado.
- `webhookUrl`: função `webhook-leads` do CRM Notorium (Supabase `NOTORIUM-crm`). Cada envio cria contato + negócio no funil **Inbound → Leads**, com origem `lp-diagnostico`. Investimento e prioridade vão no campo "motivo"; UTMs ficam no payload salvo em `webhook_leads`.
- `metaPixelId`: mesmo Pixel do site agencianotorium.com.br. Dispara `PageView` e `Lead`.

## Página de aplicação (`/aplicacao`)

Campanha para quem quer trocar de agência. Formulário em conversa, com agendamento no Google Agenda. Fora do domínio oficial, nada vai para o CRM nem para o Pixel.

- **Filtro:** faturamento "Até R$ 80 mil" ou prazo "Só pesquisando" vai para o CRM (origem `lp-aplicacao`) e segue pelo WhatsApp, sem ver a agenda.
- **Eventos:** `CliqueCTA`, `FormStart`, `FormEtapa` (nome da pergunta, sem a resposta), `Lead` e `Schedule`.
- **Regras da agenda:** `REGRAS`, em `api/_lib/agenda.js` (duração, turnos, dias fechados, data em que o closer assume).
- **Variáveis na Vercel:** as de `.env.example`. O acesso precisa dos escopos `calendar.events` e `calendar.freebusy`.
- **Prévia local:** `node scripts/dev.js`. Sem as variáveis, usa uma agenda simulada.

## Pendências

- Confirmar os números de 2026 (+R$ 10 mi, +100 empresas, +3 mi pessoas/mês).
- Frase do Renan: trocar por "revisa cada campanha antes de ir ao ar" se valer para todos os clientes.

## No anúncio

Objetivo **Cadastros**, conversão no **Site**, evento **Lead**. UTMs no link:

```
?utm_source=meta&utm_medium=paid&utm_campaign=diagnostico&utm_content={{ad.name}}
```
