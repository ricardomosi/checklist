import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_DIR = path.resolve(__dirname, '..');
const BUCKETS = ['fotos-equipamentos', 'fotos-operadores', 'checklist-audios'];
const OLD_HOSTS = [
  'https://ibggvcjhzitrxiedzris.supabase.co',
  'https://ooqmhjnqgbgvzxfggpel.supabase.co',
];
const BASE64_REPLACEMENT_FILES = {
  'JHC-01': 'JHC-01_1792753237986.webp',
  'EMP-FD35': 'EMP-FD35_1789646775875.jpg',
};

function loadDotEnv() {
  for (const name of ['.env', '.env.local']) {
    const envPath = path.join(REPO_DIR, name);
    if (!fs.existsSync(envPath)) continue;
    const raw = fs.readFileSync(envPath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq <= 0) continue;
      const k = trimmed.slice(0, eq).trim();
      const v = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
      if (!process.env[k]) process.env[k] = v;
    }
  }
}

function parseArgs(argv) {
  const opts = { storageOnly: false, dbOnly: false, concurrency: 8, url: '', key: '' };
  for (const arg of argv) {
    if (arg === '--storage-only') opts.storageOnly = true;
    else if (arg === '--db-only') opts.dbOnly = true;
    else if (arg.startsWith('--url=')) opts.url = arg.slice(6);
    else if (arg.startsWith('--key=')) opts.key = arg.slice(6);
    else if (arg.startsWith('--concurrency=')) opts.concurrency = Math.max(1, Number(arg.slice(14)) || 8);
  }
  opts.url = (opts.url || process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  opts.key = opts.key || process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  return opts;
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let val = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') { val += '"'; i++; }
      else if (ch === '"') inQuotes = false;
      else val += ch;
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(val);
      val = '';
    } else if (ch === '\r') {
      // ignore CR
    } else if (ch === '\n') {
      row.push(val);
      rows.push(row);
      row = [];
      val = '';
    } else {
      val += ch;
    }
  }
  if (val.length > 0 || row.length > 0) {
    row.push(val);
    rows.push(row);
  }
  const headers = rows[0] || [];
  return rows
    .slice(1)
    .filter((r) => r.some((cell) => cell !== ''))
    .map((r) => {
      const obj = {};
      headers.forEach((h, idx) => { obj[h] = r[idx] ?? ''; });
      return obj;
    });
}

function toNullableText(value) {
  if (value === undefined || value === null || value === '') return null;
  return String(value);
}

