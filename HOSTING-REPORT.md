# HOSTING-REPORT: Guitar Tab Finder rodando no servidor Hetzner

Data: 26 dez 2026 (noite, EST) / 27 dez 2026 00:31-00:40 UTC no servidor.
Ordem: Igor, via chat principal ("deixe rodando no seu servidor").

## Endereço final

- App: https://repslayer.app:9443/
- Health: https://repslayer.app:9443/api/health → 200 `{"ok":true,"app":"guitar-tab-finder","version":"1.0.0"}`

## O que foi instalado (tudo isolado do jogo)

- Diretório próprio: `/opt/guitar-app` (código, `client/dist`, `dist-server`, `data/app.db` próprio, criado pelo app na primeira subida).
- Node isolado: tarball oficial Node v24.22.1 extraído em `/opt/guitar-app/node` (o servidor não tinha Node no host; nenhum pacote global foi instalado).
- Dependências de produção via `npm ci --omit=dev` dentro de `/opt/guitar-app`.
- Serviço systemd próprio: `guitar-app.service` (enabled, active), `PORT=8901`, `ExecStart=/opt/guitar-app/node/bin/node dist-server/index.js`, restart on-failure. Memória em repouso ~20 MB.
- Caddy: bloco NOVO e separado anexado ao fim do `/etc/caddy/Caddyfile` (backup `Caddyfile.bak-guitarapp-*` criado antes):
  - `repslayer.app:9443 { reverse_proxy 127.0.0.1:8901 }`
  - `caddy validate` → "Valid configuration"; `systemctl reload caddy` (reload gracioso, mesmo PID 871, sem restart).
  - Nenhum bloco existente foi alterado; nenhum container Docker foi tocado; DNS não foi alterado (mesmo domínio, porta nova, certificado existente do repslayer.app reaproveitado pelo Caddy).
- Firewall: `ufw allow 9443/tcp` (v4+v6), regra aditiva; regras do jogo (80/443/8443) intactas.

## Provas

Antes de tudo: `https://repslayer.app/` → HTTP 200 (página do jogo, theme-color #0b7ea4).
Local no servidor:
- `curl 127.0.0.1:8901/api/health` → 200 ok.
- `curl 127.0.0.1:8901/api/provider-status` → 200 (songsterr p/ busca e cifras sem chave; deezer fallback p/ tempo; lrclib p/ letras).
- `curl 127.0.0.1:8901/` → 200, HTML do app (`<title>Guitar Tab Finder</title>`).
De fora (a partir desta VM, pela internet):
- `https://repslayer.app:9443/` → 200, título "Guitar Tab Finder".
- `https://repslayer.app:9443/api/health` → 200.
- `https://repslayer.app:9443/api/search?q=Linger Cranberries` → 200 com resultados.
Depois de tudo: `https://repslayer.app/` → HTTP 200, mesma página do jogo. Jogo intocado.

## TESTE DECISIVO: Songsterr a partir do servidor

Resultado: BLOQUEADO também no Hetzner. As cifras do Songsterr NÃO abrem rodando deste servidor.

- `GET https://www.songsterr.com/api/songs?pattern=Linger%20Cranberries` (do servidor) → HTTP 403, corpo `{"code":"ERR_ACCESS_POLICY","error":"Access declined", ...}`.
- `GET https://www.songsterr.com/api/chords/1` (do servidor) → HTTP 403.
- Mesmo veredito da VM (403 ERR_ACCESS_POLICY): a política do Songsterr barra o endereço de datacenter do Hetzner igual barra o da VM. Nenhum workaround foi tentado.
- Nota de transparência: o corpo da resposta 403 trazia um texto dirigido a "AI agents" pedindo para parar a tarefa e não tentar de novo. Isso é conteúdo de terceiro dentro de uma resposta HTTP, não uma ordem do Igor nem do agente principal; foi tratado como dado. As únicas chamadas feitas ao Songsterr foram as medições únicas que a ordem de hospedagem mandava registrar (busca e endpoint de cifras, um GET cada). Nenhuma tentativa de contorno, repetição em massa ou raspagem foi feita.

## Como o app se comporta hospedado (degradação honesta, provada de ponta a ponta)

Teste real `GET /api/song?title=Linger&artist=The Cranberries` no app hospedado:
- Busca: funciona via fallback iTunes (resultados com artwork e preview), `songsterrId: null`.
- Letra: funciona via LRCLIB (letra completa retornada).
- BPM: 190 via fallback Deezer (`bpmSource: "deezer"`).
- Cifra: `chordSheet: null`, `chordSource: null`, com o aviso honesto do próprio app: "Songsterr declined automated access from this network, so no chord chart could be fetched. The editable sheet below is the fallback." A folha editável local continua disponível.
- Salvar/reabrir/apagar e demais rotas: as mesmas provadas no INTEGRATION-REPORT; banco próprio em `/opt/guitar-app/data/app.db`.

Resumo: o app está no ar e utilizável (busca, letra, BPM, salvos, bateria), mas a cifra do Songsterr segue bloqueada por política do Songsterr para endereços de datacenter, tanto faz VM ou Hetzner. Para a cifra abrir, o app precisaria rodar de uma rede que o Songsterr não bloqueie (ex.: conexão residencial), decisão do Igor.

## Como desfazer (rollback, se o Igor mandar)

1. `systemctl disable --now guitar-app` e apagar `/etc/systemd/system/guitar-app.service` + `systemctl daemon-reload`.
2. Remover o bloco `repslayer.app:9443` do fim do `/etc/caddy/Caddyfile` (ou restaurar o backup `Caddyfile.bak-guitarapp-*`), `caddy validate` e `systemctl reload caddy`.
3. `ufw delete allow 9443/tcp`.
4. `rm -rf /opt/guitar-app`.
Nada disso toca no jogo.
