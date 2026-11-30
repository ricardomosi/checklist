import fs from 'node:fs';
import path from 'node:path';
import https from 'node:https';

const SUPABASE_URL = 'https://hvovofesrjabuycorwok.supabase.co';
const ANON_KEY = 'sb_publishable_6m1Cjh12GEoGEjab3dHEAg_U_VOseWu';
const STORAGE_DIR = path.resolve('backup_supabase_live', 'storage');

function listFiles(bucket) {
  return new Promise((resolve, reject) => {
    const url = new URL(`${SUPABASE_URL}/storage/v1/object/list/${bucket}`);
    const req = https.request(url, {
      method: 'POST',
      headers: {
        'apikey': ANON_KEY,
        'Authorization': `Bearer ${ANON_KEY}`,
        'Content-Type': 'application/json'
      }
    }, res => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try { resolve(JSON.parse(data)); } catch (e) { resolve([]); }
      });
    });
    req.on('error', reject);
    req.write(JSON.stringify({ prefix: '', limit: 500 }));
    req.end();
  });
}

function downloadFile(bucket, fileName, destPath) {
  return new Promise((resolve, reject) => {
    const fileUrl = `${SUPABASE_URL}/storage/v1/object/public/${bucket}/${encodeURIComponent(fileName)}`;
    https.get(fileUrl, res => {
      if (res.statusCode !== 200) {
        return resolve(false);
      }
      const stream = fs.createWriteStream(destPath);
      res.pipe(stream);
      stream.on('finish', () => resolve(true));
      stream.on('error', reject);
    }).on('error', reject);
  });
}

async function runStorageBackup() {
  console.log('--- INICIANDO BACKUP DE ARQUIVOS (STORAGE) ---');
  if (!fs.existsSync(STORAGE_DIR)) {
    fs.mkdirSync(STORAGE_DIR, { recursive: true });
  }

  const buckets = ['fotos-equipamentos', 'fotos-operadores'];
  for (const bucket of buckets) {
    const targetDir = path.join(STORAGE_DIR, bucket);
    if (!fs.existsSync(targetDir)) fs.mkdirSync(targetDir, { recursive: true });

    const files = await listFiles(bucket);
    console.log(`Bucket ${bucket}: ${files.length} arquivos encontrados.`);
    for (const file of files) {
      const dest = path.join(targetDir, file.name);
      if (!fs.existsSync(dest)) {
        await downloadFile(bucket, file.name, dest);
        process.stdout.write('.');
      }
    }
    console.log(`\nBucket ${bucket} baixado com sucesso.`);
  }
  console.log('--- BACKUP DE STORAGE CONCLUÍDO ---');
}

runStorageBackup().catch(err => {
  console.error('Falha no backup de storage:', err);
});