function toNullableNumber(value) {
  if (value === undefined || value === null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function toBoolean(value) {
  if (typeof value === 'boolean') return value;
  return String(value).trim().toLowerCase() === 'true';
}

function parseJsonSafe(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function getMimeType(filename) {
  const ext = path.extname(filename).toLowerCase();
  const map = {
    '.webp': 'image/webp',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.gif': 'image/gif',
    '.webm': 'audio/webm',
    '.ogg': 'audio/ogg',
    '.mp3': 'audio/mpeg',
    '.wav': 'audio/wav',
  };
  return map[ext] || 'application/octet-stream';
}

function rewriteUrl(rawUrl, newBaseUrl, codigoMaquina = null, equipFilesSet = null) {
  if (!rawUrl) return null;
  const trimmed = String(rawUrl).trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('data:')) {
    const replacement = codigoMaquina && BASE64_REPLACEMENT_FILES[codigoMaquina];
    if (replacement && (!equipFilesSet || equipFilesSet.has(replacement))) {
      return `${newBaseUrl}/storage/v1/object/public/fotos-equipamentos/${encodeURIComponent(replacement)}`;
    }
    return null;
  }

  for (const oldHost of OLD_HOSTS) {
    if (trimmed.startsWith(oldHost)) {
      return newBaseUrl + trimmed.slice(oldHost.length);
    }
  }
  return trimmed;
}

async function apiJson(url, key, method = 'GET', body = null, extraHeaders = {}) {
  const headers = {
    apikey: key,
    Authorization: `Bearer ${key}`,
    ...extraHeaders,
  };
  if (body !== null && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(url, {
    method,
    headers,
    body: body === null ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`${method} ${url} -> HTTP ${res.status}: ${text}`);
  }
  return { status: res.status, headers: res.headers, data: text ? JSON.parse(text) : null };
}

async function ensureBuckets(baseUrl, key) {
  const { data: existing } = await apiJson(`${baseUrl}/storage/v1/bucket`, key);
  const existingIds = new Set((existing || []).map((b) => b.id));
  for (const bucket of BUCKETS) {
    if (existingIds.has(bucket)) {
      console.log(`[Storage] Bucket '${bucket}' já existe.`);
      continue;
    }
    await apiJson(`${baseUrl}/storage/v1/bucket`, key, 'POST', {
      id: bucket,
      name: bucket,
      public: true,
    });
    console.log(`[Storage] Bucket '${bucket}' criado (public=true).`);
  }
}

async function uploadSingleFile(baseUrl, key, bucket, filename, filePath) {
  const bytes = fs.readFileSync(filePath);
  const targetUrl = `${baseUrl}/storage/v1/object/${bucket}/${encodeURIComponent(filename)}`;
  const headers = {
    apikey: key,
    Authorization: `Bearer ${key}`,
    'Content-Type': getMimeType(filename),
    'cache-control': 'max-age=31536000',
    'x-upsert': 'true',
  };

  let lastErr;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const res = await fetch(targetUrl, { method: 'POST', headers, body: bytes });
      if (res.ok) return;
      const msg = await res.text();
      lastErr = new Error(`Upload ${bucket}/${filename} -> HTTP ${res.status}: ${msg}`);
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr;
}

async function runPool(items, concurrency, worker) {
  let nextIdx = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (nextIdx < items.length) {
      const current = items[nextIdx++];
      await worker(current);
    }
  });
  await Promise.all(workers);
}

async function restoreStorage(baseUrl, key, concurrency) {
  await ensureBuckets(baseUrl, key);
  const storageRoot = path.join(REPO_DIR, 'backup_supabase_live', 'storage');
  const summary = {};

  for (const bucket of BUCKETS) {
    const dir = path.join(storageRoot, bucket);
    if (!fs.existsSync(dir)) {
      summary[bucket] = { total: 0, uploaded: 0, failed: 0 };
      continue;
    }
    const files = fs.readdirSync(dir).filter((f) => fs.statSync(path.join(dir, f)).isFile());
    let uploaded = 0;
    const errors = [];

    await runPool(files, concurrency, async (filename) => {
      try {
        await uploadSingleFile(baseUrl, key, bucket, filename, path.join(dir, filename));
        uploaded++;
      } catch (err) {
        errors.push({ filename, error: err.message });
      }
    });

    summary[bucket] = { total: files.length, uploaded, failed: errors.length };
    console.log(`[Storage] ${bucket}: ${uploaded}/${files.length} enviados (falhas: ${errors.length})`);
    if (errors.length > 0) {
      console.error(`[Storage] Erros em ${bucket}:`, errors.slice(0, 5));
      throw new Error(`Falha ao enviar ${errors.length} arquivo(s) em ${bucket}.`);
    }
  }
  return summary;
}

async function upsertChunks(baseUrl, key, table, rows, chunkSize = 100) {
  if (!rows.length) {
    console.log(`[DB] ${table}: 0 registros.`);
    return;
  }
  for (let i = 0; i < rows.length; i += chunkSize) {
    const batch = rows.slice(i, i + chunkSize);
    await apiJson(
      `${baseUrl}/rest/v1/${table}?on_conflict=id`,
      key,
      'POST',
      batch,
      { Prefer: 'resolution=merge-duplicates,return=minimal' }
    );
  }
  console.log(`[DB] ${table}: ${rows.length} registros restaurados.`);
}

async function getTableCount(baseUrl, key, table) {
  const res = await fetch(`${baseUrl}/rest/v1/${table}?select=id`, {
    method: 'GET',
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      Prefer: 'count=exact',
      Range: '0-0',
    },
  });
  if (!res.ok) throw new Error(`Count ${table} -> HTTP ${res.status}: ${await res.text()}`);
  const range = res.headers.get('content-range') || '';
  const total = range.includes('/') ? Number(range.split('/')[1]) : NaN;
  return Number.isFinite(total) ? total : null;
}

