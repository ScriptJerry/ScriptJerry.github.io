# Timão Monitor — Rebaixamento do Corinthians (Brasileirão 2026 • 38ª Rodada)

Painel estático em tempo real que acompanha os jogos decisivos da **38ª rodada do Brasileirão 2026** (hoje às **21h30 BRT**), aplica os resultados ao vivo sobre a tabela oficial de 37 jogos e calcula automaticamente o status real de permanência ou rebaixamento do **Corinthians** seguindo os critérios oficiais da CBF.

## Como funciona o motor em tempo real

- **Zero backend e zero chave de API:** o site consulta diretamente do navegador, a cada **15 segundos**, o feed público com CORS liberado da ESPN (`site.api.espn.com/apis/site/v2/sports/soccer/bra.1/scoreboard`).
- **Critérios oficiais de desempate da CBF:**
  1. **Pontos (`P`)**
  2. **Vitórias (`V`)**
  3. **Saldo de Gols (`SG`)**
  4. **Gols Pró (`GP`)**
  5. **Confronto Direto (`CD`)** — aplicado automaticamente quando exatamente 2 clubes empatam em `P`, `V`, `SG` e `GP`, incluindo os 29 confrontos já disputados em 2026 e o duelo ao vivo `Grêmio x Mirassol`.
- **Analisador matemático do Z-4:** detecta em tempo real quando o Corinthians sela a Série A 2027 (por vitória/empate ou pela eliminação matemática de 2 dos 5 rivais: `Vitória`, `Mirassol`, `Botafogo`, `Internacional` e `Grêmio`), além de calcular exatamente quantos gols combinados ainda faltam no saldo de gols contra o Internacional.

## Arquivos do projeto
- `index.html` — Estrutura do painel em tempo real.
- `styles.css` — Visual dark broadcast responsivo (desktop e mobile).
- `data.js` — Tabela oficial pré-38ª rodada e confrontos diretos de 2026.
- `app.js` — Coleta ao vivo da ESPN, motor de classificação CBF, analisador do Corinthians, feed de lances e alertas sonoros.
