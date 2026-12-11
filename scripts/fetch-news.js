// Busca diária automática de notícias/protocolos médicos de fontes reais e oficiais.
// Executado pelo GitHub Actions (.github/workflows/update-news.yml), mas também pode
// ser rodado manualmente com: node scripts/fetch-news.js
//
// Fontes usadas (escolhidas por serem APIs/feeds oficiais, estáveis e verificados):
//  - PubMed/NCBI (E-utilities) — artigos e diretrizes científicas recentes, filtrados
//    por especialidade e, quando possível, por periódicos das principais sociedades
//    médicas de cada área.
//  - CDC MMWR (Morbidity and Mortality Weekly Report) — alertas e boletins oficiais.
//
// Importante (transparência): não incluímos feeds da OMS/OPAS/MSPBS Paraguai porque,
// na data em que este script foi escrito, não foi possível confirmar um RSS oficial
// e estável dessas fontes. Se você tiver o link de um feed real deles, me envie que eu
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
    if (titulo && link) {
      itens.push({ titulo, link, data: data || '' });
    }
  }
  return itens;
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
    fonte: 'CDC · MMWR',
    data: it.data,
  }));
}

async function main() {
  const resultado = {
    atualizadoEm: new Date().toISOString(),
    oficiais: [],
    especialidades: {},
  };

  try {
    resultado.oficiais = await buscarCdcMmwr();
  } catch (e) {
    console.error('[aviso] Falha ao buscar CDC/MMWR, seção ficará vazia hoje:', e.message);
  }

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