async function restoreDatabase(baseUrl, key) {
  const backupJsonPath = path.join(REPO_DIR, 'backup_supabase_live', 'backup_latest.json');
  const csvDir = path.join(REPO_DIR, 'back-ups', '27-11-26');
  const backupJson = JSON.parse(fs.readFileSync(backupJsonPath, 'utf8'));

  const checklistsCsv = parseCsv(fs.readFileSync(path.join(csvDir, 'checklists_rows.csv'), 'utf8'));
  const obsCsv = parseCsv(fs.readFileSync(path.join(csvDir, 'checklist_observacoes_rows.csv'), 'utf8'));
  const specsCsv = parseCsv(fs.readFileSync(path.join(csvDir, 'maquina_especificacoes_rows.csv'), 'utf8'));
  const osCsv = parseCsv(fs.readFileSync(path.join(csvDir, 'ordens_manutencao_rows.csv'), 'utf8'));

  const equipFilesDir = path.join(REPO_DIR, 'backup_supabase_live', 'storage', 'fotos-equipamentos');
  const equipFilesSet = fs.existsSync(equipFilesDir) ? new Set(fs.readdirSync(equipFilesDir)) : new Set();

  // Map latest checklist per machine to update horimetro_atual / operador_atual accurately (e.g. CHL-7T01 3857 -> 428)
  const latestChkByMaq = new Map();
  for (const row of checklistsCsv) {
    if (!row.maquina_id) continue;
    const prev = latestChkByMaq.get(row.maquina_id);
    if (!prev || new Date(row.created_at) > new Date(prev.created_at)) {
      latestChkByMaq.set(row.maquina_id, row);
    }
  }

  const maquinas = (backupJson.maquinas || []).map((m) => {
    const latest = latestChkByMaq.get(m.id);
    const isCsvNewer = latest && (!m.updated_at || new Date(latest.created_at) > new Date(m.updated_at));
    const horimetroAtual = isCsvNewer ? toNullableNumber(latest.horimetro) ?? m.horimetro_atual : m.horimetro_atual;
    const operadorAtual = isCsvNewer ? (toNullableText(latest.operador) ?? m.operador_atual) : m.operador_atual;
    const updatedAt = isCsvNewer ? latest.created_at : m.updated_at;

    return {
      id: m.id,
      codigo: m.codigo,
      nome: toNullableText(m.nome),
      tipo: toNullableText(m.tipo),
      modelo: toNullableText(m.modelo),
      ano: m.ano ?? null,
      horimetro_atual: horimetroAtual ?? 0,
      horimetro_ultima_preventiva: m.horimetro_ultima_preventiva ?? 0,
      intervalo_preventiva_horas: m.intervalo_preventiva_horas ?? 250,
      status_operacional: toNullableText(m.status_operacional) || 'disponivel',
      operador_atual: toNullableText(operadorAtual),
      unidade: toNullableText(m.unidade) || 'MATRIZ',
      categoria: toNullableText(m.categoria) || 'maquinas',
      placa: toNullableText(m.placa),
      chassi: toNullableText(m.chassi),
      km_atual: m.km_atual ?? 0,
      km_ultima_preventiva: m.km_ultima_preventiva ?? 0,
      intervalo_km: m.intervalo_km ?? 10000,
      tipo_controle: toNullableText(m.tipo_controle) || 'horas',
      marca: toNullableText(m.marca),
      observacoes_tecnicas: toNullableText(m.observacoes_tecnicas),
      foto_url: rewriteUrl(m.foto_url, baseUrl, m.codigo, equipFilesSet),
      especificacoes_insumos: m.especificacoes_insumos ?? {},
      checklist_customizado: m.checklist_customizado ?? [],
      created_at: m.created_at,
      updated_at: updatedAt || m.created_at,
    };
  });
  const validMaquinaIds = new Set(maquinas.map((m) => m.id));

  const operadores = (backupJson.operadores || []).map((o) => ({
    id: o.id,
    nome: o.nome,
    ativo: o.ativo ?? true,
    foto_url: rewriteUrl(o.foto_url, baseUrl),
    equipamento_padrao: toNullableText(o.equipamento_padrao),
    cargo: toNullableText(o.cargo) || 'Operador',
    created_at: o.created_at,
  }));

  const checklists = checklistsCsv.map((c) => ({
    id: c.id,
    maquina_id: validMaquinaIds.has(c.maquina_id) ? c.maquina_id : null,
    tipo_checklist: toNullableText(c.tipo_checklist),
    empilhadeira: toNullableText(c.empilhadeira),
    operador: toNullableText(c.operador),
    horimetro: toNullableNumber(c.horimetro),
    cilindros_elevacao: toNullableText(c.cilindros_elevacao),
    cilindros_inclinacao: toNullableText(c.cilindros_inclinacao),
    mangueiras_conexoes: toNullableText(c.mangueiras_conexoes),
    estado_lanternas: toNullableText(c.estado_lanternas),
    buzina_sirene: toNullableText(c.buzina_sirene),
    funcionamento_painel: toNullableText(c.funcionamento_painel),
    nivel_oleo_motor: toNullableText(c.nivel_oleo_motor),
    vazamentos_motor_caixa: toNullableText(c.vazamentos_motor_caixa),
    nivel_arrefecimento: toNullableText(c.nivel_arrefecimento),
    mangotes_agua: toNullableText(c.mangotes_agua),
    radiador: toNullableText(c.radiador),
    freio_servico: toNullableText(c.freio_servico),
    freio_estacionamento: toNullableText(c.freio_estacionamento),
    parafusos_pneu: toNullableText(c.parafusos_pneu),
    estado_pneus: toNullableText(c.estado_pneus),
    cilindros_direcao: toNullableText(c.cilindros_direcao),
    respostas_customizadas: parseJsonSafe(c.respostas_customizadas, {}),
    tem_problema: toBoolean(c.tem_problema),
    resumo_ia: toNullableText(c.resumo_ia),
    status_ia: toNullableText(c.status_ia),
    categoria: toNullableText(c.categoria),
    tipo_maquina: toNullableText(c.tipo_maquina),
    unidade: toNullableText(c.unidade),
    observacao_texto: toNullableText(c.observacao_texto),
    created_at: c.created_at,
  }));
  const validChecklistIds = new Set(checklists.map((c) => c.id));

  const checklistObservacoes = obsCsv
    .filter((o) => validChecklistIds.has(o.checklist_id))
    .map((o) => ({
      id: o.id,
      checklist_id: o.checklist_id,
      ordem: toNullableNumber(o.ordem) ?? 1,
      texto_original: toNullableText(o.texto_original),
      texto_corrigido_ia: toNullableText(o.texto_corrigido_ia),
      audio_url: rewriteUrl(o.audio_url, baseUrl),
      created_at: o.created_at,
    }));

  const maquinaEspecificacoes = specsCsv
    .filter((s) => !s.maquina_id || validMaquinaIds.has(s.maquina_id))
    .map((s) => ({
      id: s.id,
      maquina_id: toNullableText(s.maquina_id),
      categoria: toNullableText(s.categoria),
      item_nome: toNullableText(s.item_nome),
      codigo_fabricante: toNullableText(s.codigo_fabricante),
      especificacao: s.categoria === 'componente_foto'
        ? rewriteUrl(s.especificacao, baseUrl)
        : toNullableText(s.especificacao),
      quantidade_por_troca: toNullableNumber(s.quantidade_por_troca),
      unidade: toNullableText(s.unidade),
      fornecedor_preferencial: toNullableText(s.fornecedor_preferencial),
      created_at: s.created_at,
    }));

  const ordensManutencao = osCsv.map((o) => ({
    id: o.id,
    numero_os: toNullableNumber(o.numero_os),
    maquina_id: validMaquinaIds.has(o.maquina_id) ? o.maquina_id : null,
    maquina_nome: toNullableText(o.maquina_nome),
    tipo: toNullableText(o.tipo) || 'corretiva',
    origem: toNullableText(o.origem) || 'manual',
    checklist_id: validChecklistIds.has(o.checklist_id) ? o.checklist_id : null,
    chamado_id: toNullableText(o.chamado_id),
    titulo: toNullableText(o.titulo),
    descricao: toNullableText(o.descricao),
    prioridade: toNullableText(o.prioridade) || 'media',
    status: toNullableText(o.status) || 'pendente',
    pecas_necessarias: parseJsonSafe(o.pecas_necessarias, []),
    horimetro_na_os: toNullableNumber(o.horimetro_na_os),
    data_prevista: toNullableText(o.data_prevista),
    data_conclusao: toNullableText(o.data_conclusao),
    responsavel_mecanico: toNullableText(o.responsavel_mecanico),
    custo_estimado: toNullableNumber(o.custo_estimado),
    custo_real: toNullableNumber(o.custo_real),
    observacoes_finais: toNullableText(o.observacoes_finais),
    created_at: o.created_at,
    updated_at: o.updated_at || o.created_at,
  }));

  const chamados = (backupJson.chamados_emergencia || []).map((c) => ({
    id: c.id,
    maquina_id: c.maquina_id && validMaquinaIds.has(c.maquina_id) ? c.maquina_id : null,
    maquina_nome: toNullableText(c.maquina_nome),
    operador: toNullableText(c.operador),
    audio_url: rewriteUrl(c.audio_url, baseUrl),
    texto_transcrito: toNullableText(c.texto_transcrito),
    gravidade: toNullableText(c.gravidade) || 'alta',
    status: toNullableText(c.status) || 'pendente',
    atendido_por: toNullableText(c.atendido_por),
    resolvido_em: toNullableText(c.resolvido_em),
    created_at: c.created_at,
  }));

  await upsertChunks(baseUrl, key, 'maquinas', maquinas, 50);
  await upsertChunks(baseUrl, key, 'operadores', operadores, 50);
  await upsertChunks(baseUrl, key, 'checklists', checklists, 50);
  await upsertChunks(baseUrl, key, 'checklist_observacoes', checklistObservacoes, 100);
  await upsertChunks(baseUrl, key, 'maquina_especificacoes', maquinaEspecificacoes, 50);
  await upsertChunks(baseUrl, key, 'ordens_manutencao', ordensManutencao, 50);
  await upsertChunks(baseUrl, key, 'chamados_emergencia', chamados, 50);

  console.log('\n[DB] Conferência final de contagem nas tabelas:');
  for (const t of [
    'maquinas',
    'operadores',
    'checklists',
    'checklist_observacoes',
    'maquina_especificacoes',
    'ordens_manutencao',
    'chamados_emergencia',
  ]) {
    const count = await getTableCount(baseUrl, key, t);
    console.log(`  - ${t}: ${count}`);
  }
}

async function main() {
  loadDotEnv();
  const opts = parseArgs(process.argv.slice(2));
  if (!opts.url || !opts.key) {
    console.error('Uso: node scripts/restore_checklist_completo.mjs [--storage-only|--db-only] --url=<SUPABASE_URL> --key=<SECRET_KEY>');
    process.exit(1);
  }
  console.log(`Destino Supabase: ${opts.url}`);

  if (!opts.dbOnly) {
    await restoreStorage(opts.url, opts.key, opts.concurrency);
  }
  if (!opts.storageOnly) {
    await restoreDatabase(opts.url, opts.key);
  }
  console.log('\nConcluído com sucesso.');
}

main().catch((err) => {
  console.error('\nErro na restauração:', err.message);
  process.exit(1);
});
