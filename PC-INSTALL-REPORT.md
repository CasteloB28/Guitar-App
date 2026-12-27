# PC Install Report — Guitar Tab Finder no PC do Igor

Data: 26 dez 2026, ~19:36–19:41 EST (00:36–00:41 UTC)
Ordem: Igor aprovou no chat principal ("Pode instalar no PC, eu uso pelo celular").

## Instalação (concluída)

- PC: DESKTOP-0EO7OJ4, usuário castelo (admin), acesso via `pc-ssh.sh`.
- Node já existia no PC: **v24.22.0** (npm 11.19.1, em `C:\Program Files\nodejs`). Nada global foi instalado.
- Projeto copiado (zip via scp pelo mesmo túnel do helper, sem `node_modules`/`.git`) para **C:\guitar-app**.
- `npm install --omit=dev`: 94 pacotes. Observação: a primeira tentativa foi abortada no meio (um warning do npm no stderr derrubou o script PowerShell com ErrorAction Stop) e deixou o `node_modules` incompleto (faltava `debug` dentro de `finalhandler`, servidor crashou na partida). Corrigido com remoção total do `node_modules` e reinstalação limpa; builds `dist-server/` e `client/dist/` conferidos presentes.
- Servidor sobe com `PORT=8901`, escutando em **0.0.0.0:8901** (netstat confirmado, PID 588).
- Persistência: Tarefa Agendada **"GuitarApp"** (ONLOGON, usuário castelo) rodando `C:\guitar-app\start-guitar-app.bat`; tarefa em estado **Running** e processo ativo nesta sessão. Log em `C:\guitar-app\server.log`.
- Firewall: regra de entrada **"GuitarApp 8901"** (TCP 8901, Allow, todos os perfis) criada.
- Arquivos temporários usados na instalação foram removidos da pasta do usuário; nada fora de `C:\guitar-app` e da tarefa foi alterado.

## Endereços para uso

- Rede de casa (iPhone no mesmo Wi-Fi): **http://192.168.0.13:8901**
- Tailscale: **http://100.74.11.17:8901**

## Provas

### (a) Songsterr direto do PC — HTTP 403
- IP público do PC é residencial de verdade: 146.115.59.67, RCN Cable, Framingham MA (ipinfo.io).
- Mesmo assim: `GET https://www.songsterr.com/` → **403** (Invoke-WebRequest) e **429** (curl com UA de navegador); `GET /api/songs?pattern=Linger` → **403** com e sem User-Agent de navegador; `GET /api/search` → **403**.
- Corpo do 403 (JSON, servidor nginx do próprio Songsterr): `{"code":"ERR_ACCESS_POLICY","error":"Access declined","message":"Access declined by Songsterr's access policy..."}` — o Songsterr recusa acesso automatizado à API por política, independentemente do IP ser residencial. É o mesmo código de erro visto da VM e do Hetzner: a premissa "IP residencial libera" não se confirmou na prática.

### (b) Ponta a ponta pelo app no PC — cifra NÃO veio (fallback honesto)
- `GET /api/search?q=Linger` → `searchSource: "itunes"` (fallback), resultados sem `songsterrId`.
- `GET /api/song` (Linger / The Cranberries) → `chordSource: null`, `chordSheet: null`, `chordError: "Songsterr declined automated access from this network, so no chord chart could be fetched. The editable sheet below is the fallback."`
- O resto funciona do PC: BPM **190 via Deezer** para Linger (bate com o medido antes), busca iTunes, letra LRCLIB e a folha editável de reserva.

### (c) Acesso de fora do PC
- Da VM via IP Tailscale direto: **não provado** — esta VM não tem rota direta pra tailnet; o proxy de saída só libera a porta 22 (SSH), e a tentativa de túnel pra 8901 foi recusada pelo proxy (curl 000). Não é bloqueio do PC.
- No próprio PC, as duas interfaces respondem **200** em `/api/health`: `http://192.168.0.13:8901` (LAN) e `http://100.74.11.17:8901` (Tailscale), com a regra de firewall ativa. O teste final na LAN é o iPhone do Igor abrindo o endereço de casa.

## Veredito

App instalado, rodando e persistente no PC, acessível pelo celular na rede de casa. **A cifra do Songsterr não carrega nem do PC**: a recusa é da política anti-acesso-automatizado do Songsterr (ERR_ACCESS_POLICY), igual nas três redes testadas (VM, Hetzner, residencial). Nenhuma tentativa de contorno foi feita. O app degrada com honestidade: busca iTunes, letra, BPM do Deezer e folha editável.
