// Busca diária automática de notícias/protocolos médicos de fontes reais e oficiais.
// Executado pelo GitHub Actions (.github/workflows/update-news.yml), mas também pode
// ser rodado manualmente com: node scripts/fetch-news.js
//
// Fontes usadas (escolhidas por serem APIs/feeds oficiais, estáveis e verificados):
//  - PubMed/NCBI (E-utilities) — artigos e diretrizes científicas recentes, filtrados
//    por especialidade e, quando possível, por periódicos das principais sociedades
//    médicas de cada área.
//  - CDC MMWR (Morbidity and Mortality Weekly Report) — alertas e boletins oficiais (EUA).
//  - OMS (WHO) Disease Outbreak News — API oficial de surtos de doença no mundo todo
//    (https://www.who.int/api/news/diseaseoutbreaknews), confirmada ativa.
//  - OPAS/PAHO (Organização Pan-Americana da Saúde) — feed oficial de notícias/alertas
//    epidemiológicos das Américas, que inclui o Brasil (https://www.paho.org/en/rss.xml),
//    confirmado ativo e atualizado quase diariamente.
//
// Importante (transparência): não incluímos um feed específico do Ministério da Saúde do
// Brasil porque, na data em que este trecho foi escrito, o site gov.br/saude não expõe um
// RSS público e estável para notícias. A OPAS cobre o Brasil como parte da região das
// Américas. Se você tiver o link de um feed real do Ministério da Saúde, me envie que eu
// adiciono. Cada fonte abaixo falha de forma isolada (try/catch): se uma fonte sair do
// ar num dia, as outras continuam normalmente — nunca inventamos links.

const fs = require('fs');
const path = require('path');

const OUT_PATH = path.join(__dirname, '..', 'data', 'noticias.json');
const DIAS_JANELA_PRINCIPAL = 90; // procura primeiro nos últimos 90 dias
const DIAS_JANELA_AMPLA = 365;    // se não achar nada, amplia para 1 ano
const MAX_ITENS_POR_SECAO = 6;

const ESPECIALIDADES = [
  {
    id: 'emergencia',
    nome: 'Medicina de Emergência',
    termo: '("emergency medicine"[MeSH Terms] OR "emergency treatment"[MeSH Terms] OR "emergency service, hospital"[MeSH Terms]) AND (Guideline[Publication Type] OR Practice Guideline[Publication Type] OR Review[Publication Type])',
  },
  {
    id: 'pediatria',
    nome: 'Pediatria',
    termo: '"pediatrics"[MeSH Terms] AND (Guideline[Publication Type] OR Practice Guideline[Publication Type] OR Review[Publication Type])',
  },
  {
    id: 'cirurgia',
    nome: 'Cirurgia',
    termo: '"surgical procedures, operative"[MeSH Terms] AND (Guideline[Publication Type] OR Practice Guideline[Publication Type] OR Review[Publication Type])',
  },
  {
    id: 'go',
    nome: 'Ginecologia e Obstetrícia',
    termo: '("obstetrics"[MeSH Terms] OR "gynecology"[MeSH Terms]) AND (Guideline[Publication Type] OR Practice Guideline[Publication Type] OR Review[Publication Type])',
  },
  {
    id: 'psiquiatria',
    nome: 'Psiquiatria e Saúde Mental',
    termo: '"psychiatry"[MeSH Terms] AND (Guideline[Publication Type] OR Practice Guideline[Publication Type] OR Review[Publication Type])',
  },
  {
    id: 'clinica',
    nome: 'Clínica Médica',
    termo: '"internal medicine"[MeSH Terms] AND (Guideline[Publication Type] OR Practice Guideline[Publication Type] OR Review[Publication Type])',
  },
  {
    id: 'outras',
    nome: 'Outras Áreas da Medicina',
    termo: '"medicine"[MeSH Terms] AND (Guideline[Publication Type] OR Practice Guideline[Publication Type]) NOT ("emergency medicine"[MeSH Terms] OR "pediatrics"[MeSH Terms] OR "surgical procedures, operative"[MeSH Terms] OR "obstetrics"[MeSH Terms] OR "gynecology"[MeSH Terms] OR "psychiatry"[MeSH Terms] OR "internal medicine"[MeSH Terms])',
  },
];

const CDC_MMWR_RSS = 'https://tools.cdc.gov/api/v2/resources/media/342778.rss';
const PAHO_RSS = 'https://www.paho.org/en/rss.xml';
const WHO_DON_API = 'https://www.who.int/api/news/diseaseoutbreaknews';
const DIAS_JANELA_ALERTAS_MUNDIAIS = 730; // alertas de surto/OMS: só dos últimos ~2 anos

