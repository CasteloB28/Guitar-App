# FIT-LINES-REPORT: cada linha da cifra inteira numa linha só

Data: 26 dez 2026 (EST). Ordem: Igor, no chat principal, escolhendo entre
duas leituras oferecidas: "Cada verso inteiro numa linha só, fonte ajusta
pra caber". Sem push (o push é do agente principal depois).

## A mudança

- Novo módulo `client/src/sheetfit.ts` com a matemática do ajuste:
  a folha é monoespaçada, então a largura de qualquer linha escala
  linearmente com a fonte. Mede-se a linha mais larga em 100px
  (referência) e resolve-se a fonte que a faz caber na largura
  disponível: `fonte = 100 × larguraDisponível / larguraDaMaiorLinha`,
  com degraus de 0,05px sempre pra baixo.
- Teto: 14px, o tamanho de hoje (em tela larga a fonte volta a 14px e
  nunca passa disso). Piso de legibilidade escolhido: **8px**. Linha
  absurda que nem a 8px caiba trava no piso e o bloco mantém a rolagem
  horizontal contida que já tinha (`overflow-x: auto` no `.sheet`).
- `SheetView` (App.tsx, o render único da cifra) agora:
  - mede as linhas com uma régua DOM fora da tela na própria fonte da
    folha (mesmo motor de renderização do `<pre>`); linhas de acordes
    são medidas também no peso 600 dos `.chord-sym`, valendo a maior;
  - observa a largura do `<pre>` com `ResizeObserver` e recalcula na
    hora em redimensionamento e rotação, sem recarregar (mudanças de
    altura causadas pelo próprio ajuste são ignoradas, os dois efeitos
    não brigam);
  - confere o resultado no DOM real: se a linha mais longa ainda
    passar um fio, desce em passos de 0,25px até caber ou bater no piso.
- O alinhamento acorde-sobre-letra não muda: mesma fonte monoespaçada,
  mesmo split que preserva os separadores, acordes vermelhos intactos.
  Diagramas, transpose, controles e temas não foram tocados. O bloco da
  intro tab é outro componente e ficou fora do escopo, como mandava a
  ordem.

## Provas

- `npm run build` limpo; `npm run typecheck` limpo.
- `scripts/run-proofs.ts`: 17/17 (12 existentes + 5 novas). Geometria do
  iPhone: 390px − padding do `.app` (36) − padding do `.sheet-wrap`
  (40) = 314px úteis. Com medidor-modelo (avanço 0,6em, o da SF
  Mono/Menlo) e a cifra real da Linger salva em
  `scripts/fixtures/linger-sheet.txt` (91 linhas, maior = 43 colunas):
  - Linger cabe inteira a 12,15px nos 314px (abaixo do teto, acima do piso);
  - linha sintética de 64 colunas cabe inteira a 8,15px (acima do piso);
  - linha absurda de 200 colunas trava exatamente no piso de 8px;
  - em tela larga a fonte volta a 14px e nunca passa;
  - o split do render é round-trip perfeito e as colunas dos acordes
    são idênticas às da linha crua.
- Prova em navegador real (Chromium headless via CDP, app buildado
  servido localmente, viewport de iPhone 390×844): busca "Linger",
  abre a música, mede o `<pre class="sheet">` renderizado:
  - retrato 390px: clientWidth 312 = scrollWidth 312 (overflow 0),
    fonte aplicada 11,8px (a monoespaçada de fallback do Linux é um
    pouco mais larga que a SF Mono, por isso abaixo dos 12,15 do modelo);
  - alinhamento medido em retângulos reais: o acorde "D" (linha 0,
    coluna 3) e o caractere da mesma coluna na letra logo abaixo
    diferem por 0,016px;
  - rotação pra paisagem 844px, sem recarregar: fonte de volta a 14px,
    overflow 0, alinhamento mantido.

## Cópias rodando atualizadas

- Hetzner `/opt/guitar-app`: jogo `https://repslayer.app` 200 antes e
  depois; tarball extraído por cima com `client/dist` antigo removido
  (sem órfãos), `data/` do servidor intacto (app.db e índice do
  GuitarParty conferidos), só o serviço `guitar-app` reiniciado
  (active). De fora: `https://repslayer.app:9443/` 200, o JS servido é o
  build novo (`index-5lyHrWIP.js`, mesmo hash do build local) e contém
  o código do ajuste; busca e a música Linger respondem de ponta a
  ponta (`chordSource: "guitarparty"`, 91 linhas, maior 43, igual à
  fixture). A prova de navegador contra a cópia hospedada não rodou: o
  Chromium desta VM não atravessa o proxy de saída com credencial
  embutida e a página externa deu erro de rede no navegador (o curl da
  VM, com proxy, responde normal). A prova de navegador vale pelo build
  idêntico servido localmente, e a cópia hospedada foi verificada por
  identidade de assets + API.
- PC do Igor `C:\guitar-app`: zip expandido por cima com
  `data\app.db` preservado (conferido antes e depois), `client\dist`
  antigo removido, tarefa GuitarApp reiniciada (Running). Provado do
  próprio PC: health na 8901 e pela LAN (192.168.0.13:8901), JS servido
  é o build novo com o marcador do ajuste. Temporários do upload
  removidos do PC e do servidor.
