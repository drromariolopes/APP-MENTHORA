/**
 * Backup automático diário — SELAH Integrated Clinical Care
 *
 * Roda todo dia, sozinha, mesmo que ninguém abra o app. Lê todas as
 * coleções do Firestore, junta tudo num único arquivo JSON e salva no
 * Firebase Storage, em backups/backup-selah-AAAA-MM-DD.json.
 *
 * Backups com mais de DIAS_PARA_MANTER dias são apagados automaticamente,
 * para não acumular custo de armazenamento indefinidamente.
 *
 * Esta função usa o Admin SDK, que ignora firestore.rules e storage.rules
 * (por isso consegue ler tudo e escrever em backups/ mesmo essas regras
 * não dando acesso de escrita a ninguém pelo app).
 */

const { onSchedule } = require("firebase-functions/v2/scheduler");
const { initializeApp } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");
const { getStorage } = require("firebase-admin/storage");

initializeApp();

// Coleções que entram no backup. Se criar uma coleção nova no Firestore
// mais pra frente, adicione o nome dela aqui também.
const COLECOES = ["pacientes", "agenda", "usuarios", "auditlog", "config", "contadores"];

const DIAS_PARA_MANTER = 30;

exports.backupDiario = onSchedule(
  {
    schedule: "0 3 * * *", // todo dia às 3h
    timeZone: "America/Asuncion",
    region: "us-central1",
    retryCount: 3,
  },
  async () => {
    const db = getFirestore();
    const bucket = getStorage().bucket();

    const dados = { geradoEm: new Date().toISOString() };
    for (const colecao of COLECOES) {
      const snap = await db.collection(colecao).get();
      dados[colecao] = snap.docs.map((doc) => Object.assign({ id: doc.id }, doc.data()));
    }

    const dataHoje = new Date().toISOString().slice(0, 10);
    const caminho = `backups/backup-selah-${dataHoje}.json`;
    const conteudo = JSON.stringify(dados, null, 2);

    await bucket.file(caminho).save(conteudo, {
      contentType: "application/json",
      metadata: { cacheControl: "no-cache" },
    });

    console.log(`Backup automático salvo em: ${caminho}`);

    // Limpeza de backups antigos (mais de DIAS_PARA_MANTER dias)
    const [arquivos] = await bucket.getFiles({ prefix: "backups/backup-selah-" });
    const limite = Date.now() - DIAS_PARA_MANTER * 24 * 60 * 60 * 1000;
    for (const arquivo of arquivos) {
      const [meta] = await arquivo.getMetadata();
      const criadoEm = new Date(meta.timeCreated).getTime();
      if (criadoEm < limite) {
        await arquivo.delete().catch((e) => console.error(`Falha ao apagar ${arquivo.name}:`, e));
      }
    }
  }
);
