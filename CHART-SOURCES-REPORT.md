# Fontes alternativas de cifras — pesquisa e testes ao vivo

Data: 26 dez 2026. Método: pedido real (curl) a partir desta VM para cada candidata, sempre com a música de teste fixa **"Linger", The Cranberries**. Status e conteúdo abaixo são o que voltou de verdade, não o que a documentação promete. Baseline de comparação: o Songsterr entregava cifra com acordes sobre a letra, eventos com tempo, intro tab e andamento da tab, mas responde 403 ERR_ACCESS_POLICY a acesso automatizado de qualquer rede testada.

## Veredito em uma frase

Existe uma fonte aberta, sem chave e funcionando: a **API v3 do GuitarParty** (`www.guitarparty.com/api/v3/core/`), que entregou a Linger completa, com acordes posicionados sobre a letra e diagramas de acorde. É a recomendada para plugar primeiro. Nenhuma outra candidata passou no teste como fonte de cifra programática legítima.

---

## 1. GuitarParty — API v3 (a vencedora)

- **Tipo de acesso:** API REST pública e aberta (Django REST, interface navegável), **sem chave, sem cadastro, sem autenticação**. A API antiga (`api.guitarparty.com`, v2, com chave) não respondeu desta VM (conexão morre no túnel do proxy); a v3 no domínio principal é a sucessora viva e foi indexada por buscadores dias atrás.
- **Teste ao vivo:** `GET https://www.guitarparty.com/api/v3/core/songs/1619/?format=json` → **HTTP 200**. A música está no catálogo: id 1619, autores The Cranberries / Dolores O'Riordan confirmados no registro.
- **O que veio da Linger:**
  - `body_chordified`: a letra inteira em HTML com os acordes marcados na posição exata sobre a letra (divs `chordline`, marcadores `[D]`, `[A]` etc. no ponto certo da frase). Abertura confere: "If you could return / Don't let it burn, don't let it fade".
  - `chords`: diagramas completos de cada acorde, com `fingering` (D = `xxo232`, A = `xo222o`, C = `x32o1o`, G = `32ooo3`) e SVG pronto do diagrama.
  - `key`: D. `capo`: 0. `chordstr`: "D,A,C,G".
- **O que falta vs Songsterr:** sem BPM (continuar com o Deezer, que já dá 190 na Linger), sem eventos com tempo, sem intro tab (só acordes), sem afinação.
- **Catálogo:** 17.693 músicas no endpoint de lista. Menor que Songsterr/UG e com viés islandês/internacional antigo, mas cobre os clássicos.
- **Porém honesto (busca):** o parâmetro `?search=` da API foi **ignorado** nos testes (voltou a lista sem filtrar, tanto em songs quanto em authors), e a busca do site no padrão testado deu 404. Na prática: achar a música exige varrer a lista paginada ordenada por título (foi assim que localizei a Linger, por busca binária nos offsets) ou montar **um índice local de títulos uma única vez** (17,7 mil registros, paginação de 100) e resolver título → id/slug no nosso servidor. Viável e barato, mas é um passo de integração a mais.
- **Custo:** zero.
- **Risco:** licença dos dados é conteúdo contribuído por usuários e os termos da API não têm garantia formal; estabilidade sem SLA (é um serviço pequeno, embora a v3 esteja ativa e mantida). Para uso pessoal do Igor, risco aceitável; é hoje a única fonte aberta que entrega o dado.

## 2. Hooktheory / TheoryTab — legítima, mas não é cifra

- **Tipo de acesso:** API oficial documentada (`https://api.hooktheory.com/v1/`), autenticação com conta gratuita do Hooktheory (usuário/senha trocados por token Bearer; segundo a documentação atualizada em 2026 o token passou a durar ~1 hora). Limite de 10 pedidos a cada 10 segundos.
- **Teste ao vivo:** sem token, `GET /v1/trends/songs` → **HTTP 401**; `GET /v1/songs/public` → **HTTP 401 {"message":"unauthorized"}**. A página da Linger no TheoryTab existe e respondeu **HTTP 200** (`hooktheory.com/theorytab/view/the-cranberries/linger`), ou seja, a análise da música está no banco deles.
- **Qualidade do dado:** os endpoints documentados (Trends) devolvem probabilidades de progressão e músicas por progressão, **não** a cifra da música. O endpoint `songs/public` (usado por bibliotecas de terceiros) devolve o JSON completo da análise: acordes e melodia com posição em tempos/compassos, tom e fórmula de compasso. Mesmo assim: **sem letra, sem acordes sobre a letra, sem tab**. É progressão harmônica com timing, não cifra de violão.
- **Custo:** conta gratuita (a API se autentica com a conta do usuário).
- **Risco:** baixo juridicamente (API oficial), mas o dado não substitui a cifra; serviria como complemento (progressão + timing) para músicas cobertas. Catálogo limitado às músicas analisadas pela comunidade TheoryTab.

## 3. Ultimate Guitar — funciona no scraping, mas não é acesso legítimo

- **Tipo de acesso:** **sem API aberta**. A API interna do app (`api.ultimate-guitar.com`) respondeu **HTTP 406** sem as credenciais/headers do aplicativo.
- **Teste ao vivo (página web):** a busca respondeu **HTTP 200** e a página da cifra da Linger (tab id 1811853, tipo Chords, tom D, acesso público) respondeu **HTTP 200** com a cifra completa embutida no HTML, acordes sobre a letra com marcadores `[ch]`, seções `[Intro]`, `[Verse]` etc., **inclusive com o user-agent padrão do curl**. Tecnicamente, hoje, o dado sai.
- **Por que não recomendo:** os termos do UG proíbem acesso automatizado/scraping; é exatamente o mesmo problema jurídico do Songsterr, só que ainda sem a porta fechada. Pode bloquear a qualquer momento e não há contrato nem estabilidade. Fica registrado como fato técnico, não como caminho.
- **O que falta vs Songsterr mesmo se usasse:** sem BPM, sem eventos com tempo; a intro vem só como acordes (a tablatura de verdade é do plano Pro/pago).

