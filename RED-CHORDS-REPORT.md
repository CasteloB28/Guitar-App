# RED-CHORDS-REPORT: acordes em vermelho na cifra

Data: 26 dez 2026 (EST). Ordem: Igor, via chat principal ("consegue fazer os chords vermelhos?").
Sem push (o push é do agente principal depois).

## A mudança

- Ponto único de render: a folha da cifra era renderizada num só lugar,
  `PracticeView` em `client/src/App.tsx` (`<pre className="sheet">{shownSheet}</pre>`),
  a mesma tela da música e da prática, alimentada por qualquer fonte
  (GuitarParty, Songsterr, folha editável). Esse render virou o componente
  `SheetView`, no mesmo arquivo, e é o único ponto alterado de exibição.
- `SheetView` quebra a folha em linhas: nas linhas de acordes (detecção
  existente `isChordLine`), cada token que é nome de acorde (`isChordToken`,
  novo helper exportado de `client/src/chords.ts`, mesma regex que o
  `isChordLine` já usava) é embrulhado em `<span className="chord-sym">`.
  A quebra preserva os separadores de espaço exatamente, então o
  alinhamento dos acordes sobre a letra não se move um pixel. Linhas de
  letra e todo o resto renderizam como texto puro, como antes.
- Cor no tema, sem nada inline: variável `--chord` em `client/src/theme.css`
  e a regra `.sheet .chord-sym { color: var(--chord); font-weight: 600; }`.
  - Tema escuro (o do app): `--chord: #ff7076`, contraste medido 6,62:1
    sobre o painel `#17181c` (7,19:1 sobre o fundo `#0e0e10`).
  - Override `@media (prefers-color-scheme: light)`: `--chord: #c62f34`,
    5,44:1 sobre branco (o app hoje é só escuro; o override deixa a
    variável correta se um tema claro entrar).
- Não mudaram: diagramas de acordes, bloco da intro tab, letras, títulos
  e o resto da interface.

## Provas locais

- `npm run build` limpo; `npm run typecheck` limpo.
- `scripts/run-proofs.ts`: 12/12, ALL PROOFS PASSED.
- Bundle conferido: o CSS buildado contém `--chord: #ff7076`, o override
  claro `#c62f34` e a regra `.chord-sym{color:var(--chord);font-weight:600}`;
  o JS buildado referencia `chord-sym`.

## Cópias rodando atualizadas

- Hetzner `/opt/guitar-app`: jogo `https://repslayer.app` 200 antes e
  depois; tarball extraído por cima (o `data/` do servidor não vai no
  pacote, banco preservado), assets antigos órfãos removidos, só o
  serviço `guitar-app` reiniciado (active). De fora:
  `https://repslayer.app:9443/` 200, `/api/health` ok, e o CSS servido
  contém `--chord: #ff7076`. Nada do jogo foi tocado.
- PC do Igor `C:\guitar-app`: zip expandido por cima com
  `data\app.db` preservado (conferido), assets órfãos removidos, tarefa
  GuitarApp reiniciada (estado Running). Provado do próprio PC: 8901
  responde, `/api/health` ok, o CSS servido contém a variável nova e a
  home pela LAN (192.168.0.13:8901) responde 200. Arquivo temporário do
  upload removido do PC.