function esearchUrl(termo, dias) {
  const params = new URLSearchParams({
    db: 'pubmed',
    term: termo,
    retmax: String(MAX_ITENS_POR_SECAO),
    sort: 'date',
    datetype: 'pdat',
    reldate: String(dias),
    retmode: 'json',
  });
  return 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?' + params.toString();
}

function esummaryUrl(ids) {
  const params = new URLSearchParams({
    db: 'pubmed',
    id: ids.join(','),
    retmode: 'json',
  });
  return 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?' + params.toString();
}

async function buscarPubmed(termo) {
  for (const dias of [DIAS_JANELA_PRINCIPAL, DIAS_JANELA_AMPLA]) {
    const respBusca = await fetch(esearchUrl(termo, dias));
    if (!respBusca.ok) throw new Error('esearch http ' + respBusca.status);
    const dadosBusca = await respBusca.json();
    const ids = (dadosBusca.esearchresult && dadosBusca.esearchresult.idlist) || [];
    if (ids.length === 0) continue; // tenta janela mais ampla
    await new Promise((r) => setTimeout(r, 400)); // respeita limite de taxa do NCBI
    const respResumo = await fetch(esummaryUrl(ids));
    if (!respResumo.ok) throw new Error('esummary http ' + respResumo.status);
    const dadosResumo = await respResumo.json();
    const result = dadosResumo.result || {};
    return ids
      .filter((id) => result[id])
      .map((id) => {
        const r = result[id];
        return {
          titulo: r.title || '(sem título)',
          link: 'https://pubmed.ncbi.nlm.nih.gov/' + id + '/',
          fonte: 'PubMed' + (r.fulljournalname ? ' · ' + r.fulljournalname : ''),
          data: r.pubdate || '',
        };
      });
  }
  return [];
}

