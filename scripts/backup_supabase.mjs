import fs from 'node:fs';
import path from 'node:path';
import https from 'node:https';

const SUPABASE_URL = 'https://hvovofesrjabuycorwok.supabase.co';
const ANON_KEY = 'sb_publishable_6m1Cjh12GEoGEjab3dHEAg_U_VOseWu';
const BACKUP_DIR = path.resolve('backup_supabase_live');

function fetchJson(endpoint) {
  return new Promise((resolve, reject) => {
    const url = new URL(SUPABASE_URL + endpoint);
    const options = {
      headers: {
        'apikey': ANON_KEY,
        'Authorization': `Bearer ${ANON_KEY}`,
        'Content-Type': 'application/json'
      }
    };
    https.get(url, options, res => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try {
          resolve(JSON.parse(data));
        } catch (e) {
          reject(new Error(`Falha no parse JSON de ${endpoint}: ${e.message}`));
        }
      });
    }).on('error', reject);
  });
}

async function runBackup() {
  console.log('--- INICIANDO BACKUP DE SEGURANÇA SUPABASE ---');
  if (!fs.existsSync(BACKUP_DIR)) {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
  }

  const tables = [
    'maquinas',
    'maquina_especificacoes',
    'operadores',
    'checklists',
    'checklist_observacoes',
    'ordens_manutencao',
    'chamados_emergencia'
  ];

  const backupData = {};

  for (const table of tables) {
    process.stdout.write(`Exportando tabela ${table}... `);
    try {
      const data = await fetchJson(`/rest/v1/${table}?select=*`);
      backupData[table] = data;
      console.log(`OK (${data.length} registros)`);
    } catch (err) {
      console.log(`ERRO: ${err.message}`);
    }
  }

  const backupPath = path.join(BACKUP_DIR, `backup_data_${Date.now()}.json`);
  const latestPath = path.join(BACKUP_DIR, `backup_latest.json`);
  fs.writeFileSync(backupPath, JSON.stringify(backupData, null, 2), 'utf8');
  fs.writeFileSync(latestPath, JSON.stringify(backupData, null, 2), 'utf8');
  console.log(`\nBackup concluído com sucesso em: ${backupPath}`);
}

runBackup().catch(err => {
  console.error('Falha geral no backup:', err);
  process.exit(1);
});