## 4. Cifra Club — barrado, sem API

- **Teste ao vivo:** página da Linger e busca → **HTTP 403 "Access Denied"** (Akamai) nos dois casos.
- Não há API pública de desenvolvedor conhecida. O maior catálogo em português fica fora do alcance programático legítimo.

## 5. Vagalume — API só de letras (e 503 daqui)

- **Teste ao vivo:** `api.vagalume.com.br/search.php` → **HTTP 503** nas duas tentativas a partir desta VM. A página da música no site respondeu **HTTP 200** e traz a **letra** (trecho da Linger confirmado no HTML), sem cifra.
- A API pública documentada do Vagalume cobre letras e discografia, **não cifras**. Mesmo que o 503 seja instabilidade deles, a API não resolve o problema da cifra.

## 6. E-Chords — barrado

- **Teste ao vivo:** **HTTP 403** com página de desafio do Cloudflare ("Just a moment..."). Sem API pública. Fora.

## 7. Chordify — só parceiros

- **Tipo de acesso:** existe API, mas de integração/parceria, com termos separados e **sem documentação pública nem SDK aberto** (a própria documentação pública só cobre embed por iframe).
- **Teste ao vivo:** página da música no site → **HTTP 403**; o host `api.chordify.net` não completou conexão a partir desta VM. Fora para o nosso caso.

## 8. Chordie — sem API, busca não responde ao robô

- **Teste ao vivo:** a URL de busca antiga retornou **HTTP 400** ("Invalid source parameters"); a busca pela raiz retornou **HTTP 200** mas sem nenhum resultado da Linger no HTML (casca vazia para acesso automatizado). Sem API. Fora.

## 9. Letras.mus.br — barrado

- **Teste ao vivo:** busca → **HTTP 403**. Sem API de cifras. Fora.

## 10. Uberchord — inalcançável, e nem é cifra de música

- **Teste ao vivo:** `api.uberchord.com` não completou conexão a partir desta VM. De qualquer forma o serviço é um dicionário de diagramas de acordes (posições dos dedos), não cifras de músicas. O GuitarParty já entrega os diagramas junto da cifra, então nem como complemento faz falta.

## 11. ChoCo (smashub/choco) — corpus de pesquisa, catálogo fechado

- **Tipo de acesso:** dataset aberto de pesquisa (arquivos JAMS, download via GitHub/Zenodo), anotações de acordes **com tempo** feitas por humanos.
- **Problema:** o catálogo é o das fontes dele (Billboard, cujo recorte vai até ~1991; Isophonics, centrado em Beatles/Queen/Michael Jackson; etc.). A Linger é de 1993 e está fora desse recorte; não há letra alinhada nem tab. Serve para progressões de um catálogo fixo de clássicos antigos, não como fonte de cifras sob demanda. Risco de licença baixo, utilidade prática baixa para o app.

## 12. Songbooks ChordPro no GitHub — cobertura anedótica, licença incerta

- **Teste ao vivo:** a busca de código do GitHub sem autenticação → **HTTP 401** (exige login). A busca de repositórios funciona e mostra coleções pessoais (ex.: um songbook de worship com 141 estrelas); não apareceu uma coleção geral confiável com a Linger.
- **Risco:** a maioria desses repositórios não tem licença (todos os direitos reservados por padrão) e a cobertura é aleatória. Não é base para um recurso do app.

## 13. Menções rápidas

- **La Cuerda** (acordes.lacuerda.net): URL testada da Linger → **HTTP 404**; sem API.
- **Acousterr**: o padrão de busca testado → **HTTP 404**; é visualizador de arquivos, não catálogo de cifras.

---

## Recomendação ordenada

1. **Plugar primeiro: GuitarParty API v3.** É a única fonte que passou no teste completo: aberta, sem chave, gratuita, e entregou a Linger com acordes posicionados sobre a letra, diagramas com fingering e SVG, tom e capotraste. Integração: montar um índice local título → id a partir da lista paginada (a busca da API não filtra) e buscar o detalhe por id. Continuar com Deezer para BPM e LRCLIB como reserva de letra. O que ela NÃO entrega vs Songsterr: BPM, eventos com tempo (a cifra é estática, sem karaokê sincronizado), intro tab, e um catálogo menor (17,7 mil músicas).
2. **Complemento opcional: Hooktheory com conta gratuita do Igor.** Para músicas que estão no TheoryTab (a Linger está), devolve progressão e melodia com timing via API oficial. Não substitui a cifra (não tem letra nem acordes sobre a letra); só vale se um dia quisermos timing de progressão. Exige criar a conta e guardar o acesso no cofre, e o token agora expira em ~1 hora.
3. **Não plugar:** Ultimate Guitar via scraping (funciona hoje, HTTP 200, mas viola os termos e pode fechar a qualquer dia, o mesmo filme do Songsterr), Cifra Club, E-Chords, Letras.mus.br (403 provado), Chordify (parceiros), Vagalume (só letras), Chordie, Uberchord, ChoCo e songbooks do GitHub (cobertura/licença não sustentam o recurso).

Resumo do que muda pro app se a recomendação 1 entrar: a cifra volta a carregar de qualquer rede (a API respondeu desta VM, que é a rede mais hostil das testadas), com acordes sobre a letra e diagramas; perde-se a sincronia com o tempo da música e a intro em tablatura, que só o Songsterr tinha.