function parseRssItems(xml, max) {
  const itens = [];
  const blocos = xml.split('<item>').slice(1);
  for (const bloco of blocos) {
    if (itens.length >= max) break;
    const fim = bloco.indexOf('</item>');
    const trecho = fim >= 0 ? bloco.slice(0, fim) : bloco;
    const titulo = extrairTagRss(trecho, 'title');
    const link = extrairTagRss(trecho, 'link');
    const data = extrairTagRss(trecho, 'pubDate');
    const imagem = extrairImagemRss(trecho);
    if (titulo && link) {
      const item = { titulo, link, data: data || '' };
      if (imagem) item.imagem = imagem;
      itens.push(item);
    }
  }
  return itens;
}
// Extrai a URL de uma figura/imagem oficial do item de RSS, quando a própria fonte a
// disponibiliza (ex.: CDC usa <media:content url="...">). Nunca inventamos ou baixamos
// imagem de outro lugar — só usamos o que a fonte oficial já publica no feed.
function extrairImagemRss(trecho) {
  const m = trecho.match(/<media:content\b[^>]*\burl="([^"]+)"[^>]*>/);
  if (m && m[1]) return m[1].replace(/&amp;/g, '&');
  return '';
}
function extrairTagRss(trecho, tag) {
  const m = trecho.match(new RegExp('<' + tag + '[^>]*>([\\s\\S]*?)</' + tag + '>'));
  if (!m) return '';
  let v = m[1].trim();
  const cdata = v.match(/^<!\[CDATA\[([\s\S]*?)\]\]>$/);
  if (cdata) v = cdata[1].trim();
  return v
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

async function buscarCdcMmwr() {
  const resp = await fetch(CDC_MMWR_RSS);
  if (!resp.ok) throw new Error('cdc rss http ' + resp.status);
  const xml = await resp.text();
  return parseRssItems(xml, MAX_ITENS_POR_SECAO).map((it) => ({
    titulo: it.titulo,
    link: it.link,
    fonte: 'CDC · MMWR (EUA)',
    data: it.data,
    imagem: it.imagem || '',
  }));
}

async function buscarPahoRss() {
  const resp = await fetch(PAHO_RSS);
  if (!resp.ok) throw new Error('paho rss http ' + resp.status);
  const xml = await resp.text();
  return parseRssItems(xml, MAX_ITENS_POR_SECAO).map((it) => ({
    titulo: it.titulo,
    link: it.link,
    fonte: 'OPAS/PAHO (Américas, incl. Brasil)',
    data: it.data,
  }));
}

async function buscarWhoDiseaseOutbreakNews() {
  const resp = await fetch(WHO_DON_API);
  if (!resp.ok) throw new Error('who don http ' + resp.status);
  const dados = await resp.json();
  const itens = (dados && dados.value) || [];
  const limiteData = Date.now() - DIAS_JANELA_ALERTAS_MUNDIAIS * 24 * 60 * 60 * 1000;
  return itens
    .filter((it) => it && it.Title && it.UrlName && it.PublicationDate)
    .filter((it) => {
      const t = Date.parse(it.PublicationDate);
      return !isNaN(t) && t >= limiteData;
    })
    .sort((a, b) => Date.parse(b.PublicationDate) - Date.parse(a.PublicationDate))
    .slice(0, MAX_ITENS_POR_SECAO)
    .map((it) => ({
      titulo: it.Title,
      link: 'https://www.who.int/emergencies/disease-outbreak-news/item/' + it.UrlName,
      fonte: 'OMS · Disease Outbreak News (mundo)',
      data: it.PublicationDate,
    }));
}

// --- Revalida / ENAMED (INEP) ---------------------------------------------------
// Diferente das fontes acima, o INEP não disponibiliza um feed RSS/API público para as
// notícias de Revalida e ENAMED (verificado: a página não expõe <link rel="alternate">).
// Por isso lemos a própria página oficial de notícias e extraímos os itens com um padrão
// de busca (regex) baseado no formato real dos links de notícia (confirmado manualmente),
// em vez de depender de nomes de classe/estrutura exata do HTML — o que deixa a extração
// mais resistente a pequenas mudanças de layout, mas não imune a uma reforma grande do
// site. Se o INEP mudar o site a ponto de isso parar de funcionar, a seção desta fonte
// simplesmente fica vazia (falha isolada) e o link oficial continua disponível na aba
// "Carreira" como referência sempre confiável.
const CARREIRA_FONTES_GOVBR = [
  { url: 'https://www.gov.br/inep/pt-br/centrais-de-conteudo/noticias/revalida', base: '/noticias/revalida/', fonte: 'INEP · Revalida' },
  { url: 'https://www.gov.br/inep/pt-br/centrais-de-conteudo/noticias/enamed', base: '/noticias/enamed/', fonte: 'INEP · ENAMED' },
];

function dataBrParaIso(dataBr) {
  const m = (dataBr || '').match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return '';
  return m[3] + '-' + m[2] + '-' + m[1];
}

function extrairNoticiasListagemGovBr(html, baseSegmento, max) {
  const itens = [];
  const vistos = new Set();
  // Aceita tanto link absoluto (https://www.gov.br/...) quanto relativo (/inep/...), já que
  // sites Plone (como o gov.br) costumam emitir links relativos dentro da própria listagem.
  const re = new RegExp(
    '<a\\b[^>]*href="((?:https?://www\\.gov\\.br)?/inep/pt-br/centrais-de-conteudo' +
      baseSegmento.replace(/\//g, '\\/') +
      '[a-z0-9][a-z0-9-]{4,})"[^>]*>([\\s\\S]*?)</a>',
    'gi'
  );
  let m;
  while ((m = re.exec(html))) {
    const link = m[1].indexOf('http') === 0 ? m[1] : 'https://www.gov.br' + m[1];
    if (vistos.has(link)) continue;
    const titulo = m[2]
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!titulo || titulo.length < 8) continue;
    if (/^(ver mais|leia mais|saiba mais|voltar|pr[oó]xima|anterior|compartilhar|tags?:)/i.test(titulo)) continue;
    vistos.add(link);
    const inicioJanela = Math.max(0, m.index - 800);
    const fimJanela = Math.min(html.length, m.index + 2000);
    const janela = html.slice(inicioJanela, fimJanela);
    const dm = janela.match(/\b(\d{2}\/\d{2}\/\d{4})\b/);
    // Observação: já testamos extrair a imagem de cada notícia procurando o <img> mais
    // próximo do link na página de listagem, mas a imagem encontrada às vezes pertencia a
    // outra notícia (o layout da página confunde essa heurística). Por isso não usamos
    // imagem aqui — o front-end mostra uma ilustração genérica fixa para esta categoria.
    itens.push({ titulo, link, data: dm ? dataBrParaIso(dm[1]) : '' });
    if (itens.length >= max) break;
  }
  return itens;
}

async function buscarCarreiraGovBr(cfg) {
  const resp = await fetch(cfg.url);
  if (!resp.ok) throw new Error('carreira govbr http ' + resp.status + ' (' + cfg.fonte + ')');
  const html = await resp.text();
  return extrairNoticiasListagemGovBr(html, cfg.base, 4).map((it) => ({
    titulo: it.titulo,
    link: it.link,
    fonte: cfg.fonte,
    data: it.data,
  }));
}

// Para notícias cuja fonte não inclui imagem no feed (OMS, OPAS e Revalida/ENAMED), abrimos a
// própria página do link e lemos a tag <meta property="og:image">, que é a imagem oficial que
// o próprio site daquela notícia define para divulgação (a mesma que aparece ao compartilhar o
// link no WhatsApp/Facebook). Isso garante que a imagem é sempre da notícia específica, nunca
// de outra — se não encontrar, o item simplesmente fica sem imagem (falha isolada por item).
async function buscarOgImagemDoArtigo(url) {
  try {
    const resp = await fetch(url);
    if (!resp.ok) return '';
    const html = await resp.text();
    const m =
      html.match(/<meta[^>]+(?:property|name)=["']og:image["'][^>]*content=["']([^"']+)["'][^>]*>/i) ||
      html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']og:image["'][^>]*>/i);
    if (m && m[1]) return m[1].replace(/&amp;/g, '&');
  } catch (e) {
    // falha isolada: só não teremos imagem para este item específico
  }
  return '';
}
async function enriquecerComOgImage(itens) {
  for (const it of itens) {
    if (it.imagem) continue;
    const img = await buscarOgImagemDoArtigo(it.link);
    if (img) it.imagem = img;
    await new Promise((r) => setTimeout(r, 200)); // educado com os servidores de origem
  }
  return itens;
}

function ordenarPorDataDesc(itens) {
  return itens
    .map((it, i) => ({ it, i, t: Date.parse(it.data) }))
    .sort((a, b) => {
      const da = isNaN(a.t) ? -Infinity : a.t;
      const db = isNaN(b.t) ? -Infinity : b.t;
      if (db !== da) return db - da;
      return a.i - b.i; // mantém ordem original em caso de empate/data inválida
    })
    .map((x) => x.it);
}

async function main() {
  const resultado = {
    atualizadoEm: new Date().toISOString(),
    oficiais: [],
    especialidades: {},
  };

  const oficiaisColetados = [];
  try {
    oficiaisColetados.push(...(await buscarCdcMmwr()));
  } catch (e) {
    console.error('[aviso] Falha ao buscar CDC/MMWR:', e.message);
  }
  try {
    oficiaisColetados.push(...(await buscarWhoDiseaseOutbreakNews()));
  } catch (e) {
    console.error('[aviso] Falha ao buscar OMS/Disease Outbreak News:', e.message);
  }
  try {
    oficiaisColetados.push(...(await buscarPahoRss()));
  } catch (e) {
    console.error('[aviso] Falha ao buscar OPAS/PAHO:', e.message);
  }
  try {
    await enriquecerComOgImage(oficiaisColetados);
  } catch (e) {
    console.error('[aviso] Falha ao buscar imagens das notícias de Surtos e Alertas:', e.message);
  }
  resultado.oficiais = ordenarPorDataDesc(oficiaisColetados);

  const carreiraColetada = [];
  for (const cfg of CARREIRA_FONTES_GOVBR) {
    try {
      carreiraColetada.push(...(await buscarCarreiraGovBr(cfg)));
    } catch (e) {
      console.error('[aviso] Falha ao buscar notícias de ' + cfg.fonte + ', seção pode ficar vazia hoje:', e.message);
    }
  }
  try {
    await enriquecerComOgImage(carreiraColetada);
  } catch (e) {
    console.error('[aviso] Falha ao buscar imagens das notícias de Revalida/ENAMED:', e.message);
  }
  resultado.carreiraNoticias = ordenarPorDataDesc(carreiraColetada);

  for (const esp of ESPECIALIDADES) {
    resultado.especialidades[esp.id] = { nome: esp.nome, itens: [] };
    try {
      resultado.especialidades[esp.id].itens = await buscarPubmed(esp.termo);
    } catch (e) {
      console.error('[aviso] Falha ao buscar PubMed para "' + esp.nome + '", seção ficará vazia hoje:', e.message);
    }
    await new Promise((r) => setTimeout(r, 400)); // respeita limite de taxa do NCBI entre especialidades
  }

  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  fs.writeFileSync(OUT_PATH, JSON.stringify(resultado, null, 2) + '\n', 'utf-8');
  console.log('Arquivo atualizado:', OUT_PATH);
}

main().catch((e) => {
  console.error('Erro fatal ao atualizar notícias:', e);
  process.exit(1);
});
