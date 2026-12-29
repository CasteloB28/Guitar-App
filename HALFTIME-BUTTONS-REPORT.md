# HALFTIME-BUTTONS-REPORT: botões ÷2 e ×2 no painel Drums

Data: 28 dez 2026 (EST). Ordem: Igor, no chat principal ("Adiciona os
botões ÷2 e ×2 no app do servidor"), aprovada no widget de opções.

## A mudança

- Só cliente, um arquivo: `client/src/components/DrumPanel.tsx`.
- Na `.bpm-row`, logo depois dos botões `-` e `+`, dois botões novos:
  - `÷2` (title/aria-label "Half tempo"):
    `setBpm(Math.max(40, Math.round(effectiveBpm / 2)))`
  - `×2` (title/aria-label "Double tempo"):
    `setBpm(Math.min(208, effectiveBpm * 2))`
- Sem mudança de servidor, sem outra mudança de UI, sem CSS novo (os
  botões herdam o estilo dos botões existentes da `.bpm-row`).
- Contexto: o Deezer às vezes cadastra o BPM dobrado (Linger aparece
  185-190, o andamento real é ~92); um toque no ÷2 corrige, e o valor
  ajustado fica salvo por música como qualquer outro BPM manual.

## Provas e build

- `scripts/run-proofs.ts`: ALL PROOFS PASSED (17/17, a suíte existente;
  ela não cobre a renderização do DrumPanel, então a presença dos
  botões foi conferida no bundle buildado).
- `npm run build`: limpo (vite + tsc do servidor). Bundle novo:
  `client/dist/assets/index-YuWUlcS3.js` (177,17 kB).
- `npm run typecheck`: limpo.
- Bundle conferido por grep: `÷2` ×1, `×2` ×1, "Half tempo" ×2,
  "Double tempo" ×2.

## Cópias rodando atualizadas

- Hetzner `/opt/guitar-app`: jogo `https://repslayer.app` 200 antes e
  depois; tarball extraído por cima com o `client/dist` antigo removido,
  `data/` do servidor intacto (app.db e guitarparty-index.json
  conferidos antes e depois), só o serviço `guitar-app` reiniciado
  (active, health local 200). De fora: `https://repslayer.app:9443/`
  200 servindo `index-YuWUlcS3.js`, e o JS servido contém ÷2, ×2 e
  "Half tempo". Jogo intocado.
- PC do Igor `C:\guitar-app`: zip expandido por cima com
  `data\app.db` preservado (16.384 bytes antes e depois),
  `client\dist` antigo removido, tarefa GuitarApp reiniciada
  (Running). Provado do próprio PC: health 200 em 127.0.0.1:8901 e na
  LAN (192.168.0.13:8901), JS servido é o build novo com ÷2 e ×2.
  Temporários do upload removidos do PC e do servidor.

## Git

- Push snapshot pra `CasteloB28/Guitar-App` main, mensagem
  "Half and double tempo buttons in the drum panel".
- Head anterior: 75cdf9cc60244a07e383ef2fd64f88928dafdb2c.
- Head novo: ver o registro correspondente em
  `~/workspace/guitar-tab-finder-repo.muse-github-snapshot-sync.json`
  (preenchido no ato do push; esta linha é a única diferença entre o
  arquivo local e o snapshot publicado).
